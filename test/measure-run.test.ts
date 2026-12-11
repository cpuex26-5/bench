// scripts/measure.ts run を、コンパイラ・isa・sim の代わりの小さなスクリプトで動かす
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

const script = new URL('../scripts/measure.ts', import.meta.url).pathname;
const fixture = new URL('./fixtures/sim-report.json', import.meta.url).pathname;
let dir: string;

const exe = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'measure-run-'));
  mkdirSync(join(dir, 'hamal/runtime'), { recursive: true });
  mkdirSync(join(dir, 'hamal/test/minrt'), { recursive: true });
  writeFileSync(join(dir, 'hamal/runtime/prelude.ml'), '(* prelude *)\n');
  writeFileSync(join(dir, 'hamal/test/minrt/minrt.ml'), '(* minrt *)\n');
  writeFileSync(join(dir, 'hamal/test/minrt/contest.sld'), '');
  exe(join(dir, 'hamal-exe'), 'cat'); // 入力をそのまま「アセンブリ」として出す
  exe(join(dir, 'isa'), 'cp "$2" "${2%.s}.bin"');
  mkdirSync(join(dir, 'sim/config'), { recursive: true });
  writeFileSync(join(dir, 'sim/config/timing.cfg'), '');
  cpSync(fixture, join(dir, 'report.json'));
  // sim: カレントディレクトリの config/timing.cfg を読めること、プログラムを受け取ったことを記録し、-j の先に JSON を書く
  exe(join(dir, 'sim/sim'), `[ -f config/timing.cfg ] || exit 1
for last; do :; done
cp "$last" "${dir}/program"
json=$(printf '%s\\n' "$@" | sed -n 's/^-j//p')
cp "${dir}/report.json" "$json"
printf '%s' "\${SIM_STDERR:-}" >&2
exit \${SIM_EXIT:-0}`);
});

const run = (env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [script, 'run', '--hamal', join(dir, 'hamal'), '--compiler', join(dir, 'hamal-exe'), '--isa', join(dir, 'isa'),
    '--sim', join(dir, 'sim'), '--size', '256', '--out', join(dir, 'out/256.json')], { encoding: 'utf8', env: { ...process.env, ...env } });

test('compiles prelude + minrt + the size line and keeps the JSON the sim wrote', () => {
  const r = run();
  expect(r.status).toBe(0);
  expect(readFileSync(join(dir, 'program'), 'utf8')).toBe('(* prelude *)\n(* minrt *)\nlet _ = rt 256 256 3 in ()\n');
  expect(readFileSync(join(dir, 'out/256.json'), 'utf8')).toBe(readFileSync(fixture, 'utf8'));
});

test('leaves no JSON when the sim exits non-zero', () => {
  const r = run({ SIM_EXIT: '2' });
  expect(r.status).toBe(1);
  expect(existsSync(join(dir, 'out/256.json'))).toBe(false);
});

test('rewrites the GNU syntax of an old hamal before isa asm', () => {
  writeFileSync(join(dir, 'hamal/test/minrt/minrt.ml'), '.section\t.text\n.global\thamal_start\nhamal_start:\n\tj\tloop.3\nloop.3:\n');
  const r = run();
  expect(r.status).toBe(0);
  expect(readFileSync(join(dir, 'program'), 'utf8')).toBe('(* prelude *)\nhamal_start:\n\tj\tloop_3\nloop_3:\nlet _ = rt 256 256 3 in ()\n');
});

test('keeps the JSON when the sim exits 2 only because the program exceeds the board IMEM', () => {
  const r = run({ SIM_EXIT: '2', SIM_STDERR: 'warning: program is 74688 bytes, board IMEM is 65536 bytes; it would not fit on the board\n' });
  expect(r.status).toBe(0);
  expect(readFileSync(join(dir, 'out/256.json'), 'utf8')).toBe(readFileSync(fixture, 'utf8'));
});

test('leaves no JSON when the sim faults on a program over the board IMEM', () => {
  const r = run({ SIM_EXIT: '2', SIM_STDERR: 'warning: program is 74688 bytes, board IMEM is 65536 bytes; it would not fit on the board\nbad instr, halting\nbacktrace:\n  #0  0x00000010 in 0x00000000\n' });
  expect(r.status).toBe(1);
  expect(existsSync(join(dir, 'out/256.json'))).toBe(false);
});
