#!/usr/bin/env python3
"""Test cases for web/test.html from the reference builds (libs/build-libs.sh): every test sketch and
every library sketch, per board, with what arduino-cli made of it: the preprocessed .ino.cpp and the
HEX, or for a sketch that doesn't compile its error lines.

Mega: hex is null (only the source is compared). arduino-cli links with the LTO plugin loaded,
which orders the unused trampoline stubs differently; the program is otherwise the same.
Usage: make-cases.py <build dir with logs> <jobs dir> <out json>
"""
import glob, json, os, re, sys

ref, jobdir, out = sys.argv[1:4]
read = lambda p: open(p, newline='').read()     # keep the HEX's CRLF
cases = []
for log in sorted(glob.glob(f'{ref}/*.log')):
    build = os.path.basename(log)[:-4]
    job, board = build.rsplit('_', 1)
    if not job.startswith(('test_', 'lib')): continue
    (folder,) = os.listdir(f'{jobdir}/{job}')
    sketch = f'{jobdir}/{job}/{folder}'
    files = [dict(name=f, content=read(f'{sketch}/{f}')) for f in sorted(os.listdir(sketch))]
    case = dict(name=job, board=board, files=files, main=folder + '.ino')
    text = open(log, errors='replace').read()
    # the browser compiler shows paths as <sketch folder>/<file>, like the compile server
    prefix = f'/jobs/{job}/'
    if 'Sketch uses' in text:
        case['source'] = read(f'{ref}/{build}/sketch/{folder}.ino.cpp').replace(f'"{prefix}', '"')
        case['hex'] = None if board == 'mega' else read(f'{ref}/{build}/{folder}.ino.hex')
    else:
        case['errors'] = [l.replace(prefix, '') for l in text.splitlines() if l.startswith(prefix) and ' error: ' in l]  # fatal error: too, as web/test-worker.js
    cases.append(case)
os.makedirs(os.path.dirname(out), exist_ok=True)
json.dump(cases, open(out, 'w'))
print(f'{out}: {len(cases)} cases ({sum("errors" in c for c in cases)} expected failures)')
