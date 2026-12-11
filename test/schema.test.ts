import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { DataFile } from '../src/schema.ts';

const report = JSON.parse(readFileSync(new URL('./fixtures/sim-report.json', import.meta.url), 'utf8'));
const sha = (c: string) => c.repeat(40);
const file = (results: unknown) => ({
  hamal: { sha: sha('a'), subject: 'perf: inlining', committedAt: '2026-12-08T11:12:00+09:00' },
  simulator: { sha: sha('b') },
  isa: { version: 'v0.1.0' },
  results,
});

describe('DataFile', () => {
  test('accepts a data file holding the JSON the sim wrote with -t -j', () => {
    const parsed = DataFile.parse(file({ '128': report }));
    expect(parsed.results['128']?.cycle_count).toBe(62541592);
    expect(parsed.results['128']?.branch.return?.hits).toBe(521383);
  });

  test('accepts a report without server_py_time and with only some branch kinds', () => {
    const { server_py_time: _, ...rest } = report;
    const parsed = DataFile.parse(file({ '256': { ...rest, branch: { jal: report.branch.jal } } }));
    expect(parsed.results['256']?.server_py_time).toBeUndefined();
    expect(parsed.results['256']?.branch.branch).toBeUndefined();
  });

  test('rejects a report measured without -t (no cycle_count)', () => {
    expect(() => DataFile.parse(file({ '128': { instr_count: 1, config: {} } }))).toThrow();
  });

  test('rejects a size it does not measure', () => {
    expect(() => DataFile.parse(file({ '512': report }))).toThrow();
    expect(() => DataFile.parse(file({ '1024': report }))).toThrow();
  });

  test('rejects a short sha', () => {
    expect(() => DataFile.parse({ ...file({ '128': report }), hamal: { ...file({}).hamal, sha: 'abc1234' } })).toThrow();
  });
});
