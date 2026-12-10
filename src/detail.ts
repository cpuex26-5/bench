// 詳細欄: 選んだ点のスナップショット。右の列に見出し・主な数値・cache と分岐予測・実行環境・sim の設定、
// 左下に命令の内訳。点を切り替えると数値は数え上げ、棒は伸び縮みし、順位が変わった行は滑って並び替わる。
// 命令の内訳の列の数は、区画の幅に応じて CSS が決める（--ncol）。
import { comma, digitHtml, escapeHtml, pctText, sciHtml } from './format.ts';
import { KINDS, kindOf } from './kind.ts';
import type { Run } from './model.ts';
import { BRANCH_KINDS } from './consts.ts';
import type { BranchKind, Rate } from './schema.ts';

const HAMAL = 'https://github.com/cpuex26-5/hamal/commit/';
const SIMULATOR = 'https://github.com/cpuex26-5/simulator/commit/';
const MAXCOL = 3;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

const heading = (title: string, note = ''): string =>
  `<div class="hd"><span class="ht">${title}</span>${note ? `<span class="hn">${note}</span>` : ''}</div>`;

function must<E extends Element>(root: ParentNode, sel: string): E {
  const el = root.querySelector<E>(sel);
  if (!el) throw new Error(`${sel} が無い`);
  return el;
}

export interface Detail {
  render(run: Run, animate: boolean): void;
}

export function createDetail(nums: HTMLElement, mix: HTMLElement): Detail {
  // 幅のあるときは、選んだ点の数字（左）と実行環境・sim の設定（右）を横に並べる
  nums.innerHTML = `<div class="ng"><div class="na">
    <div id="dhead"></div>
    <div class="feq">
      <div class="f kn"><div class="l">IPC</div><div class="v"><span id="fipc"></span><span class="un">instr / cycle</span></div></div>
      <div class="op">=</div>
      <div class="f k1"><div class="l">instr count</div><div class="v sci" id="fi"></div><div class="x" id="fix"></div></div>
      <div class="op">/</div>
      <div class="f k0"><div class="l">cycle</div><div class="v sci" id="fc"></div><div class="x" id="fcx"></div></div>
    </div>
    <div class="fl"><span class="l">server.py time</span><span class="v"><span id="ft"></span><span class="un" id="ftu">s</span></span></div>
    <section>${heading('cache と分岐予測')}
      <table class="tb rt"><thead><tr><th></th><th class="r">hit 率</th><th class="r">hit 数</th><th class="r">総数</th></tr></thead><tbody id="rates"></tbody></table></section>
    </div><div class="nb">
    <section>${heading('実行環境', '<a class="raw" id="raw" target="_blank" rel="noopener">この点の JSON を開く</a>')}<table class="tb envt" id="env"></table></section>
    <section>${heading('sim の設定')}<table class="tb cfgt" id="cfg"></table></section>
    </div></div>`;
  mix.innerHTML = `${heading('命令の内訳', '<span id="mixn"></span>')}
    <div class="stk">
      <div class="sb">${KINDS.map(({ id }) => `<span data-k="${id}" style="background:var(--k-${id})"></span>`).join('')}</div>
      <div class="lg">${KINDS.map(({ id, name }) => `<span class="it" data-k="${id}"><i style="background:var(--k-${id})"></i><span class="n">${name}</span><b></b><span class="u">%</span></span>`).join('')}</div>
    </div>
    <div class="cols" id="cols">${Array.from({ length: MAXCOL }, () => `<div class="mcol"><div class="mh"><span>#</span><span>命令</span><span class="r">割合</span><span class="r">回数</span></div></div>`).join('')}</div>`;

  const dhead = must<HTMLElement>(nums, '#dhead');
  const fc = must<HTMLElement>(nums, '#fc'), fcx = must<HTMLElement>(nums, '#fcx');
  const fi = must<HTMLElement>(nums, '#fi'), fix = must<HTMLElement>(nums, '#fix');
  const fipc = must<HTMLElement>(nums, '#fipc'), ft = must<HTMLElement>(nums, '#ft'), ftu = must<HTMLElement>(nums, '#ftu');
  const rates = must<HTMLTableSectionElement>(nums, '#rates'), raw = must<HTMLAnchorElement>(nums, '#raw');
  const env = must<HTMLTableElement>(nums, '#env'), cfg = must<HTMLTableElement>(nums, '#cfg');
  const mixn = must<HTMLElement>(mix, '#mixn');
  const grid = must<HTMLElement>(mix, '#cols');
  const cols = [...grid.querySelectorAll<HTMLElement>('.mcol')];
  const rows = new Map<string, HTMLElement>();
  // 命令の行（多い順）と、それを配ったときの列の数
  let order: HTMLElement[] = [];
  let placed = 0;

  const ncol = (): number => {
    const k = Number.parseInt(getComputedStyle(grid).getPropertyValue('--ncol'), 10);
    return Number.isInteger(k) && k >= 1 && k <= MAXCOL ? k : MAXCOL;
  };
  // 多い順に、上から下・左から右へ列に配る。使わない列は隠す
  function place(): void {
    const k = ncol(), per = Math.ceil(order.length / k);
    order.forEach((r, rank) => cols[Math.floor(rank / per)]!.append(r));
    cols.forEach((c, j) => {
      c.hidden = j >= k;
    });
    placed = k;
  }
  // 区画の幅が変わって列の数が変わったら配り直す
  new ResizeObserver(() => {
    if (order.length && ncol() !== placed) place();
  }).observe(mix);

  // 数え上げの途中の値（次の点はここから数え上げる）
  let shown: { cycle: number; instr: number; seconds: number | null } | null = null;
  let countRaf = 0;
  let rateKinds = '';

  function countUp(run: Run, animate: boolean): void {
    const to = { cycle: run.report.cycle_count, instr: run.report.instr_count, seconds: run.report.server_py_time?.seconds ?? null };
    const from = animate && shown ? shown : to, t0 = performance.now();
    cancelAnimationFrame(countRaf);
    const step = (now: number): void => {
      const u = Math.min(1, (now - t0) / 320), e = 1 - (1 - u) ** 3;
      const lerp = (p: number, q: number): number => p + (q - p) * e;
      const c = lerp(from.cycle, to.cycle), n = lerp(from.instr, to.instr);
      const s = to.seconds === null ? null : from.seconds === null ? to.seconds : lerp(from.seconds, to.seconds);
      fc.innerHTML = sciHtml(c); fcx.textContent = comma(c);
      fi.innerHTML = sciHtml(n); fix.textContent = comma(n);
      fipc.textContent = (n / c).toFixed(3);
      ft.textContent = s === null ? '—' : s.toFixed(2);
      ftu.hidden = s === null;
      shown = { cycle: c, instr: n, seconds: s };
      if (u < 1) countRaf = requestAnimationFrame(step);
    };
    step(t0);
  }

  // cache と分岐予測: 列は hit 率・hit 数・総数。行は cache と、JSON に出た分岐予測の種類
  function renderRates(run: Run): void {
    const { cache, branch } = run.report;
    const kinds = BRANCH_KINDS.filter(k => branch[k]);
    const key = kinds.join(',');
    const row = (k: string, kind: 'mem' | 'br'): string =>
      `<tr data-k="${k}" style="--k:var(--k-${kind})"><th>${k}</th><td class="r"><span class="cb"><i></i><b></b><span class="u">%</span></span></td><td class="r"></td><td class="r"></td></tr>`;
    if (key !== rateKinds) {
      rates.innerHTML = row('cache', 'mem') + (kinds.length ? `<tr class="grp"><th colspan="4">分岐予測</th></tr>` : '') + kinds.map(k => row(k, 'br')).join('');
      rateKinds = key;
    }
    const set = (k: 'cache' | BranchKind, r: Rate): void => {
      const td = rates.querySelectorAll<HTMLElement>(`tr[data-k="${k}"] td`);
      const pct = r.total ? (r.hits / r.total) * 100 : null;
      must<HTMLElement>(td[0]!, 'i').style.width = `${pct ?? 0}%`;
      must<HTMLElement>(td[0]!, 'b').textContent = pct === null ? '—' : pct.toFixed(2);
      td[1]!.innerHTML = digitHtml(r.hits);
      td[2]!.innerHTML = digitHtml(r.total);
    };
    set('cache', cache);
    for (const k of kinds) set(k, branch[k]!);
  }

  // 実行環境: 前の点から変わったものは「旧 → 新」を色付きで
  function renderEnv(run: Run): void {
    const { env: cur, prev } = run;
    const sim = (sha: string, cls = ''): string =>
      `<a href="${SIMULATOR}${sha}" target="_blank" rel="noopener" title="GitHub で commit を開く"><code class="${cls}">${sha.slice(0, 7)}</code></a>`;
    const simChanged = prev !== undefined && prev.simulator.sha !== cur.simulator.sha;
    const isaChanged = prev !== undefined && prev.isa.version !== cur.isa.version;
    env.innerHTML =
      `<tr><th>simulator</th><td>${simChanged ? `${sim(prev.simulator.sha)} → ` : ''}${sim(cur.simulator.sha, simChanged ? 'chg' : '')}</td></tr>` +
      `<tr><th>ISA</th><td>${isaChanged ? `${escapeHtml(prev.isa.version)} → ` : ''}<span class="${isaChanged ? 'chg' : ''}">${escapeHtml(cur.isa.version)}</span></td></tr>`;
    raw.href = `data/${run.sha}.json`;
  }

  // sim の設定: 値だけを 2 列で（項目の位置は固定なので、点を左右に動かせば変化がわかる）
  function renderConfig(run: Run): void {
    const e = Object.entries(run.report.config), h = Math.ceil(e.length / 2);
    cfg.innerHTML = Array.from({ length: h }, (_, i) =>
      `<tr>${[e[i], e[i + h]].map((x, c) => (x ? `<td class="k${c ? ' gap' : ''}">${escapeHtml(x[0])}</td><td class="r">${x[1]}</td>` : '<td></td><td></td>')).join('')}</tr>`,
    ).join('');
  }

  // 命令の内訳: 種類別の積み上げ棒と、全命令を多い順に列に
  function renderMix(run: Run, animate: boolean): void {
    const total = run.report.instr_count;
    const ops = Object.entries(run.report.instr).sort((p, q) => q[1] - p[1]);
    mixn.innerHTML = `全 <span class="nm">${ops.length}</span> 種、<span class="nm">${comma(total)}</span> 命令`;
    for (const { id } of KINDS) {
      const pct = total ? (ops.reduce((a, [op, v]) => a + (kindOf(op) === id ? v : 0), 0) / total) * 100 : 0;
      must<HTMLElement>(mix, `.sb [data-k="${id}"]`).style.width = `${pct}%`;
      must<HTMLElement>(mix, `.lg [data-k="${id}"] b`).textContent = pct.toFixed(1);
    }
    // 順位が変わった行は滑って入れ替わる（FLIP）。列をまたぐ行も滑る
    const first = new Map([...rows].map(([op, r]) => [op, r.getBoundingClientRect()]));
    const present = new Set(ops.map(([op]) => op));
    for (const [op, r] of rows) if (!present.has(op)) { r.remove(); rows.delete(op); }
    const max = ops[0]?.[1] ?? 1;
    order = ops.map(([op, v], rank) => {
      let r = rows.get(op);
      if (!r) {
        r = document.createElement('div');
        r.className = 'mr';
        r.style.setProperty('--k', `var(--k-${kindOf(op)})`);
        r.innerHTML = `<span class="rk"></span><span class="n">${escapeHtml(op)}</span><span class="pc"><i></i><b></b><span class="u">%</span></span><span class="c"></span>`;
        rows.set(op, r);
      }
      must<HTMLElement>(r, '.rk').textContent = String(rank + 1);
      must<HTMLElement>(r, '.pc i').style.width = `${((v / max) * 100).toFixed(2)}%`;
      must<HTMLElement>(r, '.pc b').textContent = pctText(total ? (v / total) * 100 : 0);
      must<HTMLElement>(r, '.c').textContent = comma(v);
      return r;
    });
    place();
    if (!animate) return;
    for (const [op, r] of rows) {
      const a = first.get(op);
      if (!a?.height) continue;
      const b = r.getBoundingClientRect();
      if (Math.abs(a.top - b.top) < 1 && Math.abs(a.left - b.left) < 1) continue;
      r.style.transition = 'none';
      r.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
      requestAnimationFrame(() => {
        r.style.transition = 'transform .35s cubic-bezier(.2,.7,.2,1)';
        r.style.transform = '';
      });
    }
  }

  return {
    render(run, animate) {
      const anim = animate && !reduced.matches;
      dhead.innerHTML = `<div class="cm${anim ? ' swap' : ''}"><span class="msg">${escapeHtml(run.subject)}</span>
        <a class="sha" href="${HAMAL}${run.sha}" target="_blank" rel="noopener" title="GitHub で commit を開く"><code>${run.sha.slice(0, 7)}</code></a>
        ${run.simUpdated ? '<span class="tag">sim を更新</span>' : ''}</div>`;
      countUp(run, anim);
      renderRates(run);
      renderEnv(run);
      renderConfig(run);
      renderMix(run, anim);
    },
  };
}
