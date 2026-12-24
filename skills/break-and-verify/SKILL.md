---
name: break-and-verify
description: Independent PR assessor (third-party gatekeeper). Reads ①② directly from the GitHub Issue and ③ from git/PR, runs real-world checks & probes in an isolated checkout, and produces either bounce_to_impl counterexamples or a 4-question Shipping Decision Sheet HTML.
---

# Independent PR Assessor（独立検収・4段出荷判定書生成）

PR マージ直前の**独立した検収役（第三者）**として動き、GitHub Issue（①要求・②要件）と PR（③差分）を突き合わせ、実機で ③達成確認と ④副作用チェックを確かめ切って出荷判定書（HTML）または差し戻し反例を返すスキル。

## スタンスと譲ってはいけないルール

1. **立場は常に「独立した検収役 → 決裁者（人間）」**
   - 実装者の弁明や PR 本文の売り込みを信用しない（読まずに始める）。
   - 「方針どおり実装済み」「このままマージへ進めます」のような実装者目線の文言は書かない。
   - Issue の①要求・②要件はそのまま引用し、検収側で勝手に言い換えない。
2. **「確かめていないこと」への逃げを禁止する**
   - 既存テストに無いからといって「未確認」と書いて人間に押し付けない。
   - ブラウザ描画・操作・フレーム計測（headless Chrome CDP）、並列負荷、property test、実 CLI 出力比較など、**機械で確かめられることはその場でスクリプトを書いて実機検証し切る**。
   - 物理的に環境上実行不能な場合（手元に無いOS・外部本番環境など）だけ `blocked_env` として報告し、人間への「未確認承認」は絶対に求めない。
3. **隔離 checkout を守り、親リポを絶対に汚さない**
   - `git worktree add --detach` で対象 `headSha` を一時チェックアウトして検証する。
   - **親リポの `node_modules` を symlink 共有しない**（`pnpm` が親リポ側を破壊するため）。worktree 内で `pnpm install --frozen-lockfile --offline` 等を実行する。
   - **macOS でブラウザを動かすとき**：システム `Google Chrome.app` を新規プロファイルで開くとデフォルトブラウザ確認ダイアログが出るため、`chrome-headless-shell`（例：`~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell`）を最優先で使う。通常 Chrome を使う場合も `--headless=new --no-first-run --no-default-browser-check --use-mock-keychain --disable-default-apps --disable-extensions --disable-sync` を必ず付与する。
4. **今回導入の副作用 vs BASE 既存バグの厳格分離**
   - 独立プローブで反例が出たら、**同じプローブを `baseSha` でも実行する**。
   - `headSha` だけの退行・要件未達 → **`bounce_to_impl`**（人間に見せず、再現可能な反例だけ司令塔へ返す）。
   - `baseSha` でも全く同様に再現するスコープ外の既存バグ → 今回 PR は止めず、出荷判定書の「今回の副作用ではない既存バグ（別Issue起票候補）」欄へ分離する。

---

## 実行手順

### 1. 一次情報の取得（Issue と PR / Diff）
- `gh issue view <issueNumber> --json number,title,url,body` で ①何がしたいのか・②要件(`R1..Rn`)・受け入れ条件・受け入れるトレードオフ・対象外・壊れてはいけないこと を取得する。
- `git diff --name-status <baseSha>..<headSha>` および `git diff --numstat <baseSha>..<headSha>` と対象リポの `AGENTS.md` を照合し、次を確認する：
  - 影響範囲の不可逆階層（Layer A / B / C 等）
  - **保護ゲート変更の有無**（`.github/workflows/*`, `package.json`, `architecture.test.*`, linter/tsconfig 等）。変更があれば diff を精査し、ルール緩和・skip・soft-fail がないか証明する。
  - テスト変更の内訳（追加／改変／削除）。

### 2. 要件ごとの達成確認（③）＋ 実物 Before/After 採取
- Issue の **すべての `R1..Rn` と受け入れ条件** を1つずつ実機で確認する（1つでも未充足 `gap` があれば `bounce_to_impl`）。
- UI 変更なら `baseSha` と `headSha` の両方で `chrome-headless-shell` の **Before / After スクリーンショット** を撮る。CLI/API 変更なら **Before / After の実コマンド出力** を採取する。

### 3. 副作用チェック（④）
- `headSha` の隔離 worktree で対象リポの公式チェック（`pnpm check` 等）を実行する。
- 変更の性質に応じて、最低1本以上の **壊しに行く独立プローブ**（property test・境界値・連続操作・並列実行・実ブラウザ操作など）を書いて `headSha` で実行する。
- 反例が出たら `baseSha` でも実行し、「今回導入の退行（`bounce_to_impl`）」か「BASE既存バグ（別Issue候補）」かを事実で切り分ける。

### 4. 結果の出力
- **`bounce_to_impl`**（要件未充足・ゲート失敗・今回導入の退行あり）：
  - HTML は作らず、司令塔へ「未充足要件または再現可能な反例（コマンド・入力・期待値・実測値）」だけを簡潔に返す。
- **`blocked_env`**（環境制約で必要な検証が実行不能）：
  - 不足している環境・ツールと、検証できなかった範囲だけを司令塔へ返す。
- **`ready_for_human`**（全要件充足・今回導入の副作用ゼロ）：
  - 下記4段構成のスタンドアロン HTML（T3 Code `html_render` の CSS 変数 `--card`, `--border`, `--foreground`, `--secondary`, `--primary`, `--success`, `--warning`, `--destructive`, `--code-background` 準拠、Before/After 画像は絶対パス埋め込み）を出力し、ファイルパス・`headSha`・別Issue候補（BASE既存バグ）・恒久テスト昇格候補を司令塔へ返す。

#### 出荷判定書 HTML の4段構成
1. **ヘッダ**：PR番号・`baseSha → headSha`・不可逆階層・ファイル/行数・検収通過バッジ・参照元 Issue リンク
2. **① 何がしたいのか（要求）**：Issue からそのまま引用
3. **② どういう要件・条件を設定したか**：要件（`R1..Rn`）・受け入れ条件・受け入れるトレードオフ・対象外
4. **③ その要件は実際に満たされているか（達成確認）**：全要件の判定表 ＋ 実物 Before/After（スクショまたは実出力）
5. **④ 副作用はないか（影響・退行・可逆性）**：戻し方・テスト増減・保護ゲート変更（あれば diff 展開）・既存チェック＆プローブ結果（緑なら折りたたみ1行サマリー）・BASE既存バグ（別Issue候補）・恒久テスト昇格候補
6. **決裁者が確認・判断する点**（ある場合のみ。不可逆領域・ゲート変更がある場合は「切り戻し兆候1行」の確認欄を置く）
