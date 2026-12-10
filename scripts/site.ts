import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Bench } from '../src/schema.ts';

// サイトに含めるデータを書き出す: 集約した bench.json と、各点の元ファイル data/<sha>.json
// （詳細欄の「この点の JSON」のリンク先）。前回の data/ は消してから書く。
export function writeSite(out: string, bench: Bench, raw: ReadonlyMap<string, string>): void {
  rmSync(join(out, 'data'), { recursive: true, force: true });
  mkdirSync(join(out, 'data'), { recursive: true });
  for (const p of bench.points) {
    const text = raw.get(p.hamal.sha);
    if (text === undefined) throw new Error(`元ファイルが無い: ${p.hamal.sha}`);
    writeFileSync(join(out, 'data', `${p.hamal.sha}.json`), text);
  }
  writeFileSync(join(out, 'bench.json'), JSON.stringify(bench));
}
