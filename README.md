# minrt bench

コンパイラ [cpuex26-5/hamal](https://github.com/cpuex26-5/hamal) の commit ごとに minrt を [simulator](https://github.com/cpuex26-5/simulator) で実行し、cycle 数と命令数の推移、その時点の命令の内訳、cache と分岐予測の成績を 1 ページで見せる。

https://cpuex26-5.github.io/bench/

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="minrt bench の画面。左上に cycle と instr count の推移のグラフ、右に選んだ commit の IPC・cache と分岐予測・実行環境・sim の設定、左下に命令の内訳" src="docs/screenshot-light.png">
</picture>

## データ

- 1 点 = hamal の 1 commit = `data/<sha>.json`。
  - 中身は commit、simulator の sha、isa のバージョンと、サイズごとの sim の Stat Report JSON（`sim -t -j`）そのまま。
  - 形は `src/schema.ts`。
- hamal の main に push されると、hamal の workflow が次のように動く:
  - submodule（`external/simulator`、`external/isa`）の sim と isa で minrt128 / 256 を測り、ここの `data/` に push する。
  - push が続いたときはまとめて測るので、間の commit は抜けることがある。
- この repo の main に push されると、`.github/workflows/pages.yml` が `data/` を hamal の commit 順に集約し、GitHub Pages に公開する。
- sim の結果は決定的で、実行するマシンに依らない。1 点は 1 回測れば足りる。

## 開発

```sh
pnpm install
pnpm aggregate --hamal ../hamal   # data/ を hamal の commit 順に集約して public/ に書く（hamal の clone が要る）
pnpm demo                         # 代わりに、点の多い架空のデータを public/ に書く
pnpm dev
```

`pnpm test` でテスト、`pnpm build` で型検査とビルド。

```
index.html, src/   画面（TypeScript + Vite。UI フレームワークもグラフのライブラリも使わず、SVG を自前で描く）
  schema.ts        データの形。集約処理と共有する
scripts/
  aggregate.ts     data/*.json を集約して public/ に書く
  demo.ts          架空のデータを public/ に書く
  site.ts          集約と書き出し（aggregate.ts と demo.ts で共有）
data/              計測結果
test/              テスト（vitest）
```

### commit する前に手元の変更を見る

`pnpm dev` のときだけ、`local/<size>.json` があれば、最新の点の次に「手元」の点として出す（`local/` は commit しない）。中身は sim の `-t -j` が出す JSON そのまま。
hamal の test で書き出してから、ページを再読み込みする。
