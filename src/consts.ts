// 画面と集約処理で共有する定数（zod を画面に持ち込まないよう、schema.ts から分けておく）
export const SIZES = ['128', '256', '512'] as const;
export const BRANCH_KINDS = ['branch', 'jal', 'return', 'jalr'] as const;
