// グラフ: cycle と instr count を「重ねて揃える」（対数、同じ縮尺、表示範囲の中で中央を揃える）。
// 横は commit 順の等間隔。ピンチとドラッグで表示範囲を動かし、縦軸は約 0.3 秒で追従する。
import { escapeHtml, monthDay, sciHtml, sciSvg } from './format.ts';
import type { Run } from './model.ts';

const SERIES = [
  { key: 'cycle', name: 'cycle', color: 'var(--cycle)', side: '左' },
  { key: 'instr', name: 'instr count', color: 'var(--instr)', side: '右' },
] as const;
type SeriesKey = (typeof SERIES)[number]['key'];
const valueOf = (r: Run, key: SeriesKey): number => (key === 'cycle' ? r.report.cycle_count : r.report.instr_count);
const logOf = (r: Run, key: SeriesKey): number => Math.log(Math.max(1, valueOf(r, key)));

// 直近ボタンの点数（点の総数がこれ以下なら出さない）
export const PRESETS = ['all', 50, 15] as const;
export type Preset = (typeof PRESETS)[number];
const presetLabel = (p: Preset): string => (p === 'all' ? '全期間' : `直近 ${p} 点`);

const MINSPAN = 5;
// グラフの幅がこれ未満なら、左右の余白（目盛りの文字の分）を詰める
const NARROW = 560;
// 描く範囲の幅がこれ未満なら、凡例の「（左の目盛り）」を省く（目盛りの側は軸の色と凡例の位置でわかる）
const LEGEND_SIDE = 380;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// 時定数（ms）: 横、縦軸、選択線
const tau = () => (reduced.matches ? { x: 1, y: 1, sel: 1 } : { x: 70, y: 95, sel: 55 });

export interface View { readonly a: number; readonly b: number }
// 縦の範囲（対数）。表示範囲の中で両系列の中央を揃え、縦幅は広い方に合わせる
interface Track { L: number; H: number }

export interface PlotHooks {
  onSelect(i: number): void;
}

export interface Plot {
  // 系列を入れ替える（サイズの切り替え）。view が preset ならその範囲に、View ならその範囲にする
  load(runs: readonly Run[], sel: number, view: View | Preset): void;
  view(): { view: View; preset: Preset | null };
}

export function createPlot(hooks: PlotHooks): Plot {
  const $ = <E extends Element>(sel: string): E => {
    const el = document.querySelector<E>(sel);
    if (!el) throw new Error(`${sel} が無い`);
    return el;
  };
  const svg = $<SVGSVGElement>('#main'), layer = $<SVGGElement>('#layer'), hit = $<SVGRectElement>('#hit');
  const clip = $<SVGRectElement>('#clip rect'), ov = $<SVGSVGElement>('#ov'), ovl = $<SVGGElement>('#ovl');
  const presetBox = $<HTMLElement>('#presets');
  const rc = $<HTMLElement>('#rc'), ri = $<HTMLElement>('#ri'), rw = $<HTMLElement>('#rw');

  let runs: readonly Run[] = [];
  let n = 0, F0 = -0.5, F1 = -0.5;
  let sel = 0, selPos = 0, hover: number | null = null;
  let x: View = { a: 0, b: 1 }, xt: View = { a: 0, b: 1 };
  let tracks: [Track, Track] | null = null;
  let momentum: { v: number } | null = null;

  const G = { W: 0, H: 0, M: { l: 76, r: 76, t: 26, b: 32 }, pw: 0, ph: 0, OW: 0, OH: 0 };

  // ---------- 表示範囲 ----------
  function extent(key: SeriesKey, a: number, b: number): [number, number] | null {
    let lo = Infinity, hi = -Infinity;
    for (let i = Math.max(0, Math.ceil(a)); i <= Math.min(n - 1, Math.floor(b)); i++) {
      const u = logOf(runs[i]!, key);
      if (u < lo) lo = u;
      if (u > hi) hi = u;
    }
    return lo === Infinity ? null : [lo, hi];
  }
  function targetTracks(): [Track, Track] | null {
    const ext = [extent('cycle', xt.a, xt.b), extent('instr', xt.a, xt.b)] as const;
    const [e0, e1] = ext;
    if (!e0 || !e1) return tracks;
    const span = Math.max(e0[1] - e0[0], e1[1] - e1[0]);
    const w = span + 2 * Math.max(span * 0.09, 0.0015);
    const t = ([lo, hi]: [number, number]): Track => ({ L: (lo + hi) / 2 - w / 2, H: (lo + hi) / 2 + w / 2 });
    return [t(e0), t(e1)];
  }
  function clampView(a: number, b: number): View {
    const span = Math.min(F1 - F0, Math.max(MINSPAN, b - a));
    a = Math.max(F0, Math.min(F1 - span, a));
    return { a, b: a + span };
  }
  const presetView = (p: Preset): View => (p === 'all' ? { a: F0, b: F1 } : { a: n - p - 0.5, b: F1 });
  function pressedPreset(): Preset | null {
    return PRESETS.find(p => (p === 'all' || p < n) && Math.abs(presetView(p).a - xt.a) < 0.01 && Math.abs(F1 - xt.b) < 0.01) ?? null;
  }
  function setView(a: number, b: number, immediate: boolean): void {
    xt = clampView(a, b);
    if (immediate) x = { ...xt };
    const on = pressedPreset();
    presetBox.querySelectorAll<HTMLButtonElement>('button').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.preset === String(on)));
    });
    kick();
  }

  // ---------- アニメーション ----------
  let raf = 0, lastT = 0;
  function kick(): void {
    if (!raf) raf = requestAnimationFrame(tick);
  }
  const ease = (cur: number, tgt: number, k: number, eps: number): [number, boolean] => {
    const d = tgt - cur;
    return Math.abs(d) > eps ? [cur + d * k, true] : [tgt, false];
  };
  function tick(t: number): void {
    raf = 0;
    const dt = lastT ? Math.min(50, t - lastT) : 16;
    lastT = t;
    let moving = false, m: boolean;
    if (momentum) {
      // ドラッグを離した後の慣性
      const span = xt.b - xt.a, want = xt.a + momentum.v * dt, { a } = clampView(want, want + span);
      xt = { a, b: a + span };
      x = { ...xt };
      momentum.v *= Math.exp(-dt / 300);
      if (Math.abs(a - want) > 1e-6 || Math.abs(momentum.v) < 2e-4) momentum = null;
      else moving = true;
    }
    const T = tau(), kx = 1 - Math.exp(-dt / T.x), ky = 1 - Math.exp(-dt / T.y), ks = 1 - Math.exp(-dt / T.sel);
    let a: number, b: number;
    [a, m] = ease(x.a, xt.a, kx, 0.002); moving ||= m;
    [b, m] = ease(x.b, xt.b, kx, 0.002); moving ||= m;
    x = { a, b };
    [selPos, m] = ease(selPos, sel, ks, 0.003); moving ||= m;
    const tg = targetTracks();
    if (tg) {
      if (!tracks) tracks = [{ ...tg[0] }, { ...tg[1] }];
      else for (const k of [0, 1] as const) {
        const c = tracks[k], g = tg[k], eps = (g.H - g.L) * 0.0006;
        [c.L, m] = ease(c.L, g.L, ky, eps); moving ||= m;
        [c.H, m] = ease(c.H, g.H, ky, eps); moving ||= m;
      }
    }
    draw();
    if (moving) raf = requestAnimationFrame(tick);
    else lastT = 0;
  }

  // ---------- 寸法 ----------
  function layout(): void {
    const r = svg.getBoundingClientRect();
    G.W = r.width; G.H = r.height;
    G.M.l = G.M.r = G.W < NARROW ? 60 : 76;
    // グラフの上下の文字を左の軸に揃える
    svg.parentElement?.style.setProperty('--ml', `${G.M.l}px`);
    G.pw = Math.max(1, G.W - G.M.l - G.M.r); G.ph = Math.max(1, G.H - G.M.t - G.M.b);
    svg.setAttribute('viewBox', `0 0 ${G.W} ${G.H}`);
    hit.setAttribute('x', String(G.M.l - 10)); hit.setAttribute('y', '0');
    hit.setAttribute('width', String(G.pw + 20)); hit.setAttribute('height', String(G.H));
    clip.setAttribute('x', String(G.M.l - 6)); clip.setAttribute('y', String(G.M.t - 6));
    clip.setAttribute('width', String(G.pw + 12)); clip.setAttribute('height', String(G.ph + 12));
    const o = ov.getBoundingClientRect();
    G.OW = o.width; G.OH = o.height;
    ov.setAttribute('viewBox', `0 0 ${G.OW} ${G.OH}`);
    ovCache = null;
  }
  const X = (i: number): number => G.M.l + ((i - x.a) / (x.b - x.a)) * G.pw;
  const idxAt = (px: number): number => x.a + ((px - G.M.l) / G.pw) * (x.b - x.a);
  const nearest = (px: number): number => Math.max(0, Math.min(n - 1, Math.round(idxAt(px))));
  const localX = (e: { clientX: number }): number => e.clientX - svg.getBoundingClientRect().left;
  const yOf = (tr: Track) => (u: number): number => G.M.t + G.ph - ((u - tr.L) / (tr.H - tr.L)) * G.ph;

  // ---------- 目盛り ----------
  function nice(lo: number, hi: number, count: number): number[] {
    const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) ?? 10 * mag;
    const t: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) t.push(v);
    return t;
  }
  // 縦軸の目盛り: 広い範囲では 1・2・5 などの切りのよい値を、間隔が 24px 以上空く細かさで選ぶ
  function ticksFor(tr: Track): number[] {
    const lo = Math.exp(tr.L), hi = Math.exp(tr.H), Y = yOf(tr);
    if (hi / lo > 1.8) {
      const levels = [[1], [1, 2, 5], [1, 1.5, 2, 3, 5, 7], [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8]];
      let best: number[] | null = null;
      for (const lv of levels) {
        const c: number[] = [];
        for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++)
          for (const mm of lv) {
            const v = mm * 10 ** e;
            if (v >= lo && v <= hi) c.push(v);
          }
        c.sort((p, q) => p - q);
        const fits = c.length >= 2 && c.every((v, j) => !j || Y(Math.log(c[j - 1]!)) - Y(Math.log(v)) >= 24);
        if (fits) best = c;
        else if (best) break;
      }
      if (best) return best;
    }
    return nice(lo, hi, Math.max(2, Math.round(G.ph / 46)));
  }
  // 日付の目盛りに使う、ローカル時刻での通し日数
  const dayNum = (d: Date): number => Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5);

  // ---------- 描画 ----------
  function draw(): void {
    const tr = tracks;
    if (!tr || !n) return;
    const { M, pw, ph } = G, { a, b } = x, ppp = pw / (b - a), bottom = M.t + ph;
    const i0 = Math.max(0, Math.floor(a) - 1), i1 = Math.min(n - 1, Math.ceil(b) + 1);
    const ia = Math.max(0, Math.ceil(a)), ib = Math.min(n - 1, Math.floor(b));
    const Ys = [yOf(tr[0]), yOf(tr[1])] as const;
    let s = '';
    // 縦軸の目盛り: 左は cycle、右は instr count。格子は左（cycle）の目盛りに引く
    const side = pw >= LEGEND_SIDE;
    for (const k of [0, 1] as const) {
      const se = SERIES[k], right = k === 1, label = side ? `${se.name}（${se.side}の目盛り）` : se.name;
      for (const v of ticksFor(tr[k])) {
        const y = Ys[k](Math.log(v));
        if (!right) {
          s += `<line x1="${M.l}" x2="${M.l + pw}" y1="${y}" y2="${y}" stroke="var(--grid)"/>`;
          s += `<line x1="${M.l - 5}" x2="${M.l}" y1="${y}" y2="${y}" stroke="${se.color}" stroke-width="2"/>`;
          s += `<text x="${M.l - 8}" y="${y + 4}" text-anchor="end">${sciSvg(v)}</text>`;
        } else {
          s += `<line x1="${M.l + pw}" x2="${M.l + pw + 5}" y1="${y}" y2="${y}" stroke="${se.color}" stroke-width="2"/>`;
          s += `<text x="${M.l + pw + 8}" y="${y + 4}">${sciSvg(v)}</text>`;
        }
      }
      const ty = M.t + 4;
      s += right
        ? `<line x1="${M.l + pw - 22}" x2="${M.l + pw - 8}" y1="${ty}" y2="${ty}" stroke="${se.color}" stroke-width="3"/>` +
          `<text class="lg" x="${M.l + pw - 28}" y="${ty + 4}" text-anchor="end">${label}</text>`
        : `<line x1="${M.l + 8}" x2="${M.l + 22}" y1="${ty}" y2="${ty}" stroke="${se.color}" stroke-width="3"/>` +
          `<text class="lg" x="${M.l + 28}" y="${ty + 4}">${label}</text>`;
    }
    // 縦軸の線: どちらの目盛りがどちらの線のものかを色で示す
    s += `<line x1="${M.l}" x2="${M.l}" y1="${M.t}" y2="${bottom}" stroke="var(--cycle)" stroke-width="2.5"/>` +
      `<line x1="${M.l + pw}" x2="${M.l + pw}" y1="${M.t}" y2="${bottom}" stroke="var(--instr)" stroke-width="2.5"/>` +
      `<line x1="${M.l}" x2="${M.l + pw}" y1="${bottom}" y2="${bottom}" stroke="var(--rule)"/>`;
    // 日付の目盛り（表示範囲の日数に応じて間引く）
    if (ia <= ib) {
      const days = Math.max(1, dayNum(runs[ib]!.date) - dayNum(runs[ia]!.date) + 1);
      const step = [1, 2, 7, 14, 28, 56].find(st => (st * pw) / days >= 58) ?? 56;
      let lastBucket: number | null = null, lastX = -1e9;
      for (let i = ia; i <= ib; i++) {
        const d = runs[i]!.date, bk = Math.floor(dayNum(d) / step), px = X(i);
        if (bk !== lastBucket && px - lastX >= 46) {
          s += `<line x1="${px}" x2="${px}" y1="${bottom}" y2="${bottom + 4}" stroke="var(--ink3)"/>`;
          s += `<text x="${px}" y="${bottom + 22}" text-anchor="middle">${monthDay(d)}</text>`;
          lastX = px;
        }
        lastBucket = bk;
      }
    }
    // 系列（instr を先に、cycle を上に重ねる）。sim を更新した点だけ色を変える
    for (const k of [1, 0] as const) {
      const se = SERIES[k], Y = Ys[k];
      let d = '', dots = '', sims = '';
      for (let i = i0; i <= i1; i++) {
        const r = runs[i]!, px = X(i).toFixed(1), py = Y(logOf(r, se.key)).toFixed(1);
        d += (d ? 'L' : 'M') + px + ' ' + py;
        if (r.simUpdated) sims += `<circle cx="${px}" cy="${py}" r="4.2" fill="var(--sim)" stroke="var(--bg)" stroke-width="1.5"/>`;
        else if (ppp >= 7) dots += `<circle cx="${px}" cy="${py}" r="2.6" fill="${se.color}"/>`;
      }
      s += `<g clip-path="url(#clip)"><path d="${d}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round"/>${dots}${sims}</g>`;
    }
    // マウスを置いた点
    if (hover !== null && hover !== sel && hover >= a && hover <= b) {
      const px = X(hover), r = runs[hover]!;
      s += `<line x1="${px}" x2="${px}" y1="${M.t}" y2="${bottom}" stroke="var(--ink)" stroke-opacity=".2" stroke-dasharray="2 3"/>`;
      for (const k of [0, 1] as const)
        s += `<circle cx="${px}" cy="${Ys[k](logOf(r, SERIES[k].key))}" r="4" fill="${SERIES[k].color}" stroke="var(--bg)" stroke-width="2"/>`;
    }
    // 選んだ点（隣の点へ滑らかに移る）
    if (selPos >= a - 1 && selPos <= b + 1) {
      const px = X(selPos), j = Math.max(0, Math.min(n - 1, Math.floor(selPos))), t = selPos - j;
      const ra = runs[j]!, rb = runs[Math.min(n - 1, j + 1)]!;
      s += `<line x1="${px}" x2="${px}" y1="${M.t}" y2="${bottom}" stroke="var(--ink)" stroke-opacity=".45"/>`;
      for (const k of [0, 1] as const) {
        const { key, color } = SERIES[k], Y = Ys[k], py = Y(logOf(ra, key)) * (1 - t) + Y(logOf(rb, key)) * t;
        s += `<circle cx="${px}" cy="${py}" r="5" fill="${color}" stroke="var(--bg)" stroke-width="2"/>`;
      }
    }
    layer.innerHTML = s;
    drawOverview();
    readout();
  }

  // 全期間の中での表示範囲を示す細い帯（操作はしない）
  let ovCache: string | null = null;
  function drawOverview(): void {
    const top = 4, h = G.OH - 8, Xo = (i: number): number => G.M.l + ((i - F0) / (F1 - F0)) * G.pw;
    if (ovCache === null) {
      const ys = SERIES.map(se => runs.map(r => logOf(r, se.key)));
      const all = ys.flat(), lo = Math.min(...all), hi = Math.max(...all);
      const Y = (u: number): number => top + h - (hi > lo ? ((u - lo) / (hi - lo)) * h : h / 2);
      ovCache =
        `<rect x="${G.M.l}" y="${top - 2}" width="${G.pw}" height="${h + 4}" rx="3" fill="var(--bg2)"/>` +
        SERIES.map((se, k) => `<path d="${ys[k]!.map((u, i) => (i ? 'L' : 'M') + Xo(i).toFixed(1) + ' ' + Y(u).toFixed(1)).join('')}" fill="none" stroke="${se.color}" stroke-width="1.2" opacity=".85"/>`).join('') +
        runs.map((r, i) => (r.simUpdated ? `<circle cx="${Xo(i)}" cy="${Y(logOf(r, 'cycle'))}" r="2.2" fill="var(--sim)"/>` : '')).join('');
    }
    const xa = Xo(x.a), xb = Xo(x.b);
    ovl.innerHTML = ovCache +
      `<rect x="${G.M.l}" y="${top - 2}" width="${Math.max(0, xa - G.M.l)}" height="${h + 4}" fill="var(--dim)"/>` +
      `<rect x="${xb}" y="${top - 2}" width="${Math.max(0, G.M.l + G.pw - xb)}" height="${h + 4}" fill="var(--dim)"/>` +
      `<rect x="${xa}" y="${top - 2}" width="${Math.max(1, xb - xa)}" height="${h + 4}" rx="3" fill="none" stroke="var(--ink2)"/>`;
  }

  // グラフの上の 1 行: マウスを置いた点（なければ選んだ点）
  function readout(): void {
    const r = runs[hover ?? sel];
    if (!r) return;
    rc.innerHTML = sciHtml(valueOf(r, 'cycle'));
    ri.innerHTML = sciHtml(valueOf(r, 'instr'));
    rw.innerHTML = `<code>${r.sha.slice(0, 7)}</code>　${escapeHtml(r.subject)}　${monthDay(r.date)}${r.simUpdated ? '　<span class="tag">sim を更新</span>' : ''}`;
  }

  function select(i: number): void {
    const j = Math.max(0, Math.min(n - 1, i));
    if (j === sel) return;
    sel = j;
    hooks.onSelect(j);
    kick();
  }

  // ---------- 操作（ピンチとドラッグ） ----------
  let drag: { x0: number; moved: boolean; view: View; hist: [number, number][] } | null = null;
  hit.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !n) return;
    hit.setPointerCapture(e.pointerId);
    momentum = null;
    drag = { x0: localX(e), moved: false, view: xt, hist: [[performance.now(), xt.a]] };
  });
  hit.addEventListener('pointermove', e => {
    if (!n) return;
    const px = localX(e);
    if (drag) {
      if (!drag.moved && Math.abs(px - drag.x0) > 4) {
        drag.moved = true;
        svg.classList.add('grabbing');
      }
      if (drag.moved) {
        const di = ((px - drag.x0) / G.pw) * (drag.view.b - drag.view.a);
        setView(drag.view.a - di, drag.view.b - di, true);
        const now = performance.now();
        drag.hist.push([now, xt.a]);
        while (drag.hist.length > 2 && now - drag.hist[0]![0] > 90) drag.hist.shift();
      }
    }
    const i = nearest(px);
    if (i !== hover) {
      hover = i;
      kick();
    }
  });
  hit.addEventListener('pointerup', e => {
    if (!drag) return;
    if (!drag.moved) select(nearest(localX(e)));
    else {
      const [t0, a0] = drag.hist[0]!, now = performance.now();
      const v = now - t0 > 5 ? (xt.a - a0) / (now - t0) : 0;
      if (!reduced.matches && (Math.abs(v) * G.pw) / (xt.b - xt.a) > 0.15) momentum = { v };
    }
    drag = null;
    svg.classList.remove('grabbing');
    kick();
  });
  hit.addEventListener('pointerleave', () => {
    if (!drag) {
      hover = null;
      kick();
    }
  });
  hit.addEventListener('dblclick', () => setView(F0, F1, false));
  svg.addEventListener('wheel', e => {
    if (!n) return;
    const px = localX(e), span = xt.b - xt.a;
    if (e.ctrlKey || e.metaKey) {
      // ピンチ（トラックパッドは ctrlKey 付きの wheel になる）: カーソル位置を中心に拡大縮小
      e.preventDefault();
      momentum = null;
      const c = xt.a + ((px - G.M.l) / G.pw) * span, k = Math.exp(Math.max(-50, Math.min(50, e.deltaY)) * 0.006);
      setView(c - (c - xt.a) * k, c + (xt.b - c) * k, true);
    } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      // 横スクロールで移動。縦スクロールはページのスクロールに渡す
      e.preventDefault();
      momentum = null;
      const di = (e.deltaX / G.pw) * span;
      setView(xt.a + di, xt.b + di, true);
    }
  }, { passive: false });
  // Safari のピンチ
  interface GestureEvent extends UIEvent { readonly scale: number; readonly clientX: number }
  let gesture: { view: View; px: number } | null = null;
  svg.addEventListener('gesturestart', e => {
    e.preventDefault();
    gesture = { view: xt, px: localX(e as GestureEvent) };
  });
  svg.addEventListener('gesturechange', e => {
    if (!gesture) return;
    e.preventDefault();
    const { view: v, px } = gesture, c = v.a + ((px - G.M.l) / G.pw) * (v.b - v.a), k = 1 / (e as GestureEvent).scale;
    setView(c - (c - v.a) * k, c + (v.b - c) * k, true);
  });
  svg.addEventListener('gestureend', () => {
    gesture = null;
  });

  // ← → で隣の点へ。表示範囲の外に出たら範囲がついてくる
  addEventListener('keydown', e => {
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.metaKey || e.ctrlKey || e.altKey || !n) return;
    e.preventDefault();
    select(sel + (e.key === 'ArrowLeft' ? -1 : 1));
    const { a, b } = xt;
    if (sel < a + 0.5) setView(sel - 0.5, sel - 0.5 + (b - a), false);
    else if (sel > b - 0.5) setView(sel + 0.5 - (b - a), sel + 0.5, false);
  });

  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.dataset.preset = String(p);
    btn.textContent = presetLabel(p);
    btn.addEventListener('click', () => {
      momentum = null;
      const v = presetView(p);
      setView(v.a, v.b, false);
    });
    presetBox.append(btn);
  }

  // グラフの大きさは盤面の格子で決まる（命令の内訳の高さや書体の読み込みで変わる）ので、変わるたびに測り直す
  new ResizeObserver(() => {
    layout();
    kick();
  }).observe(svg);
  layout();

  return {
    load(next, nextSel, view) {
      runs = next;
      n = runs.length;
      F0 = -0.5;
      F1 = n - 0.5;
      sel = Math.max(0, Math.min(n - 1, nextSel));
      selPos = sel;
      hover = null;
      momentum = null;
      ovCache = null;
      // 点がその数に満たないうちは直近ボタンを出さない
      presetBox.querySelectorAll<HTMLButtonElement>('button').forEach(btn => {
        const p = btn.dataset.preset;
        btn.hidden = p !== 'all' && Number(p) >= n;
      });
      const v = typeof view === 'object' ? view : presetView(view === 'all' || view < n ? view : 'all');
      setView(v.a, v.b, true);
    },
    view: () => ({ view: xt, preset: pressedPreset() }),
  };
}
