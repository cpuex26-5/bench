import { describe, expect, test } from 'vitest';
import { commitOf, gitlinkOf, isaVersionOf, lastOfEachDay, onlyImemWarning, sizeLine, tagOf, toIsaSyntax } from '../scripts/measure-lib.ts';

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

describe('tagOf', () => {
  const sha = (c: string) => c.repeat(40);
  const lsRemote = `${sha('a')}\trefs/tags/v0.1.0\n${sha('b')}\trefs/tags/v0.2.0\n${sha('c')}\trefs/tags/v0.2.0^{}\n`;
  test('finds the tag pointing at the commit', () => {
    expect(tagOf(lsRemote, sha('a'))).toBe('v0.1.0');
  });
  test('takes the peeled line of an annotated tag', () => {
    expect(tagOf(lsRemote, sha('c'))).toBe('v0.2.0');
  });
  test('gives null for an untagged commit', () => {
    expect(tagOf(lsRemote, sha('d'))).toBeNull();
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

describe('toIsaSyntax', () => {
  // 78fd2a4 より前の hamal の出力（GNU 形式）
  const gnu = [
    '.section\t.text',
    '.global\thamal_start',
    '\tli\tsp, 134217728',
    'hamal_start:',
    '\tbeq\ta0, zero, else.12',
    '\tfmv.w.x\tfa0, a1',
    '\tcall\tloop.3',
    'else.12:',
    '\tjalr\ta5',
    'loop.3:',
    '\tbge\ta0, a1, hamal_fill.end',
    'hamal_fill.end:',
    '\tret',
  ].join('\n');

  test('drops the .section / .global directives', () => {
    expect(toIsaSyntax(gnu)).not.toMatch(/^\s*\.(section|global)/m);
  });
  test('renames labels with a dot, at the definition and at each use', () => {
    const out = toIsaSyntax(gnu);
    expect(out).toContain('\tbeq\ta0, zero, else_12\n');
    expect(out).toContain('\tcall\tloop_3\n');
    expect(out).toContain('\tbge\ta0, a1, hamal_fill_end\n');
    expect(out).toMatch(/^else_12:$/m);
    expect(out).toMatch(/^hamal_fill_end:$/m);
  });
  test('keeps the dots in mnemonics', () => {
    expect(toIsaSyntax(gnu)).toContain('\tfmv.w.x\tfa0, a1\n');
  });
  test('writes jalr with one register as jalr ra, 0(rs)', () => {
    expect(toIsaSyntax(gnu)).toContain('\tjalr\tra, 0(a5)\n');
  });
  test('leaves the current syntax as it is', () => {
    const current = '\tli\tsp, 134217728\nhamal_start:\n\tbeq\ta0, zero, else_12\n\tjalr\tra, 0(a5)\nelse_12:\n\tret\n';
    expect(toIsaSyntax(current)).toBe(current);
  });
});

describe('onlyImemWarning', () => {
  const imem = 'warning: program is 74688 bytes, board IMEM is 65536 bytes; it would not fit on the board\n';
  const report = 'instr count  4158215384\ncycle count  6107182165\n';
  test('accepts the board IMEM warning with the stat report', () => {
    expect(onlyImemWarning(imem + report)).toBe(true);
  });
  test('rejects a fault, which always prints a backtrace', () => {
    expect(onlyImemWarning(`${imem}bad instr (pc=0x00000010), halting\nbacktrace:\n  #0  0x00000010 in 0x00000000\n${report}`)).toBe(false);
  });
  test('rejects the UART board-fail warnings', () => {
    expect(onlyImemWarning(`${imem}uart: RX FIFO overrun at input byte 3 (cycle 99): board would lose input\n${report}`)).toBe(false);
    expect(onlyImemWarning(`${imem}${report}uart: program never sent 0xaa; server.py would still be waiting (-o output empty)\n`)).toBe(false);
  });
  test('rejects an exit 2 without the IMEM warning', () => {
    expect(onlyImemWarning(report)).toBe(false);
  });
});
