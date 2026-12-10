import { describe, expect, test } from 'vitest';
import { commitOf, gitlinkOf, isaVersionOf, lastOfEachDay, sizeLine } from '../scripts/measure-lib.ts';

test('sizeLine renders the minrt size line hamal uses', () => {
  expect(sizeLine('256')).toBe('let _ = rt 256 256 3 in ()\n');
});

describe('isaVersionOf', () => {
  test('reads env.ISA_VERSION from minrt.yml', () => {
    expect(isaVersionOf('env:\n  ISA_VERSION: v0.2.0\n\njobs:\n')).toBe('v0.2.0');
  });
  test('accepts a quoted value with a comment', () => {
    expect(isaVersionOf(`env:\n  ISA_VERSION: "v0.3.1" # bump\n`)).toBe('v0.3.1');
  });
  test('falls back to v0.1.0 without the key or the file', () => {
    expect(isaVersionOf('jobs:\n  build: {}\n')).toBe('v0.1.0');
    expect(isaVersionOf(null)).toBe('v0.1.0');
  });
});

describe('gitlinkOf', () => {
  test('takes the submodule commit from git ls-tree', () => {
    expect(gitlinkOf(`160000 commit ${'a'.repeat(40)}\tsimulator\n`)).toBe('a'.repeat(40));
  });
  test('gives null when the path is not a submodule', () => {
    expect(gitlinkOf('')).toBeNull();
    expect(gitlinkOf(`040000 tree ${'b'.repeat(40)}\tsimulator\n`)).toBeNull();
  });
});

test('commitOf parses git log -1 --format=%H%n%cI%n%s', () => {
  const sha = 'c'.repeat(40);
  expect(commitOf(`${sha}\n2026-12-08T11:12:00+09:00\nperf: inlining\n`)).toEqual({
    sha, committedAt: '2026-12-08T11:12:00+09:00', subject: 'perf: inlining',
  });
});

test('lastOfEachDay keeps the last commit of each day in the commit time zone', () => {
  const c = (sha: string, committedAt: string) => ({ sha, committedAt });
  expect(lastOfEachDay([
    c('a', '2026-11-29T00:01:00+09:00'), c('b', '2026-11-29T15:08:00+09:00'),
    c('c', '2026-12-02T23:19:00+09:00'),
    c('d', '2026-12-03T00:00:00+09:00'), c('e', '2026-12-03T23:28:00+09:00'),
  ])).toEqual(['b', 'c', 'e']);
});
