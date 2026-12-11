# minrt bench

[cpuex26-5/hamal](https://github.com/cpuex26-5/hamal) の commit ごとに minrt128 / 256 を sim で実行した結果（cycle・instr count・IPC・命令の内訳・cache と分岐予測）を集め、1 ページで推移を見せる。公開先は GitHub Pages（`https://cpuex26-5.github.io/bench/`）。

設計は [docs/superpowers/specs/2026-12-09-minrt-bench-design.md](docs/superpowers/specs/2026-12-09-minrt-bench-design.md)。

## 構成

```
index.html, src/         画面（Vite + TypeScript。フレームワークは使わない）
  schema.ts, consts.ts   データの形。scripts/ と共有する
scripts/
  measure.ts             計測（hamal の CI と、手元の遡り計測）
  aggregate.ts           data/*.json を hamal の commit 順に集約して public/ に書く
  demo.ts                画面を確かめるための架空のデータを public/ に書く
  site.ts                集約と書き出し（aggregate.ts と demo.ts で共有）
data/                    計測結果。1 点 = hamal の 1 commit = data/<sha>.json
ci/hamal-bench.yml       hamal に置く計測の workflow
.github/workflows/pages.yml  集約・ビルドして GitHub Pages に公開する
```

データの流れ:

1. hamal の main に push すると、hamal の `bench.yml`（`ci/hamal-bench.yml`）が submodule（`external/`）の sim と isa で minrt128 / 256 を測り、`data/<sha>.json` を bench に push する。
2. bench の main に push すると、`pages.yml` が集約・ビルドして公開する。

## 手元で見る

```sh
pnpm install
pnpm demo                       # 架空のデータ。本物は pnpm aggregate --hamal ../hamal
pnpm dev
```

`pnpm test` でテスト、`pnpm build` で型検査とビルド。

## 遡り計測

hamal の過去の commit を手元で測り、`data/` に書く。hamal・simulator の clone を渡す（git worktree を使うので、どちらの作業ツリーにも触れない）。cabal・make・cargo が要る。

```sh
pnpm measure backfill --hamal ../hamal --simulator ../simulator <rev>...
```

- submodule の無い古い commit は、hamal が submodule を入れた時点（a81ad94）の sim で測る。isa はその commit の `minrt.yml` の `ISA_VERSION`（無ければ v0.1.0）。
- 記録済みの点は飛ばす（`--force` で測り直す）。`--sizes 128` でサイズを絞れる。
- 書き出した `data/*.json` を commit・push すると公開される。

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

# 4. hamal に計測の workflow を置き、hamal で commit・push する
cp ci/hamal-bench.yml ../hamal/.github/workflows/bench.yml
```

hamal の `bench.yml` は push のたびに走るほか、Actions の画面から sha を指定して手動でも走らせられる（submodule を持つ commit に限る）。
