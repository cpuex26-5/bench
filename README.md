# minrt bench

コンパイラ [cpuex26-5/hamal](https://github.com/cpuex26-5/hamal) の commit ごとに minrt を [simulator](https://github.com/cpuex26-5/simulator) で実行し、cycle 数と命令数の推移、その時点の命令の内訳、cache と分岐予測の成績を 1 ページで見せる。

https://cpuex26-5.github.io/bench/

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img alt="minrt bench の画面。左上に cycle と instr count の推移のグラフ、右に選んだ commit の IPC・cache と分岐予測・実行環境・sim の設定、左下に命令の内訳" src="docs/screenshot-light.png">
</picture>

## 画面の見方

- グラフの横軸は hamal の main の commit 順（first-parent、等間隔）、縦軸は対数。
- cycle（左の目盛り）と instr count（右の目盛り）は同じ縮尺で、表示範囲の中で重なるようにずらしてある。
  - 2 本が一緒に下がれば、命令が減った分だけ速くなっている。片方だけ動いて離れれば、IPC が変わっている。
  - 2 本の上下の位置そのものに意味はない。
- 文字と同じ色の点は、sim を更新した点。その前後の差には sim の変化が混ざる。
- 操作:
  - ピンチ（マウスは ⌘ / Ctrl + スクロール）で拡大縮小する。
  - ドラッグか横スクロールで左右に動かす。
  - ダブルクリックか「全期間」で全期間に戻る。
  - クリックで点を選び、← → で隣の点へ移る。
- 右の列と下には、選んだ点の数字を出す:
  - IPC（instr count / cycle）と server.py time
  - cache と分岐予測の hit 率
  - simulator と ISA のバージョン、sim の設定
  - 命令ごとの回数と、種類別（メモリ / 整数演算 / 浮動小数点 / 分岐・ジャンプ）の割合
- 右上で minrt128 / 256 を切り替える。

## データ

- 1 点 = hamal の 1 commit = `data/<sha>.json`。
  - 中身は commit、simulator の sha、isa のバージョンと、サイズごとの sim の Stat Report JSON（`sim -t -j`）そのまま。
  - 形は `src/schema.ts`。
- hamal の main に push されると、hamal の workflow が次のように動く:
  - submodule（`external/simulator`、`external/isa`）の sim と isa で minrt128 / 256 を測り、ここの `data/` に push する。
  - push が続いたときはまとめて測るので、間の commit は抜けることがある。
- この repo の main に push されると、`.github/workflows/pages.yml` が `data/` を hamal の commit 順に集約し、GitHub Pages に公開する。
- sim の結果は決定的で、実行するマシンに依らない。1 点は 1 回測れば足りる。

最初の 13 点（11/29〜12/11）は、hamal の workflow ができる前に手元で遡って測った（simulator `7c26750`、isa v0.1.0。どちらも hamal が submodule に入れたものと同じ）。

- 0xaa を送り始めた `ca16e22` 以降の commit のうち、minrt128 のアセンブリが直前と変わったものだけを測った。
- `78fd2a4` より前の hamal は GNU 形式のアセンブリを出す。そこで isa asm が読む形（ディレクティブを消し、ラベルの `.` を `_` にする）に書き換えてアセンブルした。
- 11/29〜12/06 の 5 点は、プログラムが実機の IMEM（64 KiB）を超える。sim は最後まで走るので記録した。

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
