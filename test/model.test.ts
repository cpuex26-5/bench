import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { aggregate } from '../scripts/site.ts';
import { localRun, nearestByOrd, remapIndex, seriesOf } from '../src/model.ts';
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
// a b c d e: 256 は b と d で skip、d で sim を更新
const bench = aggregate(
  [point('a', '1', ['128', '256']), point('b', '1', ['128']), point('c', '1', ['128', '256']), point('d', '2', ['128']), point('e', '2', ['128', '256'])],
  ['a', 'b', 'c', 'd', 'e'].map(sha),
);

describe('seriesOf', () => {
  test('keeps only the points measured in the size, with their commit order', () => {
    expect(seriesOf(bench, '256').map(r => [r.sha?.[0], r.ord])).toEqual([['a', 0], ['c', 2], ['e', 4]]);
  });
  test('marks a sim update against the previous point of the same size', () => {
    expect(seriesOf(bench, '128').map(r => r.simUpdated)).toEqual([false, false, false, true, false]);
    expect(seriesOf(bench, '256').map(r => r.simUpdated)).toEqual([false, false, true]);
  });
});

describe('localRun', () => {
  test('comes right after the latest commit, without a commit or versions', () => {
    const r = localRun(bench, report, new Date(2026, 11, 12, 18, 5), 'local/128.json');
    expect([r.ord, r.sha, r.env, r.subject]).toEqual([5, null, null, '手元（12/12 18:05 に計測）']);
  });
});

describe('nearestByOrd', () => {
  test('finds the run at or nearest to a commit', () => {
    const s256 = seriesOf(bench, '256');
    expect(nearestByOrd(s256, 2)).toBe(1);
    expect(nearestByOrd(s256, 2.6)).toBe(1);
    expect(nearestByOrd(s256, 3.4)).toBe(2);
  });
});

describe('remapIndex', () => {
  test('maps a fractional index to the same commit position in another series', () => {
    const s128 = seriesOf(bench, '128'), s256 = seriesOf(bench, '256');
    expect(remapIndex(s128, s256, 2)).toBe(1);
    expect(remapIndex(s128, s256, 3)).toBe(1.5);
    expect(remapIndex(s256, s128, 1.5)).toBe(3);
  });
  test('clamps beyond either end', () => {
    const s128 = seriesOf(bench, '128'), s256 = seriesOf(bench, '256');
    expect(remapIndex(s256, s128, -3)).toBe(0);
    expect(remapIndex(s256, s128, 9)).toBe(4);
  });
});
