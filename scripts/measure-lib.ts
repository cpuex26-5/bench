// 計測スクリプト（scripts/measure.ts）の、入出力を伴わない部分
import type { DataFile, Size } from '../src/schema.ts';

// hamal の test/minrt/minrt128.ml と同じ形のサイズ指定行。hamal に無いサイズ（256）もあるので、全サイズ bench で作る
export const sizeLine = (size: Size): string => `let _ = rt ${size} ${size} 3 in ()\n`;

// その commit の .github/workflows/minrt.yml の env.ISA_VERSION。無ければ v0.1.0
export function isaVersionOf(workflow: string | null): string {
  const m = workflow?.match(/^\s*ISA_VERSION:\s*["']?([^"'\s#]+)/m);
  return m?.[1] ?? 'v0.1.0';
}

// git ls-tree <rev> <path> の出力から submodule の commit を取る。submodule でなければ null
export function gitlinkOf(lsTree: string): string | null {
  return lsTree.match(/^160000 commit ([0-9a-f]{40})\t/m)?.[1] ?? null;
}

// git ls-remote --tags の出力から、その commit を指す tag を取る（注釈付きの tag は ^{} の行が commit を指す）。無ければ null
export function tagOf(lsRemote: string, sha: string): string | null {
  for (const line of lsRemote.split('\n')) {
    const [target, ref] = line.split('\t');
    if (target === sha && ref?.startsWith('refs/tags/')) return ref.slice('refs/tags/'.length).replace(/\^\{\}$/, '');
  }
  return null;
}

// git log -1 --format=%H%n%cI%n%s の出力
export function commitOf(log: string): DataFile['hamal'] {
  const [sha = '', committedAt = '', subject = ''] = log.split('\n');
  return { sha, committedAt, subject };
}

// 各日の最後の commit（古い順に並んだ first-parent の commit から）。日付は commit の時刻帯で数える
export function lastOfEachDay(commits: readonly { sha: string; committedAt: string }[]): string[] {
  const last = new Map<string, string>();
  for (const c of commits) last.set(c.committedAt.slice(0, 10), c.sha);
  return [...last.values()];
}

// hamal の 78fd2a4（chore: original asm）より前の GNU 形式のアセンブリを、isa asm が読む形に書き換える。
// 78fd2a4 の変更と同じことをする: .section / .global を消し、ラベルの `.` を `_` にし、`jalr rs` を `jalr ra, 0(rs)` にする。
// 今の形のアセンブリはそのまま返す
export function toIsaSyntax(asm: string): string {
  const lines = asm.split('\n');
  const labelDef = /^([A-Za-z_][\w.]*):/;
  const renamed = new Map<string, string>();
  for (const line of lines) {
    const label = labelDef.exec(line)?.[1];
    if (label?.includes('.')) renamed.set(label, label.replaceAll('.', '_'));
  }
  return lines
    .filter(line => !/^\s*\.(section|global)\b/.test(line))
    .map(line => {
      const label = labelDef.exec(line)?.[1];
      if (label !== undefined) return (renamed.get(label) ?? label) + line.slice(label.length);
      const inst = /^(\s+)(\S+)(\s+)(.+)$/.exec(line);
      if (!inst) return line;
      const [, indent = '', op = '', sep = '', operands = ''] = inst;
      if (op === 'jalr' && /^\w+$/.test(operands)) return `${indent}jalr${sep}ra, 0(${operands})`;
      return indent + op + sep + operands.split(/(,\s*)/).map(t => renamed.get(t) ?? t).join('');
    })
    .join('\n');
}

// sim の exit 2 が、プログラムが実機の IMEM（64 KiB）を超えるという警告だけによるものか（sim の stderr から判断する）。
// exit 2 になるのは fault（必ず backtrace: を出す）と、実機では動かないという警告（IMEM 超えと、uart: で始まる RX FIFO あふれ・0xaa 未送信）
export function onlyImemWarning(stderr: string): boolean {
  return /^warning: program is \d+ bytes, board IMEM is \d+ bytes/m.test(stderr)
    && !/^backtrace:/m.test(stderr)
    && !/^uart: /m.test(stderr);
}
