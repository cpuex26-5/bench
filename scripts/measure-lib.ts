// 計測スクリプト（scripts/measure.ts）の、入出力を伴わない部分
import type { DataFile, Size } from '../src/schema.ts';

// hamal の test/minrt/minrt128.ml と同じ形のサイズ指定行。hamal に無いサイズ（256）も、
// hamal の履歴に無いファイル（minrt512.ml）もあるので、全サイズ bench で作る
export const sizeLine = (size: Size): string => `let _ = rt ${size} ${size} 3 in ()\n`;

// その commit の .github/workflows/minrt.yml の env.ISA_VERSION。無ければ v0.1.0
export function isaVersionOf(workflow: string | null): string {
  const m = workflow?.match(/^\s*ISA_VERSION:\s*["']?([^"'\s#]+)/m);
  return m?.[1] ?? 'v0.1.0';
}

// git ls-tree <rev> simulator の出力から submodule の commit を取る。submodule でなければ null
export function gitlinkOf(lsTree: string): string | null {
  return lsTree.match(/^160000 commit ([0-9a-f]{40})\t/m)?.[1] ?? null;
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
