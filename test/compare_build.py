#!/usr/bin/env python3
"""Re-run one arduino-cli build (verbose log + build folder) step by step with the native
Arduino avr-gcc programs and with the wasm programs (node, NODERAWFS), and compare.

The sketch is compiled by the tools under test; core.a and library objects come from
arduino-cli's build folder (in the browser they will be prebuilt the same way).

Usage: compare_build.py <build dir> <verbose log> [--remap FROM=TO]
Prints one JSON line: {"build", "hex_equal_cli", "s_equal", "o_equal", "times": {...}}
"""
import json, os, re, shlex, subprocess, sys, tempfile, time

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build', 'out')
bdir, log = sys.argv[1], sys.argv[2]
remap = [a.split('=', 1) for a in sys.argv[4::2]] if '--remap' in sys.argv else []
def fix(s):
    for a, b in remap: s = s.replace(a, b)
    return s

lines = [fix(l) for l in open(log).read().splitlines()]
name = next(l for l in lines if '.ino.cpp -o' in l and ' -E ' not in l)
compile_cmd = shlex.split(name)
link_cmd = shlex.split(next(l for l in lines if re.search(r'-o \S+\.ino\.elf', l)))
cli_hex = next(f for f in os.listdir(bdir) if f.endswith('.ino.hex'))
gcc = compile_cmd[0]
tooldir = os.path.dirname(os.path.dirname(gcc))     # .../avr-gcc/7.3.0-atmel3.6.1-arduino7

def driver_jobs(cmd):
    """The sub-commands the native driver would run (-###), as argument lists."""
    r = subprocess.run(cmd[:1] + ['-###'] + cmd[1:], capture_output=True, text=True)
    return [shlex.split(l) for l in r.stderr.splitlines() if l.startswith(' "') or l.startswith(' /')]

w = tempfile.mkdtemp()
# compile: cc1plus + as, output names replaced
src_o = compile_cmd[compile_cmd.index('-o') + 1]
jobs = driver_jobs(compile_cmd)
cc1 = next(j for j in jobs if j[0].endswith('cc1plus'))
asj = next(j for j in jobs if j[0].endswith('/as'))
# drop the dependency-file args the driver adds (-MMD x.d -MQ x.o)
i = cc1.index('-MMD'); del cc1[i:i + 2]
i = cc1.index('-MQ'); del cc1[i:i + 2]
s_i = cc1.index('-o') + 1
as_o = asj.index('-o') + 1

# link: collect2 → ld without the LTO plugin (objects are not LTO)
ljobs = driver_jobs(link_cmd)
c2 = next(j for j in ljobs if j[0].endswith('collect2'))
ld_args = c2[1:]
i = ld_args.index('-plugin'); del ld_args[i:i + 2]          # -plugin <liblto_plugin.so>
ld_args = [a for a in ld_args if not a.startswith('-plugin-opt')]
elf_i = ld_args.index('-o') + 1
emul = next(a for a in ld_args if re.fullmatch(r'-mavr\w+', a))[2:]
script = os.path.join(tooldir, 'avr', 'lib', 'ldscripts', emul + '.xn')

def run(argv):
    t = time.time()
    r = subprocess.run(argv, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"FAILED {argv[0]} {argv[1] if len(argv) > 1 else ''}: {r.stderr[-800:]}")
    return round(time.time() - t, 3)

res = {'build': os.path.basename(bdir.rstrip('/')), 'times': {}}
for side in ('native', 'wasm'):
    pre = (lambda tool: ['node', os.path.join(OUT, tool + '.js')]) if side == 'wasm' else None
    s, o, elf, hx = (os.path.join(w, f'{side}.{e}') for e in ('s', 'o', 'elf', 'hex'))
    a = list(cc1); a[s_i] = s
    t1 = run((pre('cc1plus') if pre else a[:1]) + a[1:])
    a = list(asj); a[as_o] = o; a[-1] = s
    t2 = run((pre('as') if pre else a[:1]) + a[1:])
    a = list(ld_args); a[elf_i] = elf
    a = [o if x == src_o else x for x in a]
    ldp = pre('ld') + ['-T', script] if pre else [os.path.join(tooldir, 'avr', 'bin', 'ld')]
    t3 = run(ldp + a)
    oc = pre('objcopy') if pre else [os.path.join(tooldir, 'avr', 'bin', 'objcopy')]
    t4 = run(oc + ['-O', 'ihex', '-R', '.eeprom', elf, hx])
    res['times'][side] = {'cc1plus': t1, 'as': t2, 'ld': t3, 'objcopy': t4}

same = lambda x, y: open(x, 'rb').read() == open(y, 'rb').read()
res['s_equal'] = same(f'{w}/native.s', f'{w}/wasm.s')
res['o_equal'] = same(f'{w}/native.o', f'{w}/wasm.o')
res['hex_equal_native'] = same(f'{w}/native.hex', f'{w}/wasm.hex')
res['hex_equal_cli'] = same(f'{w}/wasm.hex', os.path.join(bdir, cli_hex))
res['work'] = w
print(json.dumps(res))
