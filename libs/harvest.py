#!/usr/bin/env python3
"""Turns arduino-cli's verbose library builds (build-libs.sh) into browser bundles.

For each library: include folders, its object files per board in arduino-cli's link order, and
the libraries its own source files pull in (read off the discovery commands: a library whose -I
first shows up right after a preprocessor run on file F was found because of F).

Writes <out>/libs.json and <out>/<folder>.<board>.bin.gz (same format as sysroot.bin.gz):
  /lib/<folder>/...      headers (include folders mirrored)
  /libobj/<folder>/...   objects
Objects are stripped of debug info (most of their size; the HEX holds no debug sections).
Usage: harvest.py <build dir with logs> <lib list json> <local copy of /opt/arduino> <out dir> <avr-objcopy> <jobs dir>
"""
import collections, gzip, hashlib, json, os, re, shlex, struct, subprocess, sys, tempfile

ref, listing, root, out, objcopy, jobdir = sys.argv[1:7]

def stripped(path):
    with tempfile.NamedTemporaryFile(suffix='.o') as t:
        subprocess.run([objcopy, '--strip-debug', path, t.name], check=True)
        return open(t.name, 'rb').read()
os.makedirs(out, exist_ok=True)
BOARDS = ['uno', 'nano', 'mega', 'circuitplay', 'unowifi']
HEADER_EXT = ('.h', '.hh', '.hpp', '.hxx', '.inc', '.ipp', '.tpp', '.def')
SKIP_DIRS = {'examples', 'extras', 'docs', 'doc', 'test', 'tests', '.github', '.git'}

libs = {e['library']['install_dir']: e['library'] for e in json.load(open(listing))['installed_libraries']}
local = lambda p: p.replace('/opt/arduino', root, 1)
folder = lambda d: os.path.basename(d.rstrip('/'))

def parse(log):
    lines = open(log, errors='replace').read().splitlines()
    used = [re.match(r'Using library (.+) at version \S+ in folder: (\S+)', l) for l in lines]
    used = [(m.group(1), m.group(2)) for m in used if m]
    owner = lambda path: next((d for _, d in used if path.startswith(d + '/')), 'sketch')
    disc = [shlex.split(l) for l in lines if l.endswith('-o /dev/null')]
    incs = [[a[2:] for a in c if a.startswith('-I')] for c in disc]
    deps = collections.defaultdict(list)
    for k in range(len(disc) - 1):
        # not "what was appended": a flat library's own utility/ folder stays last while its files compile
        for new in [x for x in incs[k + 1] if x not in incs[k]]:
            lib = owner(new + '/')
            src = disc[k][disc[k].index('-o') - 1]
            # a library already found gets another folder (a flat library's utility/): no discovery
            if any(owner(x + '/') == lib for x in incs[k]): continue
            if lib != 'sketch' and lib not in deps[owner(src)]: deps[owner(src)].append(lib)
    # the include folders as the sketch is compiled with them (discovery runs on library files add utility/)
    sk = next(shlex.split(l) for l in lines if '.ino.cpp -o' in l and ' -E ' not in l)
    final = [a[2:] for a in sk if a.startswith('-I')]
    link = next(shlex.split(l) for l in lines if re.search(r'-o \S+\.ino\.elf', l))
    build = os.path.dirname(link[link.index('-o') + 1])
    objs = collections.defaultdict(list)
    for a in link:
        m = re.match(re.escape(build) + r'/libraries/([^/]+)/(.+\.o)$', a)
        if m: objs[m.group(1)].append(m.group(2))
    return used, deps, final, build, objs

info = {}                 # install dir -> {name, folder, inc, deps}
objects = {}              # (folder, board) -> [(rel, bytes)]
errors = {}               # (folder, board) -> arduino-cli's error lines in the library's own files
failed = []               # (job, board, log text) of library sketches that don't compile
board_dir = {}            # (folder, board) -> install dir used (a platform may bring its own Wire, SPI, …)
board_deps = collections.defaultdict(list)   # (folder, board) -> dependencies seen on that board (Firmata: SoftwareSerial only on AVR)
for log in sorted(f for f in os.listdir(ref) if f.startswith('lib') and f.endswith('.log')):
    b = log[:-4].rsplit('_', 1)[1]
    text = open(f'{ref}/{log}', errors='replace').read()
    if 'Sketch uses' not in text:
        # a library that doesn't compile for this board (Adafruit Circuit Playground on the Uno; on the
        # megaAVR it fails during library detection, before arduino-cli names the libraries it uses)
        for l in text.splitlines():
            m = re.match(r'(/\S*/libraries/[^/]+)/\S*: error: ', l)
            if m: errors.setdefault((folder(m.group(1)), b), []).append(l)
        failed.append((log[:-4].rsplit('_', 1)[0], b, text))
        print('skip (failed):', log); continue
    used, deps, final, build, objs = parse(f'{ref}/{log}')
    local_build = os.path.join(ref, os.path.basename(build))
    for name, d in used:
        f = folder(d)
        board_dir.setdefault((f, b), d)
        i = info.setdefault(d, {'name': name, 'folder': f, 'inc': [], 'deps': None})
        inc = ['/lib/' + f + p[len(d):] for p in final if p == d or p.startswith(d + '/')]
        if not i['inc']: i['inc'] = inc
        assert i['inc'] == inc, (name, i['inc'], inc)
        # union over builds: a dependency already found by the sketch is not attributed to this library
        i['deps'] = i['deps'] or []
        i['deps'] += [x for x in (folder(y) for y in deps.get(d, [])) if x not in i['deps'] and x != i['folder']]
        bd = board_deps[(f, b)]
        bd += [x for x in (folder(y) for y in deps.get(d, [])) if x not in bd and x != f]
        files = [(rel, stripped(f'{local_build}/libraries/{f}/{rel}')) for rel in objs.get(f, [])]
        prev = objects.get((f, b))
        if prev is None: objects[(f, b)] = files
        elif [(r, hashlib.sha1(x).digest()) for r, x in prev] != [(r, hashlib.sha1(x).digest()) for r, x in files]:
            print(f'WARNING: {name} {b}: objects differ between builds ({log})')

# header -> library, as arduino-cli resolves it (headers in the library's source folder root)
providers = collections.defaultdict(list)
for d, l in libs.items():
    if d not in info: continue
    sd = local(l['source_dir'])
    for h in os.listdir(sd):
        if h.endswith(HEADER_EXT): providers[h].append(d)
headers = {}
for h, ds in providers.items():
    if len(ds) == 1: headers[h] = info[ds[0]]['folder']; continue
    # several candidates: take the one arduino-cli chose in the hdr job for this header
    for log in (f for f in os.listdir(ref) if f.startswith('hdr') and f.endswith('.log')):
        sk = open(f'{ref}/{log}', errors='replace').read()
        job = log[:-4].rsplit('_', 1)[0]
        if f'#include <{h}>' in open(f'{jobdir}/{job}/{job}/{job}.ino').read():
            m = re.search(r'Using library .+ at version \S+ in folder: (\S+)', sk)
            headers[h] = folder(m.group(1))
    print(f'shared header {h}: {[info[d]["folder"] for d in ds]} -> {headers.get(h)}')

def write_bundle(path, files):
    index, blobs, off = {}, [], 0
    for dst in sorted(files):
        data = files[dst]; index[dst] = [off, len(data)]; blobs.append(data); off += len(data)
    head = json.dumps(index, separators=(',', ':')).encode()
    data = gzip.compress(struct.pack('<I', len(head)) + head + b''.join(blobs), 9, mtime=0)
    open(path, 'wb').write(data)
    return len(data)

# a library arduino-cli doesn't even find for a board (arduino:avr's HID on the megaAVR): missing there
missing = collections.defaultdict(list)
for job, b, text in failed:
    h = re.search(r'#include <(.+)>', open(f'{jobdir}/{job}/{job}/{job}.ino').read()).group(1)
    f = headers.get(h)
    if f and (f, b) not in errors and not any(f'in folder: {d}' in text for d in info if info[d]['folder'] == f):
        missing[f].append(b)

manifest = {'headers': dict(sorted(headers.items())), 'libs': {}}
total = 0
def header_files(d, f):
    hdrs = {}
    for inc in info[d]['inc']:
        src = local(d) + inc[len('/lib/' + f):]
        for r, dirs, names in os.walk(src):
            dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
            for n in names:
                if n.endswith(HEADER_EXT):
                    p = os.path.join(r, n)
                    hdrs['/lib/' + f + local(p)[len(local(d)):]] = open(p, 'rb').read()
    return hdrs

by_folder = collections.defaultdict(list)
for d, i in info.items(): by_folder[i['folder']].append(d)
for f in sorted(by_folder):
    # the Uno's copy is the default; a board whose platform has its own copy gets that one's headers
    # and, in "incs", its include folders
    main = board_dir.get((f, 'uno'), by_folder[f][0])
    i = info[main]
    deps = [x for d in by_folder[f] for x in (info[d]['deps'] or [])]
    entry = {'name': i['name'], 'inc': i['inc'], 'deps': list(dict.fromkeys(deps)), 'objects': {}}
    fails = {b: errors[(f, b)] for b in BOARDS if (f, b) in errors}
    if fails: entry['errors'] = fails
    if missing[f]: entry['missing'] = missing[f]
    for b in BOARDS:
        d = board_dir.get((f, b), main)
        if info[d]['inc'] != i['inc']: entry.setdefault('incs', {})[b] = info[d]['inc']
        if (f, b) in board_deps and set(board_deps[(f, b)]) != set(entry['deps']):
            entry.setdefault('boardDeps', {})[b] = [x for x in entry['deps'] if x in board_deps[(f, b)]]
        files = header_files(d, f)
        objs = objects.get((f, b), [])
        for rel, data in objs: files[f'/libobj/{f}/{rel}'] = data
        entry['objects'][b] = [f'/libobj/{f}/{rel}' for rel, _ in objs]
        total += write_bundle(f'{out}/{f}.{b}.bin.gz', files)
    manifest['libs'][f] = entry
json.dump(manifest, open(f'{out}/libs.json', 'w'), indent=1)
print(f'{len(manifest["libs"])} libraries, {len(headers)} headers, bundles {total / 1e6:.1f} MB gzipped')
