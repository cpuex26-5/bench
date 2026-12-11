// サイトに含めるデータ（集約した bench.json と、各点の元ファイル data/<sha>.json）を作る。
// 本物のデータ（aggregate.ts）と架空のデータ（demo.ts）で共有する。
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SIZES, type Bench, type BenchPoint, type DataFile, type Env, type Size } from '../src/schema.ts';

// history: hamal の main の first-parent の sha（古い順）。これが横軸の「commit 順」。
// main に無い sha の点は捨てる。サイズごとに前に計測した点の環境を prev に持たせる。
export function aggregate(files: readonly DataFile[], history: readonly string[]): Bench {
  const rank = new Map(history.map((sha, i) => [sha, i]));
  const sorted = files
    .filter(f => rank.has(f.hamal.sha))
    .sort((x, y) => (rank.get(x.hamal.sha) ?? 0) - (rank.get(y.hamal.sha) ?? 0));
  const last: Partial<Record<Size, Env>> = {};
  const points = sorted.map((f): BenchPoint => {
    const prev: Partial<Record<Size, Env>> = {};
    for (const size of SIZES) {
      if (!f.results[size]) continue;
      const env = last[size];
      if (env) prev[size] = env;
      last[size] = { simulator: f.simulator, isa: f.isa };
    }
    return { ...f, prev };
  });
  return { points };
}

// out/bench.json と out/data/<sha>.json（詳細欄の「この点の JSON」のリンク先）を書く。前回の out/data/ は消してから書く。
// raw は各点の元ファイルの中身（そのまま置く）
export function writeSite(out: string, bench: Bench, raw: ReadonlyMap<string, string>): void {
  rmSync(join(out, 'data'), { recursive: true, force: true });
  mkdirSync(join(out, 'data'), { recursive: true });
  for (const p of bench.points) {
    const text = raw.get(p.hamal.sha);
    if (text === undefined) throw new Error(`元ファイルが無い: ${p.hamal.sha}`);
    writeFileSync(join(out, 'data', `${p.hamal.sha}.json`), text);
  }
  writeFileSync(join(out, 'bench.json'), JSON.stringify(bench));
}
