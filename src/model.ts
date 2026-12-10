import type { Bench, Env, Size, SimReport } from './schema.ts';

// 1 サイズの 1 点。ord は全サイズ共通の commit 順（集約 JSON の points の位置）
export interface Run {
  readonly ord: number;
  readonly sha: string;
  readonly subject: string;
  readonly date: Date;
  readonly env: Env;
  readonly prev: Env | undefined;
  readonly simUpdated: boolean;
  readonly report: SimReport;
}

// そのサイズで計測した点だけを commit 順に並べる（skip された点はそのサイズのグラフに出ない）
export function seriesOf(bench: Bench, size: Size): Run[] {
  const runs: Run[] = [];
  bench.points.forEach((p, ord) => {
    const report = p.results[size];
    if (!report) return;
    const prev = p.prev[size];
    runs.push({
      ord,
      sha: p.hamal.sha,
      subject: p.hamal.subject,
      date: new Date(p.hamal.committedAt),
      env: { simulator: p.simulator, isa: p.isa },
      prev,
      simUpdated: prev !== undefined && prev.simulator.sha !== p.simulator.sha,
      report,
    });
  });
  return runs;
}

const ordOf = (runs: readonly Run[], i: number): number => runs[i]?.ord ?? 0;

// commit 順の位置 ord に最も近い点の添字
export function nearestByOrd(runs: readonly Run[], ord: number): number {
  let best = 0;
  for (let i = 1; i < runs.length; i++) if (Math.abs(ordOf(runs, i) - ord) < Math.abs(ordOf(runs, best) - ord)) best = i;
  return best;
}

// 系列 from の（小数の）添字 x を、同じ commit の位置にあたる系列 to の添字に写す。両端の外は端に寄せる
export function remapIndex(from: readonly Run[], to: readonly Run[], x: number): number {
  const xi = Math.max(0, Math.min(from.length - 1, x));
  const j = Math.floor(xi);
  const ord = ordOf(from, j) + (xi - j) * (ordOf(from, Math.min(from.length - 1, j + 1)) - ordOf(from, j));
  if (ord <= ordOf(to, 0)) return 0;
  for (let i = 1; i < to.length; i++) {
    const o0 = ordOf(to, i - 1), o1 = ordOf(to, i);
    if (ord <= o1) return i - 1 + (ord - o0) / (o1 - o0);
  }
  return to.length - 1;
}
