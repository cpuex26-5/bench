import { SIZES, type Bench, type BenchPoint, type DataFile, type Env, type Size } from './schema.ts';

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
