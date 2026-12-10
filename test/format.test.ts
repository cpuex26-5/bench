import { describe, expect, test } from 'vitest';
import { comma, digitSplit, pctText, sciParts } from '../src/format.ts';

describe('sciParts', () => {
  test('gives a 4-significant-digit mantissa and the exponent', () => {
    expect(sciParts(6107182165)).toEqual({ mantissa: '6.107', exponent: 9 });
  });
  test('carries into the exponent when the mantissa rounds up to 10', () => {
    expect(sciParts(9999700000)).toEqual({ mantissa: '1.000', exponent: 10 });
  });
  test('takes the number of mantissa decimals', () => {
    expect(sciParts(5e9, 0)).toEqual({ mantissa: '5', exponent: 9 });
  });
});

describe('comma', () => {
  test('groups digits by three', () => {
    expect(comma(6107182165)).toBe('6,107,182,165');
  });
});

describe('digitSplit', () => {
  test('keeps at least the top three digits strong', () => {
    expect(digitSplit(6107182165)).toEqual(['6,107', ',182,165']);
    expect(digitSplit(14366865)).toEqual(['14,366', ',865']);
    expect(digitSplit(521383)).toEqual(['521', ',383']);
  });
  test('leaves nothing dim for three digits or fewer', () => {
    expect(digitSplit(999)).toEqual(['999', '']);
    expect(digitSplit(2)).toEqual(['2', '']);
  });
});

describe('pctText', () => {
  test('uses one decimal from 1 %', () => {
    expect(pctText(20.73)).toBe('20.7');
  });
  test('uses two decimals below 1 %', () => {
    expect(pctText(0.4567)).toBe('0.46');
  });
  test('writes <0.01 below 0.01 %', () => {
    expect(pctText(0.00001)).toBe('<0.01');
  });
});
