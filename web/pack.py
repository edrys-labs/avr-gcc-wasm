#!/usr/bin/env python3
"""Packs the files the compiler needs at run time into one bundle for the browser.

Layout inside the bundle mirrors the native install, so cc1plus finds its headers with the
same -iprefix as natively:  /tc/... = Arduino's avr-gcc folder, /hw/... = arduino:avr core,
/core/<board>.a = prebuilt core (no LTO), /core/<board>.o = its variant object (megaAVR).

Format: 4-byte little-endian index length, JSON index {path: [offset, length]}, then data;
gzipped when the output name ends in .gz (mtime 0, so the same input gives the same file).
Usage: pack.py <out file> <arduino avr-gcc dir> <arduino:avr hardware dir> <adafruit:avr hardware dir>
       <arduino:megaavr hardware dir> board=core.a ... [board.o=variant.c.o ...]
"""
import gzip, json, os, re, struct, subprocess, sys, tempfile

out, tc, hw, ada, megaavr = sys.argv[1:6]
cores = dict(a.split('=', 1) for a in sys.argv[6:])
ARCH_MCU = [('avr5', 'atmega328p'), ('avr5', 'atmega32u4'), ('avr6', 'atmega2560'), ('avrxmega3', 'atmega4809')]
DEVICE_HEADERS = {'io.h', 'iom328p.h', 'iom32u4.h', 'iom2560.h', 'iomxx0_1.h', 'iom4809.h'}
VARIANTS = ['standard', 'eightanaloginputs', 'mega']

files = {}
def add_tree(src, dst, keep=lambda rel: True):
    for root, _, names in os.walk(src):
        for n in names:
            p = os.path.join(root, n); rel = os.path.relpath(p, src)
            if keep(rel): files[f'{dst}/{rel}'] = p

def avr_header(rel):
    # drop the register headers of chips we do not build for (most of the 28 MB)
    d, n = os.path.split(rel)
    return not (d == 'avr' and re.fullmatch(r'io\w+\.h', n) and n not in DEVICE_HEADERS)

add_tree(f'{tc}/avr/include', '/tc/avr/include', avr_header)
add_tree(f'{tc}/lib/gcc/avr/7.3.0/include', '/tc/lib/gcc/avr/7.3.0/include')
add_tree(f'{tc}/lib/gcc/avr/7.3.0/include-fixed', '/tc/lib/gcc/avr/7.3.0/include-fixed')
for arch, mcu in ARCH_MCU:
    files[f'/tc/lib/gcc/avr/7.3.0/{arch}/libgcc.a'] = f'{tc}/lib/gcc/avr/7.3.0/{arch}/libgcc.a'
    for f in ('libc.a', 'libm.a', f'lib{mcu}.a', f'crt{mcu}.o'):
        files[f'/tc/avr/lib/{arch}/{f}'] = f'{tc}/avr/lib/{arch}/{f}'
    files[f'/tc/avr/lib/ldscripts/{arch}.xn'] = f'{tc}/avr/lib/ldscripts/{arch}.xn'
add_tree(f'{hw}/cores/arduino', '/hw/cores/arduino', lambda rel: rel.endswith('.h'))
for v in VARIANTS:
    add_tree(f'{hw}/variants/{v}', f'/hw/variants/{v}')
add_tree(f'{ada}/variants/circuitplay32u4', '/hw/variants/circuitplay32u4')
# the megaAVR core (Uno WiFi Rev2) has its own headers, ArduinoCore-API among them
add_tree(f'{megaavr}/cores/arduino', '/megaavr/cores/arduino', lambda rel: rel.endswith(('.h', '.hpp')))
add_tree(f'{megaavr}/variants/uno2018', '/megaavr/variants/uno2018')
for name, path in cores.items():
    # board=core.a; board.o=variant.c.o, which arduino-cli links next to core.a for megaAVR boards
    files[f'/core/{name}' if name.endswith('.o') else f'/core/{name}.a'] = path

def deterministic_ar(data):
    # ar member headers carry mtime, uid and gid: zero them so equal objects give an equal archive
    assert data[:8] == b'!<arch>\n'
    out, i = bytearray(data), 8
    while i + 60 <= len(out):
        out[i + 16:i + 28] = b'0'.ljust(12)          # mtime
        out[i + 28:i + 40] = b'0'.ljust(6) + b'0'.ljust(6)   # uid, gid
        size = int(out[i + 48:i + 58])
        i += 60 + size + (size & 1)
    return bytes(out)

index, blobs, off = {}, [], 0
for dst in sorted(files):
    data = open(files[dst], 'rb').read()
    if dst.endswith(('.a', '.o')):
        # debug info is most of libgcc.a (640 of 730 KB gzipped) and never reaches the HEX
        with tempfile.NamedTemporaryFile(suffix=os.path.splitext(dst)[1]) as t:
            subprocess.run([f'{tc}/bin/avr-objcopy', '-D', '--strip-debug', files[dst], t.name], check=True)
            data = open(t.name, 'rb').read()
    if dst.endswith('.a') and dst.startswith('/core/'): data = deterministic_ar(data)
    index[dst] = [off, len(data)]; blobs.append(data); off += len(data)
head = json.dumps(index, separators=(',', ':')).encode()
data = struct.pack('<I', len(head)) + head + b''.join(blobs)
open(out, 'wb').write(gzip.compress(data, 9, mtime=0) if out.endswith('.gz') else data)
print(f'{out}: {len(files)} files, {len(data) / 1e6:.1f} MB, written {os.path.getsize(out) / 1e6:.1f} MB')
