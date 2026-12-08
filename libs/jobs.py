#!/usr/bin/env python3
"""Writes the arduino-cli builds that make the prebuilt parts and the test references:

  core      an empty sketch per board: core.a without LTO (goes into sysroot.bin.gz)
  libNN     one sketch per library that includes its main header, per board: the library's objects
  hdrNNN    one sketch per header several libraries provide (uno): arduino-cli's choice decides
  test_*    every sketch in test/sketches, per board: references for the tests

Headers come from the files in each library's source folder (what arduino-cli resolves against;
library.properties "includes" can be wrong, e.g. TM1637). Each job is <name>/<sketch folder>/;
jobs.txt lists "<name> <boards> <sketch folder>".
Usage: jobs.py <arduino-cli lib list --all --format json> <out dir> <local copy of /opt/arduino> <test sketches>
"""
import json, os, shutil, sys, collections

listing, out, root, tests = sys.argv[1:5]
ALL = 'uno,nano,mega,circuitplay,unowifi'
libs = [e['library'] for e in json.load(open(listing))['installed_libraries']]

def headers(l):
    d = l['source_dir'].replace('/opt/arduino', root, 1)
    return sorted(f for f in os.listdir(d) if f.endswith(('.h', '.hpp', '.hh')))

providers = collections.defaultdict(list)
for l in libs:
    for h in headers(l): providers[h].append(l['name'])

shutil.rmtree(out, ignore_errors=True)
jobs = []
def sketch(name, code, boards):
    d = f'{out}/{name}/{name}'; os.makedirs(d)
    open(f'{d}/{name}.ino', 'w').write(code)
    jobs.append(f'{name} {boards} {name}/{name}')

sketch('core', 'void setup() {}\nvoid loop() {}\n', ALL)
for i, l in enumerate(libs):
    inc = headers(l)
    folder = os.path.basename(l['install_dir'])
    main = (next((h for h in inc if h.rsplit('.', 1)[0] == folder), None)
            or next((h for h in inc if h.startswith(folder)), None)
            or next((h for h in l.get('provides_includes', []) if h in inc), inc[0]))
    sketch(f'lib{i:02d}', f'#include <{main}>\nvoid setup() {{}}\nvoid loop() {{}}\n', ALL)
for j, (h, names) in enumerate(sorted(providers.items())):
    if len(names) > 1: sketch(f'hdr{j:03d}', f'#include <{h}>\nvoid setup() {{}}\nvoid loop() {{}}\n', 'uno')
for case in sorted(os.listdir(tests)):
    (folder,) = os.listdir(f'{tests}/{case}')
    shutil.copytree(f'{tests}/{case}', f'{out}/test_{case}')
    jobs.append(f'test_{case} {ALL} test_{case}/{folder}')

open(f'{out}/jobs.txt', 'w').write('\n'.join(jobs) + '\n')
print(len(jobs), 'jobs;', 'shared headers:', {h: n for h, n in providers.items() if len(n) > 1})
