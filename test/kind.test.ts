import { expect, test } from 'vitest';
import { kindOf } from '../src/kind.ts';

test('memory ops are judged by the set, not the first letter', () => {
  for (const op of ['lb', 'lh', 'lw', 'lbu', 'lhu', 'sb', 'sh', 'sw', 'flw', 'fsw']) expect(kindOf(op)).toBe('mem');
  for (const op of ['lui', 'slli', 'sltu', 'sub', 'srai']) expect(kindOf(op)).toBe('int');
});

test('branches start with b, plus jal and jalr', () => {
  for (const op of ['bne', 'bltu', 'bge', 'jal', 'jalr']) expect(kindOf(op)).toBe('br');
});

test('the remaining f-ops are floating point', () => {
  for (const op of ['fadd.s', 'fmv.w.x', 'fcvt.s.w', 'feq.s']) expect(kindOf(op)).toBe('fp');
});

test('anything else is integer', () => {
  for (const op of ['addi', 'ebreak', 'ecall', 'xor']) expect(kindOf(op)).toBe('int');
});
