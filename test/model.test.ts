import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { aggregate } from '../src/aggregate.ts';
import { nearestByOrd, remapIndex, seriesOf } from '../src/model.ts';
import { DataFile, type Size } from '../src/schema.ts';

const report = JSON.parse(readFileSync(new URL('./fixtures/sim-report.json', import.meta.url), 'utf8'));
const sha = (c: string) => c.repeat(40);
const point = (h: string, sim: string, sizes: Size[]) =>
  DataFile.parse({
    hamal: { sha: sha(h), subject: `commit ${h}`, committedAt: '2026-12-08T11:12:00+09:00' },
    simulator: { sha: sha(sim) },
    isa: { version: 'v0.1.0' },
    results: Object.fromEntries(sizes.map(s => [s, report])),
  });
// a b c d e: 512 は b と d で skip、d で sim を更新
const bench = aggregate(
  [point('a', '1', ['128', '512']), point('b', '1', ['128']), point('c', '1', ['128', '512']), point('d', '2', ['128']), point('e', '2', ['128', '512'])],
  ['a', 'b', 'c', 'd', 'e'].map(sha),
);

describe('seriesOf', () => {
  test('keeps only the points measured in the size, with their commit order', () => {
    expect(seriesOf(bench, '512').map(r => [r.sha[0], r.ord])).toEqual([['a', 0], ['c', 2], ['e', 4]]);
  });
  test('marks a sim update against the previous point of the same size', () => {
    expect(seriesOf(bench, '128').map(r => r.simUpdated)).toEqual([false, false, false, true, false]);
    expect(seriesOf(bench, '512').map(r => r.simUpdated)).toEqual([false, false, true]);
  });
});

describe('nearestByOrd', () => {
  test('finds the run at or nearest to a commit', () => {
    const s512 = seriesOf(bench, '512');
    expect(nearestByOrd(s512, 2)).toBe(1);
    expect(nearestByOrd(s512, 2.6)).toBe(1);
    expect(nearestByOrd(s512, 3.4)).toBe(2);
  });
});

describe('remapIndex', () => {
  test('maps a fractional index to the same commit position in another series', () => {
    const s128 = seriesOf(bench, '128'), s512 = seriesOf(bench, '512');
    expect(remapIndex(s128, s512, 2)).toBe(1);
    expect(remapIndex(s128, s512, 3)).toBe(1.5);
    expect(remapIndex(s512, s128, 1.5)).toBe(3);
  });
  test('clamps beyond either end', () => {
    const s128 = seriesOf(bench, '128'), s512 = seriesOf(bench, '512');
    expect(remapIndex(s512, s128, -3)).toBe(0);
    expect(remapIndex(s512, s128, 9)).toBe(4);
  });
});
