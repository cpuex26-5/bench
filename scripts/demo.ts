// 画面を作り・確かめるための架空のデータを書き出す（値は架空。12/10 以降の commit も架空）。
//   node scripts/demo.ts [--out public]
// 本物のデータと同じ形（DataFile）で作り、本物と同じ集約処理を通す。
import { parseArgs } from 'node:util';
import { aggregate } from '../src/aggregate.ts';
import { DataFile, SIZES, type SimReport, type Size } from '../src/schema.ts';
import { writeSite } from './site.ts';

const { values: args } = parseArgs({ options: { out: { type: 'string', default: 'public' } } });

let seed = 20261209;
const rand = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
const hex40 = (head = ''): string => {
  let s = head;
  while (s.length < 40) s += Math.floor(rand() * 16).toString(16);
  return s;
};
// JST の時刻を +09:00 付きの ISO 8601 で
const jst = (ms: number): string => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19) + '+09:00';

// hamal の main の実際の commit（11/29 以降。それ以前は minrt が通らず skip される）
const REAL = `ca16e22|2026-11-29 01:11|fix: send 0xaa in minrt.ml
ca76b39|2026-11-29 15:08|refactor
234c6f4|2026-12-02 23:19|refactor: Spill/Reload in Inst
bdba40b|2026-12-03 00:00|feat: add lint
02b6697|2026-12-03 00:15|refactor: Backend.Riscv -> Backend
92c2e94|2026-12-03 01:13|feat: dataflow analysis
5874c5d|2026-12-03 16:09|feat: parallel move
b60dffd|2026-12-03 16:23|feat: add ABI
e087a61|2026-12-03 18:45|feat: spill-everywhere
3e6c4c7|2026-12-03 23:17|chore: OpX/F -> G/Fpr
550fc52|2026-12-03 23:25|refactor: ABI
53b0c55|2026-12-03 23:28|fix
ce21d30|2026-12-05 16:51|feat: spill-everywhere coloring
71ecca3|2026-12-05 16:58|fix: spill after deal with inst
1caa511|2026-12-05 17:09|feat: lint for caller
dc52868|2026-12-05 17:14|refactor: remove noBlockPamras
1aeea8e|2026-12-05 17:23|refactor: remove RegAlloc
af7b5f8|2026-12-06 15:38|feat(lint): consistentAssignment
69a4a77|2026-12-06 16:36|fix: LiveOut in use/def
6981b03|2026-12-07 01:05|feat: local regalloc
cd30ce2|2026-12-07 01:17|fix
0f6ab83|2026-12-07 22:11|fix: keep liveout identifiers when to spill
d6c0e25|2026-12-08 00:57|perf: emit to save ra in the leaves
337dc21|2026-12-08 01:01|perf: omit \`addi sp, sp, 0\`
22ce429|2026-12-08 01:41|perf: load only used field for lettuple
be3c123|2026-12-08 11:12|perf: inlining
aa84575|2026-12-08 23:49|feat: use X0
78fd2a4|2026-12-09 01:40|chore: original asm
cde9583|2026-12-09 16:48|feat: release minrt.{s, bin, hex, lst}
9935d20|2026-12-09 17:00|ci: test
8cb0ee9|2026-12-09 17:01|chore: cabal.project.freeze
0bd4d44|2026-12-09 17:09|fix
bcd77dd|2026-12-09 17:27|chore: change release way`;
// minrt128 の [instr (10⁹), cycle (10⁹)]。無指定の commit は直前の値を引き継ぐ。null は全サイズで失敗
const MILE: Record<string, readonly [number, number] | null> = {
  ca16e22: [9.62, 14.71], '234c6f4': [9.58, 14.66], '5874c5d': [9.31, 14.22], b60dffd: [9.29, 14.2],
  e087a61: [8.4, 12.8], ce21d30: [5.9, 8.75], '71ecca3': [5.88, 8.72], '6981b03': null,
  cd30ce2: [5.2, 7.68], '0f6ab83': [5.21, 7.7], d6c0e25: [4.95, 7.3], '337dc21': [4.9, 7.24],
  '22ce429': [4.62, 6.8], be3c123: [4.25, 6.25], aa84575: [4.158, 6.107],
};
const PERF = ['perf: inline small functions', 'perf: constant folding for floats', 'perf: peephole lui/addi',
  'perf: register coalescing', 'perf: unroll inner loop of trace', 'perf: tail recursion to loop',
  'perf: avoid reload after call', 'perf: CSE', 'perf: loop-invariant code motion', 'perf: strength reduction',
  'perf: remove redundant mv', 'perf: fold fneg into fsgnjn', 'perf: eliminate dead stores', 'perf: better spill choice',
  'perf: immediate operands for compare', 'perf: specialize closures', 'perf: unbox float tuples',
  'perf: global value numbering', 'perf: copy propagation', 'perf: shrink-wrap prologue'];
const SCHED = ['perf: schedule fmul latency', 'perf: branch layout', 'perf: hoist loads', 'perf: schedule fdiv early',
  'perf: reorder float loads', 'perf: avoid load-use stall'];
const REGRESS = ['feat: new register allocator (wip)', 'refactor: Emit.hs', 'feat: generic tuple layout'];
const OTHER = ['fix', 'fix: wrong offset in closure', 'refactor: Liveness.hs', 'refactor: split Backend', 'chore: format',
  'test: add regression test', 'ci: cache cabal', 'fix: lint warnings', 'refactor: rename Inst', 'docs: README',
  'fix: x < y && y > z in fold'];
const SCALE: Record<Size, readonly [number, number]> = { '128': [1, 1], '256': [3.985, 3.99], '512': [15.86, 15.93] };

const CONFIG0 = { lat_IF: 1, lat_ID: 1, lat_alu: 1, lat_mem: 1, lat_WB: 1, lat_fadd: 4, lat_fmul: 2, lat_fdiv: 14,
  lat_fsqrt: 9, lat_fcmp: 1, lat_fcvt: 2, lat_fmv: 1, lat_fsgnj: 1, lat_mmio: 1, uart_byte_cycles: 6940,
  uart_fifo: 256, server_delay: 0, clk_mhz: 80, miss_penalty: 20, forward: 1, load_forward: 1, cache_ways: 1,
  cache_offset_bits: 4, cache_index_bits: 12, bp_enable: 1, use_gshare: 0, ghr_width: 8, ras_enable: 1, ras_depth: 32 };
const SIM_BUMPS: readonly Partial<typeof CONFIG0>[] = [{ miss_penalty: 24 }, { use_gshare: 1 }, { lat_fdiv: 16 }, { cache_index_bits: 13 }, { ras_depth: 16 }];
// 実際の minrt の命令ごとの回数（比の元）
const MIX: Record<string, number> = { addi: 8021269, lw: 5706105, slli: 3691836, flw: 3657838, sw: 3494752, add: 2938407,
  bne: 1862580, fsw: 1721952, jal: 1128093, 'fmul.s': 1092127, xor: 960344, sltiu: 689183, jalr: 655868, 'fadd.s': 534998,
  'fsub.s': 465829, 'fmv.w.x': 453429, 'flt.s': 450377, sltu: 245324, 'fsgnjx.s': 228343, lui: 162798, 'feq.s': 113682,
  xori: 88655, blt: 69245, 'fsgnj.s': 60080, 'fsgnjn.s': 43898, sub: 43021, slt: 35893, 'fdiv.s': 34702, 'fsqrt.s': 18335,
  bge: 12273, 'fmv.x.w': 11464, 'fcvt.s.w': 3652, 'fcvt.w.s': 2827, 'fle.s': 2635, srai: 2, ebreak: 1 };
const MEMORY = new Set(['lw', 'sw', 'flw', 'fsw']);
const FLOAT = new Set(Object.keys(MIX).filter(k => k.startsWith('f') && !MEMORY.has(k)));

interface Commit {
  sha: string; subject: string; ms: number; instr: number; cpi: number;
  sim: string; isa: string; config: typeof CONFIG0; sizes: readonly Size[]; k: number;
}

const commits: Commit[] = [];
{
  let cur: readonly [number, number] | null = null;
  let sim = hex40('7737189'), config = CONFIG0;
  for (const line of REAL.split('\n')) {
    const [short = '', when = '', subject = ''] = line.split('|');
    const m = MILE[short];
    if (m) cur = m;
    if (m === null || !cur) continue;
    commits.push({ sha: hex40(short), subject, ms: Date.parse(when.replace(' ', 'T') + ':00+09:00'), instr: cur[0], cpi: cur[1] / cur[0],
      sim, isa: 'v0.1.0', config, sizes: SIZES, k: -1 });
  }
  let instr = 4.158, cpi = 6.107 / 4.158, ms = Date.parse('2026-12-10T09:00:00+09:00'), isa = 'v0.1.0', bumps = 0;
  for (let k = 0; k < 220; k++) {
    ms += (1.5 + rand() * 9) * 3600e3;
    const base = 0.047 * Math.exp(-k / 85) + 0.0028, r = rand();
    let subject: string, plain = false;
    if (k % 47 === 23) {
      cpi *= 1 + (rand() - 0.45) * 0.08; subject = 'chore: bump simulator'; sim = hex40();
      config = { ...config, ...SIM_BUMPS[bumps++ % SIM_BUMPS.length] };
    } else if (k === 101) { subject = 'ci: ISA_VERSION v0.2.0'; isa = 'v0.2.0'; }
    else if (r < 0.4) {
      const g = (0.4 + rand() * 1.6) * base;
      if (rand() < 0.72) { instr *= 1 - g; subject = pick(PERF); } else { cpi = Math.max(1.14, cpi * (1 - g * 0.45)); subject = pick(SCHED); }
    } else if (r < 0.46) { instr *= 1 + 0.5 * base; subject = pick(REGRESS); }
    else { subject = pick(OTHER); plain = true; }
    // 計測の失敗: 全サイズ（ビルド失敗など）か、512 だけ（時間切れ）
    const fail = plain ? rand() : 1;
    if (fail < 0.04) continue;
    commits.push({ sha: hex40(), subject, ms, instr, cpi, sim, isa, config, sizes: fail < 0.1 ? ['128', '256'] : SIZES, k });
  }
}

function report(c: Commit, size: Size, first: boolean): SimReport {
  const [si, sc] = SCALE[size];
  const n = c.instr * 1e9 * si, cycle = c.instr * c.cpi * 1e9 * sc;
  const prog = Math.max(-0.2, Math.min(1, (c.instr - 0.93) / (4.158 - 0.93)));
  const weights = Object.entries(MIX)
    .filter(([op]) => !(op === 'srai' && c.k > 60))
    .map(([op, v]): [string, number] => [op, v * (MEMORY.has(op) ? 0.75 + 0.9 * prog : 1) * (op === 'addi' ? 0.9 + 0.3 * prog : 1) * (FLOAT.has(op) ? 1.15 - 0.15 * prog : 1)]);
  if (c.k > 120) weights.push(['bltu', 41000]);
  const sum = weights.reduce((a, [, v]) => a + v, 0);
  const instr: Record<string, number> = Object.fromEntries(
    weights.map(([op, v]): [string, number] => [op, Math.max(1, Math.round((v / sum) * n))]).sort((x, y) => y[1] - x[1]),
  );
  const count = (pred: (op: string) => boolean) => Object.entries(instr).reduce((a, [op, v]) => a + (pred(op) ? v : 0), 0);
  const rate = (total: number, percent: number) => {
    const hits = Math.round((total * percent) / 100);
    return { hits, total, percent: total ? +((hits / total) * 100).toFixed(2) : 0 };
  };
  const s = SIZES.indexOf(size), jalr = instr.jalr ?? 0, indirect = c.k > 150 ? Math.round(jalr * 0.1) : 0;
  const branch = {
    branch: rate(count(op => op.startsWith('b')), Math.min(97, 71.65 + (c.config.use_gshare ? 12.4 : 0) + 1.5 * (1 - prog) - s * 0.3)),
    jal: rate(instr.jal ?? 0, 78.24 + 2 * (1 - prog)),
    return: rate(jalr - indirect, 79.5 - (c.config.ras_depth < 32 ? 3.1 : 0)),
    ...(indirect ? { jalr: rate(indirect, 41.3 + 3 * prog) } : {}),
  };
  const seconds = cycle / (c.config.clk_mhz * 1e6) + 4.27 * (Number(size) / 128) ** 2;
  const instrCount = Object.values(instr).reduce((a, v) => a + v, 0);
  return {
    instr_count: instrCount,
    cycle_count: Math.round(cycle),
    uart_drained: Math.round(cycle * 1.01),
    ...(first ? {} : {
      program_send: Math.round(cycle * 1.01) + 13_000_000,
      server_py_time: { clk: Math.round(seconds * c.config.clk_mhz * 1e6), seconds: +seconds.toFixed(4), clk_mhz: c.config.clk_mhz },
    }),
    cache: rate(count(op => MEMORY.has(op)), Math.min(99.7, 98.2 + 0.35 * (1 - prog) + (c.config.cache_index_bits > 12 ? 0.4 : 0) - [0, 0.21, 0.63][s]!)),
    branch,
    instr,
    config: c.config,
  };
}

const raw = new Map<string, string>();
const files = commits.map((c, i) => {
  const file = DataFile.parse({
    hamal: { sha: c.sha, subject: c.subject, committedAt: jst(c.ms) },
    simulator: { sha: c.sim },
    isa: { version: c.isa },
    // 最初の点は server.py time が無い場合の表示を確かめるため、0xaa を送っていない扱いにする
    results: Object.fromEntries(c.sizes.map(s => [s, report(c, s, i === 0)])),
  });
  raw.set(c.sha, JSON.stringify(file, null, 2) + '\n');
  return file;
});
const bench = aggregate(files, commits.map(c => c.sha));
writeSite(args.out, bench, raw);
console.log(`架空のデータ ${bench.points.length} 点を ${args.out} に書き出した`);
