# minrt bench 設計

状態: **実装済み**（2026-12-10）。2026-12-11 に minrt512 と直近 n 点のボタン、グラフの操作の説明文をやめ、hamal の submodule の位置（`external/`）に合わせた。同日、遡り計測を終え、計測のスクリプトを bench から外した（計測は hamal の `bench.yml` だけで行う）。

合意した画面のモックアップ: [2026-12-09-minrt-bench-mock.html](2026-12-09-minrt-bench-mock.html)（値は架空。ブラウザで開くと操作できる。見た目（配置・配色・書体・大きさ）、操作感、アニメーションの時定数などはこれを正とする。ただし 512 と直近ボタン、操作の説明文はモックより後にやめた）。

## 目的

- 主目的: compiler (hamal) の作者が大域的な性能推移を確認する。ローカルでは直前との比較しかしないため。
- 班員が compiler の進捗を確認できるようにする。
- どの命令が多いか、cache hit 率、分岐予測率などの認識を班員で揃える。

## やること・やらないこと

- やること: hamal の commit ごとに minrt128 / 256 を sim で実行し、その統計を記録して 1 ページの SPA で推移を見せる。
- やらないこと:
  - 任意の 2 点の差分表示、改善率の表示。
  - 出力 ppm の正しさの確認（hamal の `cabal test` で担保する）。
  - 計測失敗の表示（失敗した点は単に skip する）。
  - sim 更新時の全履歴の再計測。
  - cache hit 率などの時系列表示（詳細欄は選んだ点のスナップショットだけ）。
- 失敗とみなすこと（動いても駄目なもの）:
  - 画面が情報の羅列になる。シンプルに保つ。
  - グラフが操作中に跳ねる・ガタつく（範囲を動かすたびに縦軸が跳ねる、など）。
  - sim が変わった箇所が見えず、compiler の変化と sim の変化を取り違える。
  - 計測のせいで hamal のテスト CI が遅れる・壊れる。

## 全体の構成

```
hamal main に push
  └─ hamal: .github/workflows/bench.yml（concurrency: 実行中 1 + 待ち 1）
       ├─ measure (matrix: 128 / 256、並列) … hamal と submodule の sim・isa をビルドし、sim を -t -j で実行
       └─ publish … 成功したサイズの JSON を 1 点のデータファイルにまとめ、deploy key で bench に push
bench main に push（CI からでも手元の遡り計測からでも）
  └─ bench: .github/workflows/pages.yml … データを集約 → SPA をビルド → GitHub Pages に公開
```

## 検討した方式（計測をどこで、何をきっかけに走らせるか）

- **A. hamal の workflow で測り、結果を bench に push する（採用）**
- B. hamal から bench の workflow を起動し、bench 側で測る。bench を起動する token を hamal に置く必要がある。
- C. bench が定期的に hamal の main を見に行き、新しい commit があれば測る。認証が要らない代わりに計測開始が最大 15〜30 分遅れる。

A を選んだ理由（作者の判断）: Actions は concurrency で並ぶので、1 時間規模でふさがるのはどの案でも同じ。hamal 側で行うのは「sim を `-t -j` で走らせ、出た JSON を bench に送る」だけで、hamal の CI はもともと minrt と sim をビルドしている。

## 計測

### 単位と simulator の扱い

- **1 点 = hamal の 1 commit。**
- simulator は **hamal の git submodule として固定**する（パス `external/simulator`。isa も `external/isa` の submodule。hamal の a81ad94 で入った）。
  - 更新は作者が手元で sim を使いながら適宜 submodule を bump する（Dependabot などの自動 bump はしない）。
  - hamal の `test.yml` も main ではなく submodule の sim を使うように変える（テストと bench の sim を一致させる）。
- 方式は「片方ずつ変化」。sim 更新時に全履歴を再計測する方式は不採用。
  - 理由: sim の仕様が変わることもあるため。また 1 点の計測が 1 時間規模で、全履歴の再計測は非現実的。
- sim の結果（cycle 数など）は決定的で、実行マシンに依らない。手元と CI の計測結果はそのまま並べてよく、同じ点を繰り返し測って平均を取る必要はない。

### 計測対象と実行方法

- minrt128 / minrt256（512 は 2026-12-11 にやめた）。
  - サイズ指定行（`let _ = rt 256 256 3 in ()` など）は bench 側で生成する（hamal に `minrt256.ml` は無い。hamal のテストには手を入れない）。
- 入力プログラムは hamal の CI（`minrt.yml`）と同じく `runtime/prelude.ml` + `test/minrt/minrt.ml` + サイズ指定行を連結し、hamal でコンパイルして `isa asm` でアセンブルしたもの。
- sim は `-t -j -i test/minrt/contest.sld` で実行する（命令ごとの回数・cycle 数は `-t` が必要）。出力 ppm は捨てる。
  - sim は `config/timing.cfg` をカレントディレクトリからの相対パスで読むので、submodule の `simulator` ディレクトリをカレントにして実行する（submodule の設定で測るため）。
- isa: その commit の hamal の submodule `external/isa` でアセンブルし、その tag を記録する。submodule の無い古い commit は hamal の workflow（`.github/workflows/minrt.yml` の `env.ISA_VERSION`）から取る。無ければ `v0.1.0`。
- 失敗（ビルド失敗、sim の exit ≠ 0、時間切れ）はサイズごとに skip する。1 サイズでも成功すればその点を記録し、全サイズ失敗なら何も記録しない。

### 記録するもの（1 点 1 ファイル）

bench の `data/<hamal の sha 40 桁>.json`:

```jsonc
{
  "hamal": { "sha": "…40 桁…", "subject": "perf: inlining", "committedAt": "2026-12-08T11:12:00+09:00" },
  "simulator": { "sha": "…40 桁…" },
  "isa": { "version": "v0.1.0" },
  "results": {            // 成功したサイズだけ
    "128": { /* sim の -j が出した JSON 全体 */ },
    "256": { }
  }
}
```

- sim の JSON のスキーマは simulator の README「Stat Report JSON」。キーは計測されたものだけ出る（例: `server_py_time` は 0xaa 送信後だけ、`branch` の種類は実行されたものだけ）ので、読む側は欠けを許す。
- 1 点 1 ファイルにするのは、手元の遡り計測と CI が同時に commit しても衝突しないようにするため。
- 「前の点と比べて sim が変わったか」は**保存しない**。遡り計測で後から間に点が入ると変わるため、集約時に計算する。

### きっかけと頻度

- hamal の main への push で計測する（hamal の `bench.yml`）。`workflow_dispatch` で sha を指定した手動計測もできるようにする。
- push が連続した場合はまとめる: concurrency を `group: bench`、`cancel-in-progress: false` にして「実行中 1 + 待ち 1（新しい待ちが古い待ちを置き換える）」。常に最新 commit が測られ、間の commit は抜ける。
- 2 サイズは matrix で並列に測る（全体の時間は 256 で決まる。今の hamal で手元約 11 分）。各 job に `timeout-minutes` を付ける。
- `bench.yml` は `test.yml` と別の workflow・別の concurrency にし、テストを待たせない。
- bench への push は deploy key で行う。push が競合したら rebase して再試行する。

### 遡り計測（backfill）

2026-12-11 に手元で 1 回だけ行い、終わった（13 点、minrt128 / 256）。計測のスクリプトは bench に置かない（今後の計測は hamal の `bench.yml` だけで行い、結果を bench に push する）。

- 過去分は **submodule 導入時点の sim**（hamal の a81ad94 で入った simulator `7c26750`）と isa v0.1.0 で揃えて測った。
- 対象は 0xaa を送り始めた `ca16e22`（11/29）から `27027ae`（12/11）までの first-parent の commit のうち、minrt128 のアセンブリが直前と変わったもの（sim は決定的なので、アセンブリが同じなら結果も同じ）。`ce21d30` は hamal が minrt128 のコンパイルで落ちる（`shortage of registers`）ので無い。
- `78fd2a4`（chore: original asm）より前の hamal は GNU 形式のアセンブリを出すので、isa asm が読む形に書き換えてアセンブルした（`.section` / `.global` を消し、ラベルの `.` を `_` に）。`aa84575` の出力を書き換えたものは `78fd2a4` の出力とバイト単位で一致した。
- 11/29〜12/06 の 5 点は、プログラムが実機の IMEM（64 KiB）を超えるという警告で sim が exit 2 になる。sim は最後まで走るので記録した（fault や UART の警告での exit 2 は記録しない）。

## データの集約と公開

- bench の `pages.yml`: bench の main への push（deploy key による push も含む）と `workflow_dispatch` で動く。concurrency は `group: pages`、`cancel-in-progress: true`。
  1. hamal を clone し、`git rev-list --first-parent main` の順で `data/*.json` を並べる（これが横軸の「commit 順」）。main に無い sha の点は捨てる。
  2. サイズごとに、前に計測した点と `simulator.sha` が違う点に「sim を更新」の印を付ける（`ISA_VERSION` の変化も詳細欄で旧 → 新を出すため一緒に持つ）。
  3. 集約した 1 つの JSON と、各点の元ファイル（詳細欄の「この点の JSON」リンク先）をサイトに含める。
  4. SPA をビルドし、`actions/upload-pages-artifact` → `actions/deploy-pages` で公開する（isa リポジトリと同じパターン）。
- bench は public リポジトリにする（hamal などと同じ。GitHub Pages を無料で使うため）。

## 画面

### 全体

- ページ遷移なしの 1 ページ SPA。シンプルに保つ。
- 1 画面を細い線で区切った盤面にする。上に見出しの行、左上にグラフ、右の列に選んだ点の数字、左下に選んだ点の命令の内訳。
  - 情報を見るためのタブや切り替えは置かない。選んだ点の数字はすべて同時に見える。
  - 区画の中ではスクロールさせない。画面に収まらなければページごとスクロールし、余った高さはグラフが受け持つ。
  - 左の列が命令の内訳を 2 列で出せない幅（1140px 未満）では、グラフ・数字・命令の内訳を縦 1 列に並べる。13 インチの MacBook とスマホ（360px 以上）でも見る。
- 1 度に 1 サイズだけ表示し、右上で minrt128 / 256 を切り替える（基本的に 1 サイズしか見ないため）。初期表示は 128。あるサイズで skip された点は、そのサイズのグラフに出ない。
- 遷移アニメーションを積極的に使う（作者の好み）: 縦軸の追従、選択線の移動、詳細欄の数値の数え上げ、棒の伸び縮み、行の並び替えなど。`prefers-reduced-motion` では止める。
- ライト / ダークは OS の設定に従う。配色・書体・大きさは「見た目」の節。

### グラフ

- 指標: **cycle と instr count の 2 本だけ**。server.py time はグラフに出さない（形は cycle とほぼ同じ）。
- 2 本の見せ方: **「重ねて揃える」**。
  - 縦軸は対数。2 本を同じ縮尺（同じ高さ = 同じ倍率）で 1 枚に重ね、表示範囲の中で重なるよう縦にずらす（各系列の表示範囲内の最小・最大の中央を揃え、縦幅は 2 系列のうち広い方の範囲に合わせる）。左の目盛りが cycle、右が instr。
  - 2 本が同じように動けば重なったまま、片方だけ動くと離れる（離れ方 = cycle / instr の変化）。cycle と instr の振る舞いの違いを比べるため。2 本の上下の位置そのものには意味がない。
  - 不採用: 1 本の軸に重ねる（2 本の間隔で縦幅が埋まり小さな変化が潰れる）、左右で別々に伸ばす（上下関係に意味がなく交差して紛らわしい）、上下 2 段で別々の縮尺（段差の大きさを比べられない）、上下 2 段で同じ縮尺（比べられるが、重ねる方が違いが一目でわかる）。
- 想定する値の幅: minrt128 の cycle は最初 140 億程度から 10 億程度まで減る見込みで、改善幅は後になるほど小さくなる。対数軸で全期間の推移を読めるようにし、拡大すると縦軸が表示範囲に合わせて伸びる。
- 縦軸の目盛りは 10ⁿ の形（例: 5×10⁹）。G などの接頭辞は使わない（桁が読み取りにくいため）。
- 縦軸と系列の対応を色で示す: 左の縦軸の線と目盛りは cycle の色、右は instr count の色。凡例は「cycle（左の目盛り）」「instr count（右の目盛り）」。
- 横軸: commit 順の等間隔。目盛りは日付（表示範囲の日数に応じて間引く）。
- 表示範囲の操作: **ピンチとドラッグ**（地図型）。
  - ピンチ（マウスは ⌘ / Ctrl + スクロール、Safari は gesture イベント）でカーソル位置を中心に拡大縮小、ドラッグか横スクロールで左右に移動（離した後に慣性）。縦スクロールはページのスクロールに渡す。ダブルクリックで全期間。
  - 横は操作に直結し、縦軸は新しい範囲へ約 0.3 秒で滑らかに追従する。
  - 全期間に戻すボタンを置く（全期間を見ているあいだは押せない）。直近 n 点のボタンは置かない（2026-12-11 にやめた）。
  - 操作の説明文は画面に出さない。
  - グラフの下に、全期間の中での表示範囲を示す細い帯を置く（操作はしない）。
  - 不採用: 範囲を選んで拡大（Grafana 型）、範囲バー。
- 点の選択: クリックで選び、← → で隣の点へ（表示範囲の外に出たら範囲がついてくる）。初期表示は全期間で、最新の点を選んだ状態。
- グラフの上の 1 行に、マウスを置いた点（なければ選んだ点）の cycle・instr count（10ⁿ の形）と commit（sha・メッセージ・日付）を出す。
- sim を更新した点: その点の色を変えるだけ（縦線は引かない。わかりにくいため）。compiler だけが変わった点には印を付けない。

### 詳細欄

選んだ点のスナップショットだけを出す。右の列に見出し・主な数値・cache と分岐予測・実行環境・sim の設定を、左下に命令の内訳を置く。

- 見出し: commit メッセージ（subject）+ sha（hamal の GitHub の commit へのリンク）。sim を更新した点にだけ「sim を更新」の印。日時・サイズは出さない（日付は横軸とグラフ上の 1 行で足りる。サイズは右上の切り替えと重複）。
- 主な数値: `IPC = instr count / cycle` の式の形に並べる。server.py time は式の下の行に置く。
  - cycle と instr count は 10ⁿ の形（仮数は有効数字 4 桁）で大きく出し、その下に正確な値（3 桁区切り）を出す。数の上に、グラフの線と同じ色の線を引く。
  - IPC は小数 3 桁に単位 `instr / cycle`、server.py time は小数 2 桁に単位 `s` を付ける。
  - server.py time は sim の JSON の `server_py_time.seconds` をそのまま出す（換算の注記は付けない。sim の設定が core に合わせて更新されるため）。無い点は「—」。
- 命令の内訳（左下）:
  - 種類別の割合（メモリ / 整数演算 / 浮動小数点 / 分岐・ジャンプ）: 1 本の積み上げ棒と、その下の凡例に各割合。種類ごとの棒を横に並べる形にはしない（並べただけでは比べられない）。
  - 命令ごと: JSON に出た全命令を多い順に、区画の幅に応じて 3・2・1 列に分けて出す（開くボタンは置かない。全種類が常に見える）。各行に順位・命令・割合・回数。
    - 割合のセルの背景に、その命令の種類の色の棒を引く。棒の長さは全列で同じ目盛り（最も多い命令 = セルの幅いっぱい）。
    - 割合は 1 % 以上で小数 1 桁、1 % 未満で小数 2 桁、0.01 % 未満は「<0.01」。
  - 種類はニーモニックの規則で上から順に決める。新しい命令が増えても自動で振り分けられるようにするため。
    1. メモリ: `lb` `lh` `lw` `lbu` `lhu` `sb` `sh` `sw` `flw` `fsw`（`lui` や `slli` `sltu` を先頭の文字で拾わないよう、集合で判定する）
    2. 分岐・ジャンプ: `b` で始まるもの、`jal`、`jalr`
    3. 浮動小数点: `f` で始まるもの
    4. 整数演算: それ以外（`ebreak` なども含む）
- cache と分岐予測: 1 つの表に、cache と、JSON に出た分岐予測の種類（`branch` / `jal` / `return` / `jalr`）ごとの行を並べる。列は hit 率・hit 数・総数。
  - hit 率のセルの背景に 0〜100 % の棒を引く（cache はメモリの色、分岐予測は分岐・ジャンプの色）。
  - 「条件分岐」「関数からの戻り」のような説明の文言は付けない。
  - 大きな整数は上から 3 桁以上を濃く、残りの桁を薄く出す（桁の大きさを読みやすくするため）。
- 実行環境: simulator の sha（simulator の GitHub の commit へのリンク）と ISA のバージョン。前の点から変わったものは「旧 → 新」を色付きで出す。この点の JSON（元のデータファイル）へのリンクは、この区画の見出しの右に置く。
- sim の設定（`config` の全項目）: 値だけを 2 列で出す。「旧 → 新」は出さない（項目の位置が固定なので、点を左右に動かせば変わった項目がわかる）。
- 点を切り替えたときは、数値を前の点の値から数え上げ、棒は伸び縮みし、命令の順位が変わった行は滑って並び替わる（列をまたぐ行も滑る）。

### 見た目

モックの値を正とする。主な決めごと:

- 配色: Flexoki（https://stephango.com/flexoki）。明るい表示は accent の 600 段、暗い表示は 400 段を基本にする。

  | 役割 | 明るい表示 | 暗い表示 |
  | --- | --- | --- |
  | 地 / 地 2 | `#FFFCF0` / `#F2F0E5` | `#100F0F` / `#1C1B1A` |
  | 区画の間の線 / 罫線 / 薄い罫線・格子 | `#DAD8CE` / `#CECDC3` / `#E6E4D9` | `#343331` / `#403E3C` / `#282726` |
  | 文字 / 文字 2 / 文字 3 | `#100F0F` / `#6F6E69` / `#878580` | `#CECDC3` / `#878580` / `#6F6E69` |
  | cycle | green-600 `#66800B` | green-400 `#879A39` |
  | instr count | purple-600 `#5E409D` | purple-400 `#8B7EC8` |
  | sim を更新した点 | 文字と同じ `#100F0F` | 文字と同じ `#CECDC3` |
  | リンク | cyan-600 `#24837B` | cyan-400 `#3AA99F` |
  | メモリ | orange-600 `#BC5215` | orange-600 `#BC5215` |
  | 整数演算 | blue-400 `#4385BE` | blue-400 `#4385BE` |
  | 浮動小数点 | magenta-700 `#87285E` | magenta-600 `#A02F6F` |
  | 分岐・ジャンプ | yellow-400 `#D0A215` | yellow-500 `#BE9207` |

  - cycle と instr count は色相をはっきり分ける（黒と灰色のような明暗だけの差にしない）。
  - 色覚の型によらず区別できることを確かめてある（OKLab の ΔE ×100。cycle と instr は明るい表示で 26.7、暗い表示で 20.8。種類の 4 色はすべての組で、明るい表示で 16.8 以上、暗い表示で 11.5 以上）。分岐・ジャンプの黄は地とのコントラストが 3:1 に届かない（明るい表示で 2.31）が、割合を数字で併記するので許容する。
  - 表のセルの背景に引く棒は、種類の色を 30〜34 % の濃さで塗る。
- 書体: 文は IBM Plex Sans と IBM Plex Sans JP。コードとすべての数字は IBM Plex Mono（桁の位置を揃えるため）。単位（`%` `s` `instr / cycle`）は数字に付けても Plex Sans。
- 大きさと太さ: 本文 13px。区画の見出しは 16px・太さ 600 で、下に文字の色の 1.5px の線。数字の太さは 500。主な数値は 27px、server.py time は 23px、cache と分岐予測の表は 14.5px、命令の表と sim の設定は 12.5px。
- 数の書き方:
  - 大きな数は 10ⁿ の形。指数だけを太くしない（仮数・×10・指数を同じ太さにする）。
  - 回数（cycle、instr count、命令の回数など）には単位を付けない。単位がある量は単位を明記する。
  - 割り算は `/` と書く（`÷` は使わない）。
- 盤面の寸法: 見出しの行 50px、右の列 550px。グラフの高さは残り（最低 380px）、命令の内訳は中身の高さ。

## 技術

- SPA: TypeScript（strict）+ Vite。UI フレームワークは使わない。グラフはモックと同じく SVG を自前で描く。
  - 理由: 重ねて揃える 2 本の対数軸、縦軸の滑らかな追従、慣性付きの移動、行の並び替えアニメーションは、どれも uPlot や ECharts などのライブラリと相性が悪い。ページも小さい。
- データファイル・集約 JSON・sim の JSON の形は TypeScript の型として 1 か所で定義し、集約処理と SPA で共有する。集約時に形を検査し、外れたファイルはビルドを失敗させる。
- クロスリポジトリの認証: **deploy key**。SSH 鍵を作り、公開鍵を bench の deploy key（書き込み可）、秘密鍵を hamal の secret（例: `BENCH_DEPLOY_KEY`）に置く。
  - 理由: bench 1 リポジトリに限られ、期限が無く、個人のアカウントに紐づかない。deploy key での push は bench の on-push workflow を起動する（`GITHUB_TOKEN` での push は起動しない）。

## 作者が手で行う準備

手順は README の「公開の準備」。

- GitHub に public の `cpuex26-5/bench` を作り、Pages の公開元を「GitHub Actions」にする。
- deploy key の鍵を作り、bench と hamal に登録する。
- ~~hamal に simulator の submodule を入れる~~（a81ad94 で入った。その sim `7c26750` が遡り計測で使う sim）。

## 実装する人に任せること

- スクリプトの言語・ファイル構成、workflow の細部（キャッシュなど既存の `minrt.yml` / `test.yml` に倣う）。
- 直近ボタンの点数（実データを見て決める）、目盛りの間引き方、「見た目」の節に無い細部、読み込み中やデータが無いときの表示、狭い画面での見え方の細部。
- 集約 JSON が大きくなった場合の分割（約 6 KB / 点の見込みで、数百点までは 1 ファイルでよい）。

## 調べてわかった事実

- simulator の `-t -j` が上記 JSON を出す（スキーマは simulator の README「Stat Report JSON」）。exit status は 0 = 正常終了、1 = 使い方・準備の誤り、2 = 実行時の fault または実機では動かない警告（0xaa を送らない、RX FIFO あふれ、プログラムが実機の IMEM 64 KiB を超える）。
- 手元 (Apple M3) で minrt128 を `-t` 付きで実行: **156.8 秒**。instr 4,158,215,384 / cycle 6,107,182,165 / server.py time 80.61 s（80 MHz 設定）。
- minrt512 は手元で `-t` なし 1058 秒（作者計測）。`-t` 付きは約 42 分（128 の 16 倍）と見積もり。GitHub ホストランナーでは 1 時間超の見込み。cycle が減るにつれて計測時間も縮む。
- hamal の既存 CI:
  - `minrt.yml`: main push で minrt128 をビルドし nightly release に上げる。`ISA_VERSION: v0.1.0`、`isa` は `cargo install --tag` でキャッシュ。concurrency は `group: minrt`、`cancel-in-progress: false`。
  - `test.yml`: sim を `cpuex26-5/simulator` の main から `simulator` に checkout して `make CXX=clang++ sim`。`cabal test --test-options="--heavy --sim=simulator/sim"` で minrt8 / minrt128 の出力 ppm を正解と比べる。
- hamal の Actions から別リポジトリ bench に push するには `GITHUB_TOKEN` では足りない（deploy key / PAT / GitHub App が要る）。
- isa リポジトリは `actions/deploy-pages` で Pages を出している（参考になる既存パターン）。
- hamal・simulator・isa は public リポジトリ（2026-12-09 確認）。GitHub ホストランナーの実行時間は無料で、読み取りに認証は要らない。bench はまだ GitHub 上にない。
- sim は `config/timing.cfg` をカレントディレクトリからの相対パスで読む。
