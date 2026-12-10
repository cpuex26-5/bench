// 命令の種類。ニーモニックの規則で上から順に決める（新しい命令も自動で振り分けられるように）。
export const KINDS = [
  { id: 'mem', name: 'メモリ' },
  { id: 'int', name: '整数演算' },
  { id: 'fp', name: '浮動小数点' },
  { id: 'br', name: '分岐・ジャンプ' },
] as const;
export type Kind = (typeof KINDS)[number]['id'];

// lui や slli・sltu を先頭の文字で拾わないよう、集合で判定する
const MEMORY = new Set(['lb', 'lh', 'lw', 'lbu', 'lhu', 'sb', 'sh', 'sw', 'flw', 'fsw']);

export function kindOf(op: string): Kind {
  if (MEMORY.has(op)) return 'mem';
  if (op.startsWith('b') || op === 'jal' || op === 'jalr') return 'br';
  if (op.startsWith('f')) return 'fp';
  return 'int';
}
