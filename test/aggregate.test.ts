import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { aggregate } from '../src/aggregate.ts';
import { DataFile, type Size } from '../src/schema.ts';

const report = JSON.parse(readFileSync(new URL('./fixtures/sim-report.json', import.meta.url), 'utf8'));
const sha = (c: string) => c.repeat(40);
const point = (h: string, sim: string, sizes: Size[], isa = 'v0.1.0') =>
  DataFile.parse({
    hamal: { sha: sha(h), subject: `commit ${h}`, committedAt: '2026-12-08T11:12:00+09:00' },
    simulator: { sha: sha(sim) },
    isa: { version: isa },
    results: Object.fromEntries(sizes.map(s => [s, report])),
  });

describe('aggregate', () => {
  test('orders points by the first-parent history, oldest first', () => {
    const bench = aggregate([point('c', '0', ['128']), point('a', '0', ['128']), point('b', '0', ['128'])], [sha('a'), sha('b'), sha('c')]);
    expect(bench.points.map(p => p.hamal.sha[0])).toEqual(['a', 'b', 'c']);
  });

  test('drops points whose commit is not on main', () => {
    const bench = aggregate([point('a', '0', ['128']), point('d', '0', ['128'])], [sha('a'), sha('b')]);
    expect(bench.points.map(p => p.hamal.sha[0])).toEqual(['a']);
  });

  test('takes prev from the previous point measured in the same size', () => {
    const bench = aggregate(
      [point('a', '1', ['128', '512']), point('b', '2', ['128']), point('c', '3', ['128', '512'], 'v0.2.0')],
      [sha('a'), sha('b'), sha('c')],
    );
    const [a, b, c] = bench.points;
    expect(a?.prev).toEqual({});
    expect(b?.prev['128']?.simulator.sha).toBe(sha('1'));
    expect(b?.prev['512']).toBeUndefined();
    expect(c?.prev['128']).toEqual({ simulator: { sha: sha('2') }, isa: { version: 'v0.1.0' } });
    expect(c?.prev['512']?.simulator.sha).toBe(sha('1'));
  });
});
