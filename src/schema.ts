// データファイル・集約 JSON・sim の JSON の形。集約処理（scripts/）と SPA（src/）で共有する。
// 集約処理はこのスキーマで検査し、外れたファイルがあればビルドを失敗させる。SPA は型だけを使う。
import { z } from 'zod';
import { BRANCH_KINDS, SIZES } from './consts.ts';

export { BRANCH_KINDS, SIZES };
export const Size = z.enum(SIZES);
export type Size = z.infer<typeof Size>;

export const BranchKind = z.enum(BRANCH_KINDS);
export type BranchKind = z.infer<typeof BranchKind>;

const Sha = z.string().regex(/^[0-9a-f]{40}$/, '40 桁の sha');
const Count = z.number().int().nonnegative();

export const Rate = z.object({ hits: Count, total: Count, percent: z.number() });
export type Rate = z.infer<typeof Rate>;

// sim の -t -j が出す JSON（simulator の README「Stat Report JSON」）。
// -t 付きで測るので cycle_count・cache・branch・instr・config は必ずある。
// server_py_time は 0xaa を送った後だけ、branch の種類は実行されたものだけ出る。
export const SimReport = z.object({
  instr_count: Count,
  cycle_count: Count,
  uart_drained: Count.optional(),
  program_send: Count.optional(),
  server_py_time: z.object({ clk: Count, seconds: z.number(), clk_mhz: z.number() }).optional(),
  cache: Rate,
  branch: z.partialRecord(BranchKind, Rate),
  instr: z.record(z.string(), Count),
  config: z.record(z.string(), z.number()),
});
export type SimReport = z.infer<typeof SimReport>;

export const Env = z.object({
  simulator: z.object({ sha: Sha }),
  isa: z.object({ version: z.string().min(1) }),
});
export type Env = z.infer<typeof Env>;

// bench の data/<hamal の sha>.json。1 点 = hamal の 1 commit
export const DataFile = Env.extend({
  hamal: z.object({ sha: Sha, subject: z.string(), committedAt: z.iso.datetime({ offset: true }) }),
  results: z.strictObject({ '128': SimReport.optional(), '256': SimReport.optional(), '512': SimReport.optional() }),
});
export type DataFile = z.infer<typeof DataFile>;

// 集約 JSON（サイトの bench.json）。points は hamal の main の first-parent 順（古い順）。
// prev[size] はそのサイズで前に計測した点の環境。sim の更新・ISA の変化（旧 → 新）を出すのに使う。
export const BenchPoint = DataFile.extend({ prev: z.partialRecord(Size, Env) });
export type BenchPoint = z.infer<typeof BenchPoint>;

export const Bench = z.object({ points: z.array(BenchPoint) });
export type Bench = z.infer<typeof Bench>;
