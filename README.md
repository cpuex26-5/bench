# minrt bench

[cpuex26-5/hamal](https://github.com/cpuex26-5/hamal) の commit ごとに minrt128 / 256 を sim で実行した結果（cycle・instr count・IPC・命令の内訳・cache と分岐予測）を集め、1 ページで推移を見せる。公開先は GitHub Pages（`https://cpuex26-5.github.io/bench/`）。

設計は [docs/superpowers/specs/2026-12-09-minrt-bench-design.md](docs/superpowers/specs/2026-12-09-minrt-bench-design.md)。

## 構成

```
index.html, src/         画面（Vite + TypeScript。フレームワークは使わない）
  schema.ts, consts.ts   データの形。scripts/ と共有する
scripts/
  aggregate.ts           data/*.json を hamal の commit 順に集約して public/ に書く
  demo.ts                画面を確かめるための架空のデータを public/ に書く
  site.ts                集約と書き出し（aggregate.ts と demo.ts で共有）
data/                    計測結果。1 点 = hamal の 1 commit = data/<sha>.json
.github/workflows/pages.yml  集約・ビルドして GitHub Pages に公開する
```

データの流れ:

1. hamal の main に push すると、hamal の `.github/workflows/bench.yml` が submodule（`external/`）の sim と isa で minrt128 / 256 を測り、`data/<sha>.json` を bench に push する。計測は hamal 側だけで行い、bench には計測のスクリプトを置かない。
2. bench の main に push すると、`pages.yml` が集約・ビルドして公開する。

## 手元で見る

```sh
pnpm install
pnpm demo                       # 架空のデータ。本物は pnpm aggregate --hamal ../hamal
pnpm dev
```

`pnpm test` でテスト、`pnpm build` で型検査とビルド。

## 過去の点

hamal が submodule を入れる（a81ad94）より前の点は、2026-12-11 に手元で遡って測った（13 点。simulator 7c26750・isa v0.1.0）。0xaa を送り始めた ca16e22 以降の first-parent の commit のうち、minrt128 のアセンブリが直前と変わったものだけを測っている。

- 78fd2a4 より前の hamal は GNU 形式のアセンブリを出すので、isa asm が読む形（ディレクティブを消し、ラベルの `.` を `_` に）に書き換えてアセンブルした。
- 11/29〜12/06 の 5 点はプログラムが実機の IMEM（64 KiB）を超える。sim は最後まで走るので記録した。

## 公開の準備（1 回だけ）

`data/` を commit してから行う。

```sh
# 1. GitHub に public の bench を作って push する（pages.yml が走るが、2 の前なので deploy で失敗する）
gh repo create cpuex26-5/bench --public --source . --remote origin --push

# 2. Pages の公開元を GitHub Actions にして、最初の公開をする
gh api -X POST repos/cpuex26-5/bench/pages -f build_type=workflow
gh workflow run pages -R cpuex26-5/bench

# 3. hamal から bench に push する deploy key（公開鍵は bench に書き込み可で、秘密鍵は hamal の secret に）
ssh-keygen -t ed25519 -N '' -C hamal-bench -f bench-deploy-key
gh repo deploy-key add bench-deploy-key.pub -R cpuex26-5/bench --allow-write --title hamal-bench
gh secret set BENCH_DEPLOY_KEY -R cpuex26-5/hamal < bench-deploy-key
rm bench-deploy-key bench-deploy-key.pub

# 4. hamal の main に計測の workflow（.github/workflows/bench.yml）を入れて push する
```

hamal の `bench.yml` は push のたびに走るほか、Actions の画面から sha を指定して手動でも走らせられる（submodule を持つ commit に限る）。
