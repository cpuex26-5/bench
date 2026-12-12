/// <reference types="vite/client" />
import { SIZES } from './consts.ts';
import { createDetail } from './detail.ts';
import { must } from './dom.ts';
import { localRun, nearestByOrd, remapIndex, seriesOf, type Run } from './model.ts';
import { createPlot } from './plot.ts';
import type { Bench, SimReport, Size } from './schema.ts';

const state = must<HTMLElement>('#state');

// pnpm dev のときだけ、手元で測った sim の JSON（local/<size>.json）を最新の点の次に出す。
// Accept を JSON に限るのは、無いファイルに dev server が index.html を返さないように
async function loadLocal(bench: Bench, size: Size): Promise<Run | null> {
  if (!import.meta.env.DEV) return null;
  const url = `local/${size}.json`;
  const res = await fetch(url, { cache: 'no-cache', headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const modified = res.headers.get('last-modified');
  return localRun(bench, (await res.json()) as SimReport, modified ? new Date(modified) : new Date(), url);
}

async function load(): Promise<Record<Size, Run[]>> {
  const res = await fetch('bench.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`bench.json: ${res.status}`);
  // 集約時にスキーマで検査済み
  const bench = (await res.json()) as Bench;
  return Object.fromEntries(await Promise.all(SIZES.map(async s => {
    const local = await loadLocal(bench, s);
    return [s, local ? [...seriesOf(bench, s), local] : seriesOf(bench, s)];
  }))) as Record<Size, Run[]>;
}

function start(series: Record<Size, Run[]>): void {
  // 初期表示は 128。128 に点が無ければ点のある最初のサイズ
  const initial = SIZES.find(s => series[s].length);
  if (!initial) {
    state.textContent = 'まだ計測結果がありません';
    return;
  }
  state.hidden = true;
  let size: Size = initial;

  const detail = createDetail(must('#nums'), must('#mix'));
  let sel = series[size].length - 1;
  const plot = createPlot({
    onSelect(i) {
      sel = i;
      detail.render(series[size][i]!, true);
    },
  });

  // サイズの切り替え: 同じ commit（無ければ commit 順で最も近い点）を選んだまま、同じ範囲（全期間なら全期間）を見せる
  const sizeBox = must<HTMLElement>('#sizes');
  for (const s of SIZES) {
    const btn = document.createElement('button');
    btn.textContent = s === '128' ? 'minrt128' : s;
    btn.setAttribute('aria-pressed', String(s === size));
    btn.disabled = !series[s].length;
    btn.addEventListener('click', () => {
      if (s === size) return;
      const prev = series[size], next = series[s];
      const view = plot.view();
      sel = nearestByOrd(next, prev[sel]!.ord);
      size = s;
      sizeBox.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      plot.load(next, sel, view && { a: remapIndex(prev, next, view.a + 0.5) - 0.5, b: remapIndex(prev, next, view.b - 0.5) + 0.5 });
      detail.render(next[sel]!, true);
    });
    sizeBox.append(btn);
  }

  // 初期表示は全期間で、最新の点を選んだ状態
  plot.load(series[size], sel, null);
  detail.render(series[size][sel]!, false);
}

load().then(start, (e: unknown) => {
  state.textContent = 'データを読み込めませんでした';
  console.error(e);
});
