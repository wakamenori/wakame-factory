---
name: break-and-verify
description: Independently verify a change against its Promise and exact base..head SHAs using wf observe/probe/card. Zero-excuse mechanical verification: verify everything verifiable, bounce counterexamples to implementation, and surface ONLY true human tradeoffs.
---

# Break and Verify（壊し切って確かめ切る）

実装者とは独立した立場から、対象コミット（`baseSha..headSha`）を「壊しに行き」、機械で確かめられることをすべて確かめ切った上で判断カードを生成するスキル。

## 譲ってはいけないルール
1. **PR本文・実装者の言い訳から入らない**：独立性を保つため、入力は `{Promise, repo, baseRef, headRef, policy}` と実際のコード差分・実行結果のみ。
2. **「確かめていないこと」への逃げを禁止する**：
   - 既存テストに無いからといって「未確認」と書いて人間に押し付けない。
   - ブラウザ描画・フレーム計測（headless Chrome CDP）・並列アップロード競合・property-based test・後方互換テスト・CLI出力サイズ比較など、**機械で確かめられることはすべてその場でプローブを書いて `wf probe` で実行する**。
   - 物理的に環境へアクセスできない（手元に無いOS・外部本番環境など）場合のみ `exit 77`（`blocked_env`）で返し、人間への「未確認承認」にしない。
3. **反例が出たら人間に見せない（`bounce_to_impl`）**：
   - 1件でも反例やゲート失敗が出たら、`wf card` は `bounce_to_impl`（exit 2）になる。再現可能な反例をそのまま実装側へ返す。
4. **人間に見せるのは「人間しか決められない意思決定」だけ**：
   - `humanDecisions` に書いてよいのは `tradeoff` / `policy` / `taste` / `irreversibility` のみ。確認漏れの言い訳は一切書かない。

## 手順

### 1. 決定論的観測（`wf observe`）
```bash
wf observe \
  --repo <target-repo> \
  --base <base-sha> \
  --head <head-sha> \
  --policy <policy-json> \
  --run-check \
  --out <workdir>/obs.json
```
- `obs.json` の `highestLayer`、`irreversibleTouched`、`gateChanges`（diff抜粋）、`testsSummary`、`checkRun` を確認する。
- `gateChanges` が空でなければ、ルール緩和・チェック回避が混ざっていないか差分を精査する。

### 2. 壊しに行く独立プローブ（`wf probe`）
変更の性質に応じて、最低1本以上の独立プローブを書き、`wf probe` で `headSha` の隔離 worktree 上で実行する：
- **純粋ロジック・ジオメトリ・状態遷移**：境界値・ランダム入力・連続操作の不変条件を叩く `adversarial` プローブ。
- **永続化・API・信頼境界（Layer A）**：同時並列実行（`concurrency`）、不正入力/SVG/パストラバーサル/上限超過、旧データ互換（`compat`）。
- **UI・描画・体感性能（Layer C）**：実サーバー＋headless Chrome CDP によるフレーム採取・DOMカリング・画像デコード・`wb screenshot` 検証（`browser` / `benchmark`）。
- **CLI契約（Layer B）**：実データでの出力サイズ比較・異常入力の終了コードと原子性（`contract`）。

プローブは stdout の最後に `{"summary": "...", "counterexamples": [...]}` の JSON を出すと自動で `ProbeRun` に構造化される（環境制約で実行不能なら `exit 77`）。

```bash
wf probe \
  --repo <target-repo> \
  --head <head-sha> \
  --id <probe-id> \
  --title "<何を壊しに行ったか>" \
  --kind <adversarial|browser|concurrency|compat|benchmark|contract> \
  --cmd "<executable command>" \
  --promote "<恒久テストへ昇格すべき提案（任意）>" \
  --out <workdir>/probe-<id>.json
```

### 3. 判断カード生成（`wf card`）＆ 提示
`card.json`（`DecisionCardInputSchema` 準拠）を作成し、`wf card` で SHA 一致・反例有無・環境ブロックを機械検証する：

```bash
wf card \
  --observation <workdir>/obs.json \
  --card <workdir>/card.json \
  --probe <workdir>/probe-1.json \
  --out <workdir>/card.html \
  --json-out <workdir>/validated.json
```

- `exit 2`（`bounce_to_impl`）→ 人間には出さず、反例を実装側へ差し戻す。
- `exit 77`（`blocked_env`）→ 承認ではなく「不足している検証環境」を報告する。
- `exit 0`（`ready_for_human`）→ T3 Code では `html_preview` → `html_render` で `card.html` をそのまま人間へ提示する（判断が必要なスレッドだけ `pin`、不要なら `settle`）。
