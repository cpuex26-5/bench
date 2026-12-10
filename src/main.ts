import { createDetail } from './detail.ts';
import { nearestByOrd, remapIndex, seriesOf, type Run } from './model.ts';
import { createPlot } from './plot.ts';
import { SIZES } from './consts.ts';
import type { Bench, Size } from './schema.ts';

function must<E extends Element>(sel: string): E {
  const el = document.querySelector<E>(sel);
  if (!el) throw new Error(`${sel} が無い`);
  return el;
}

const state = must<HTMLElement>('#state');

async function load(): Promise<Bench> {
  const res = await fetch('bench.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`bench.json: ${res.status}`);
  // 集約時にスキーマで検査済み
  return (await res.json()) as Bench;
}

function start(bench: Bench): void {
  const series = Object.fromEntries(SIZES.map(s => [s, seriesOf(bench, s)])) as Record<Size, Run[]>;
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

  // サイズの切り替え: 同じ commit（無ければ commit 順で最も近い点）を選んだまま、同じ範囲を見せる
  const sizeBox = must<HTMLElement>('#sizes');
  for (const s of SIZES) {
    const btn = document.createElement('button');
    btn.textContent = s === '128' ? 'minrt128' : s;
    btn.setAttribute('aria-pressed', String(s === size));
    btn.disabled = !series[s].length;
    btn.addEventListener('click', () => {
      if (s === size) return;
      const prev = series[size], next = series[s];
      const { view, preset } = plot.view();
      sel = nearestByOrd(next, prev[sel]!.ord);
      size = s;
      sizeBox.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      plot.load(next, sel, preset ?? { a: remapIndex(prev, next, view.a + 0.5) - 0.5, b: remapIndex(prev, next, view.b - 0.5) + 0.5 });
      detail.render(next[sel]!, true);
    });
    sizeBox.append(btn);
  }

  // 初期表示は全期間で、最新の点を選んだ状態
  plot.load(series[size], sel, 'all');
  detail.render(series[size][sel]!, false);
}

load().then(start, (e: unknown) => {
  state.textContent = 'データを読み込めませんでした';
  console.error(e);
});
