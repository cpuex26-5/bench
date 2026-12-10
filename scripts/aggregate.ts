// bench の data/*.json を hamal の commit 順に並べて集約し、サイトのデータを書き出す。
//   node scripts/aggregate.ts --hamal <hamal の clone> [--ref main] [--data data] [--out public]
// 形が外れたファイルがあれば、ファイル名と理由を出して exit 1（ビルドを失敗させる）。
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { aggregate } from '../src/aggregate.ts';
import { DataFile } from '../src/schema.ts';
import { writeSite } from './site.ts';

const { values: args } = parseArgs({
  options: {
    hamal: { type: 'string' },
    ref: { type: 'string', default: 'main' },
    data: { type: 'string', default: 'data' },
    out: { type: 'string', default: 'public' },
  },
});
if (!args.hamal) {
  console.error('usage: node scripts/aggregate.ts --hamal <hamal の clone> [--ref main] [--data data] [--out public]');
  process.exit(1);
}

const history = execFileSync('git', ['-C', args.hamal, 'rev-list', '--first-parent', '--reverse', args.ref], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

const files: DataFile[] = [];
const raw = new Map<string, string>();
const errors: string[] = [];
// data/ がまだ無い（1 点も記録していない）ときは 0 点として扱う
const names = existsSync(args.data) ? readdirSync(args.data).filter(n => n.endsWith('.json')).sort() : [];
for (const name of names) {
  const path = join(args.data, name);
  const text = readFileSync(path, 'utf8');
  let file: DataFile;
  try {
    file = DataFile.parse(JSON.parse(text));
  } catch (e) {
    errors.push(`${path}: ${e instanceof z.ZodError ? z.prettifyError(e) : String(e)}`);
    continue;
  }
  if (basename(name, '.json') !== file.hamal.sha) {
    errors.push(`${path}: ファイル名と hamal.sha (${file.hamal.sha}) が違う`);
    continue;
  }
  files.push(file);
  raw.set(file.hamal.sha, text);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const bench = aggregate(files, history);
writeSite(args.out, bench, raw);
const dropped = files.length - bench.points.length;
console.log(`${bench.points.length} 点を ${args.out} に書き出した${dropped ? `（${args.ref} に無い ${dropped} 点は捨てた）` : ''}`);
