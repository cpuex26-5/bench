// scripts/measure.ts record を、小さな hamal の git リポジトリで動かす（submodule の無い commit なので isa はネットワークを使わずに決まる）
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { DataFile } from '../src/schema.ts';

const script = new URL('../scripts/measure.ts', import.meta.url).pathname;
const fixture = new URL('./fixtures/sim-report.json', import.meta.url).pathname;
const simulator = '7'.repeat(40);
let dir: string;

// 手元の git の設定（署名・hook など）に左右されないように
const git = (...args: string[]) => {
  const r = spawnSync('git', ['-C', join(dir, 'hamal'), '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'measure-record-'));
  mkdirSync(join(dir, 'hamal/.github/workflows'), { recursive: true });
  writeFileSync(join(dir, 'hamal/.github/workflows/minrt.yml'), 'env:\n  ISA_VERSION: v0.2.0\n');
  git('init', '-q');
  git('add', '.');
  // external/simulator の submodule（中身は無くてよい。gitlink だけを置く）
  git('update-index', '--add', '--cacheinfo', `160000,${simulator},external/simulator`);
  git('commit', '-q', '--no-verify', '-m', 'perf: inlining');
  mkdirSync(join(dir, 'results'));
});

const record = (...args: string[]) =>
  spawnSync(process.execPath, [script, 'record', '--hamal', join(dir, 'hamal'), '--results', join(dir, 'results'), '--data', join(dir, 'data'), ...args], { encoding: 'utf8' });
const head = () => git('rev-parse', 'HEAD').trim();

test('records the sizes measured, with the simulator submodule and the ISA_VERSION of the commit', () => {
  cpSync(fixture, join(dir, 'results/128.json'));
  expect(record().status).toBe(0);
  const file = DataFile.parse(JSON.parse(readFileSync(join(dir, 'data', `${head()}.json`), 'utf8')));
  expect(file.hamal).toMatchObject({ sha: head(), subject: 'perf: inlining' });
  expect(file.simulator.sha).toBe(simulator);
  expect(file.isa.version).toBe('v0.2.0');
  expect(Object.keys(file.results)).toEqual(['128']);
});

test('takes the simulator and the isa version from the options', () => {
  cpSync(fixture, join(dir, 'results/256.json'));
  expect(record('--simulator', '8'.repeat(40), '--isa-version', 'v0.1.0').status).toBe(0);
  const file = DataFile.parse(JSON.parse(readFileSync(join(dir, 'data', `${head()}.json`), 'utf8')));
  expect(file.simulator.sha).toBe('8'.repeat(40));
  expect(file.isa.version).toBe('v0.1.0');
});

test('records nothing when every size failed', () => {
  expect(record().status).toBe(0);
  expect(existsSync(join(dir, 'data'))).toBe(false);
});
