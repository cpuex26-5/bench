// minrt を sim で計測し、bench の data/<hamal の sha>.json を作る。CI（hamal の bench.yml）と手元の両方で使う。
//
//   run         1 サイズを計測して sim の JSON を書く（CI の measure job）
//                 --hamal <その commit の hamal> --compiler <hamal の実行ファイル> --sim <ビルド済みの simulator>
//                 --size 128|256|512 --out <file> [--isa <isa の実行ファイル>]
//   record      計測できたサイズの JSON を 1 点のデータファイルにまとめる（CI の publish job）
//                 --hamal <その commit の hamal> --results <run の --out を置いた dir> [--data data] [--simulator <sha>]
//   isa-version その commit の hamal の minrt.yml の ISA_VERSION（無ければ v0.1.0）を出す
//                 --hamal <その commit の hamal>
//   daily       hamal の main の各日の最後の commit を出す（遡り計測の 1 巡目に使う）
//                 --hamal <hamal の clone> [--ref main] [--since 2026-11-20]
//   backfill    手元で遡り計測する。git worktree を使うので hamal の作業ツリーには触れない
//                 --hamal <hamal の clone> --simulator <simulator の clone> [--sizes 128,256,512] [--data data] [--force] <rev>...
import { spawn, spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DataFile, SimReport, Size, SIZES } from '../src/schema.ts';
import { commitOf, gitlinkOf, isaVersionOf, lastOfEachDay, sizeLine } from './measure-lib.ts';

// submodule を持たない古い hamal の commit を測る sim。hamal に submodule を入れた時点の simulator の sha を入れる
// （過去分はその sim で揃えて測る）。決まるまでは backfill の --simulator-sha で渡す
const BACKFILL_SIMULATOR: string | undefined = undefined;

const CACHE = resolve(import.meta.dirname, '..', '.cache', 'measure');

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function sh(cmd: string, args: readonly string[], opts: SpawnSyncOptions = {}): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'inherit'], ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: exit ${r.status ?? r.signal}`);
  return String(r.stdout ?? '');
}
const git = (dir: string, ...args: string[]): string => sh('git', ['-C', dir, ...args]);

// その commit の hamal の minrt.yml（ISA_VERSION を読む）。無ければ null
function readWorkflow(hamal: string): string | null {
  const path = join(hamal, '.github/workflows/minrt.yml');
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

const [command, ...rest] = process.argv.slice(2);

// ---------- run ----------
function run(): void {
  const { values: a } = parseArgs({ args: rest, options: {
    hamal: { type: 'string' }, compiler: { type: 'string' }, sim: { type: 'string' },
    size: { type: 'string' }, out: { type: 'string' }, isa: { type: 'string', default: 'isa' },
  } });
  if (!a.hamal || !a.compiler || !a.sim || !a.size || !a.out) fail('usage: run --hamal <dir> --compiler <exe> --sim <dir> --size 128|256|512 --out <file> [--isa <exe>]');
  const size = Size.parse(a.size), hamal = resolve(a.hamal), sim = resolve(a.sim), out = resolve(a.out);
  rmSync(out, { force: true });
  mkdirSync(dirname(out), { recursive: true });

  // hamal の CI（minrt.yml）と同じく prelude.ml + minrt.ml + サイズ指定行を連結してコンパイルし、isa asm でアセンブルする
  const work = mkdtempSync(join(tmpdir(), `minrt${size}-`));
  const src = Buffer.concat([readFileSync(join(hamal, 'runtime/prelude.ml')), readFileSync(join(hamal, 'test/minrt/minrt.ml')), Buffer.from(sizeLine(size))]);
  const asm = join(work, `minrt${size}.s`);
  writeFileSync(asm, sh(resolve(a.compiler), [], { input: src, stdio: ['pipe', 'pipe', 'inherit'] }));
  sh(a.isa, ['asm', asm]);

  // sim は config/timing.cfg をカレントディレクトリから読むので、simulator のディレクトリで実行する（その sim の設定で測る）
  console.error(`minrt${size}: sim を実行する`);
  const t0 = Date.now();
  const r = spawnSync(join(sim, 'sim'), ['-t', `-j${out}`, '-i', join(hamal, 'test/minrt/contest.sld'), '-o', '/dev/null', join(work, `minrt${size}.bin`)], {
    cwd: sim, stdio: ['ignore', 'ignore', 'inherit'],
  });
  rmSync(work, { recursive: true, force: true });
  if (r.status !== 0) {
    rmSync(out, { force: true });
    fail(`minrt${size}: sim が exit ${r.status ?? r.signal} で終わった（記録しない）`);
  }
  try {
    SimReport.parse(JSON.parse(readFileSync(out, 'utf8')));
  } catch (e) {
    rmSync(out, { force: true });
    fail(`minrt${size}: sim の JSON の形が違う（記録しない）: ${String(e)}`);
  }
  console.error(`minrt${size}: ${((Date.now() - t0) / 1000).toFixed(0)} 秒で計測した → ${out}`);
}

// ---------- record ----------
function record(): void {
  const { values: a } = parseArgs({ args: rest, options: {
    hamal: { type: 'string' }, results: { type: 'string' }, data: { type: 'string', default: 'data' }, simulator: { type: 'string' },
  } });
  if (!a.hamal || !a.results) fail('usage: record --hamal <dir> --results <dir> [--data data] [--simulator <sha>]');
  const hamal = a.hamal;
  const simulator = a.simulator ?? gitlinkOf(git(hamal, 'ls-tree', 'HEAD', 'simulator'));
  if (!simulator) fail('hamal に simulator の submodule が無い。--simulator で sha を渡す');
  // sim の JSON はそのまま（全体を）記録する。形はスキーマで確かめる
  const results: Partial<Record<Size, unknown>> = {};
  for (const size of SIZES) {
    const path = join(a.results, `${size}.json`);
    if (existsSync(path)) results[size] = JSON.parse(readFileSync(path, 'utf8'));
  }
  const hamalCommit = commitOf(git(hamal, 'log', '-1', '--format=%H%n%cI%n%s', 'HEAD'));
  if (!Object.keys(results).length) {
    console.log(`${hamalCommit.sha.slice(0, 7)}: 全サイズで計測に失敗したので記録しない`);
    return;
  }
  const file = {
    hamal: hamalCommit,
    simulator: { sha: simulator },
    isa: { version: isaVersionOf(readWorkflow(hamal)) },
    results,
  };
  DataFile.parse(file);
  mkdirSync(a.data, { recursive: true });
  const path = join(a.data, `${file.hamal.sha}.json`);
  writeFileSync(path, JSON.stringify(file, null, 2) + '\n');
  console.log(`${path} に ${Object.keys(results).join(' / ')} を記録した`);
}

// ---------- isa-version ----------
function isaVersion(): void {
  const { values: a } = parseArgs({ args: rest, options: { hamal: { type: 'string' } } });
  if (!a.hamal) fail('usage: isa-version --hamal <dir>');
  console.log(isaVersionOf(readWorkflow(a.hamal)));
}

// ---------- daily ----------
function daily(): void {
  const { values: a } = parseArgs({ args: rest, options: { hamal: { type: 'string' }, ref: { type: 'string', default: 'main' }, since: { type: 'string', default: '2026-11-20' } } });
  if (!a.hamal) fail('usage: daily --hamal <dir> [--ref main] [--since 2026-11-20]');
  const commits = git(a.hamal, 'log', '--first-parent', '--reverse', `--since=${a.since}`, '--format=%H %cI', a.ref)
    .split('\n').filter(Boolean).map(line => {
      const [sha = '', committedAt = ''] = line.split(' ');
      return { sha, committedAt };
    });
  console.log(lastOfEachDay(commits).join('\n'));
}

// ---------- backfill ----------
// 子プロセスを非同期に走らせる（サイズごとの sim を並列に回すため）
function spawnAsync(cmd: string, args: readonly string[], log: string): Promise<boolean> {
  return new Promise(res => {
    mkdirSync(dirname(log), { recursive: true });
    const fd = openSync(log, 'w');
    const p = spawn(cmd, args, { stdio: ['ignore', fd, fd] });
    p.on('close', code => res(code === 0));
    p.on('error', () => res(false));
  });
}

// simulator のその sha をビルドして、sim のあるディレクトリを返す（sha ごとに使い回す）
function simAt(repo: string, sha: string): string {
  const dir = join(CACHE, `sim-${sha}`);
  if (existsSync(join(dir, 'sim'))) return dir;
  if (existsSync(dir)) git(repo, 'worktree', 'remove', '--force', dir);
  git(repo, 'worktree', 'add', '--detach', dir, sha);
  sh('make', ['-C', dir, 'sim'], { stdio: ['ignore', 'inherit', 'inherit'] });
  return dir;
}

// isa のそのバージョンを入れて、実行ファイルを返す（バージョンごとに使い回す）
function isaAt(version: string): string {
  const root = join(CACHE, `isa-${version}`), bin = join(root, 'bin', 'isa');
  if (!existsSync(bin))
    sh('cargo', ['install', '--locked', '--git', 'https://github.com/cpuex26-5/isa', '--tag', version, '--root', root], { stdio: ['ignore', 'inherit', 'inherit'] });
  return bin;
}

async function backfill(): Promise<void> {
  const { values: a, positionals: revs } = parseArgs({ args: rest, allowPositionals: true, options: {
    hamal: { type: 'string' }, simulator: { type: 'string' }, 'simulator-sha': { type: 'string' },
    sizes: { type: 'string', default: SIZES.join(',') }, data: { type: 'string', default: 'data' }, force: { type: 'boolean', default: false },
  } });
  if (!a.hamal || !a.simulator || !revs.length)
    fail('usage: backfill --hamal <hamal の clone> --simulator <simulator の clone> [--simulator-sha <sha>] [--sizes 128,256,512] [--data data] [--force] <rev>...');
  const hamalRepo = resolve(a.hamal), simRepo = resolve(a.simulator), data = resolve(a.data);
  const sizes = a.sizes.split(',').map(s => Size.parse(s.trim()));
  const self = resolve(import.meta.filename);

  for (const rev of revs) {
    const sha = git(hamalRepo, 'rev-parse', `${rev}^{commit}`).trim(), short = sha.slice(0, 7);
    if (!a.force && existsSync(join(data, `${sha}.json`))) {
      console.log(`${short}: 記録済み（--force で測り直す）`);
      continue;
    }
    const simRev = gitlinkOf(git(hamalRepo, 'ls-tree', sha, 'simulator')) ?? a['simulator-sha'] ?? BACKFILL_SIMULATOR;
    if (!simRev) fail(`${short}: simulator の submodule が無い。--simulator-sha で使う sim の sha を渡す`);
    const simSha = git(simRepo, 'rev-parse', `${simRev}^{commit}`).trim();
    const wt = join(CACHE, `hamal-${short}`), results = join(CACHE, `results-${short}`);
    if (existsSync(wt)) git(hamalRepo, 'worktree', 'remove', '--force', wt);
    rmSync(results, { recursive: true, force: true });
    git(hamalRepo, 'worktree', 'add', '--detach', wt, sha);
    // 手元のビルド設定（git の外）も worktree に持ち込む
    if (existsSync(join(hamalRepo, 'cabal.project.local'))) copyFileSync(join(hamalRepo, 'cabal.project.local'), join(wt, 'cabal.project.local'));
    try {
      const sim = simAt(simRepo, simSha), isa = isaAt(isaVersionOf(readWorkflow(wt)));
      console.log(`${short}: hamal をビルドする`);
      const built = spawnSync('cabal', ['build', 'exe:hamal'], { cwd: wt, stdio: ['ignore', 'inherit', 'inherit'] });
      if (built.status !== 0) {
        console.log(`${short}: hamal のビルドに失敗したので記録しない`);
        continue;
      }
      const compiler = sh('cabal', ['list-bin', 'exe:hamal'], { cwd: wt }).trim();
      console.log(`${short}: ${sizes.map(s => `minrt${s}`).join(' / ')} を並列に計測する（ログは ${results}/<サイズ>.log）`);
      const ok = await Promise.all(sizes.map(size => spawnAsync(process.execPath, [self, 'run', '--hamal', wt, '--compiler', compiler, '--sim', sim, '--isa', isa, '--size', size, '--out', join(results, `${size}.json`)], join(results, `${size}.log`))));
      sizes.forEach((s, i) => console.log(`${short}: minrt${s} ${ok[i] ? '成功' : '失敗（skip）'}`));
      sh(process.execPath, [self, 'record', '--hamal', wt, '--results', results, '--data', data, '--simulator', simSha], { stdio: ['ignore', 'inherit', 'inherit'] });
    } finally {
      git(hamalRepo, 'worktree', 'remove', '--force', wt);
    }
  }
}

switch (command) {
  case 'run': run(); break;
  case 'record': record(); break;
  case 'isa-version': isaVersion(); break;
  case 'daily': daily(); break;
  case 'backfill': await backfill(); break;
  default: fail('usage: node scripts/measure.ts run|record|isa-version|daily|backfill ...（各サブコマンドの引数はファイル先頭の説明）');
}
