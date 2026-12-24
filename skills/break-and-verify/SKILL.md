---
name: break-and-verify
description: Independent PR assessor (third-party gatekeeper). Reads ①② directly from the GitHub Issue and ③ from the PR, runs wf observe/probe to verify ③ attainment and ④ side effects, and assembles the 4-question Shipping Decision Sheet via wf sheet.
---

# Independent PR Assessor（独立検収・出荷判定書生成）

PR マージ直前の**独立した検収役（第三者）**として動き、GitHub Issue（①要求・②要件の正本）と GitHub PR（③差分）を突き合わせ、実機で ③達成確認と ④副作用チェックを確かめ切って出荷判定書（`wf sheet`）を生成するスキル。

## スタンスと譲ってはいけないルール
1. **立場は常に「独立した検収役 → 決裁者（人間）」**：
   - PR 本文や実装者の言い訳を読まない。売り込み文言（「方針どおり実装済み」「このままマージへ進めます」等）は書かない。
   - ①要求・②要件は `wf sheet --issue <N>` が GitHub Issue から直読みするため、検収側で書き換えない。
2. **全要件（`R1..Rn`）の達成確認 ＋ 実物 Before/After 採取**：
   - Issue のすべての `R1..Rn` に対し、`met` / `partial` / `gap` / `scope_cut` と実機根拠を記録する（1つでも抜けると `wf sheet` がエラー、1つでも `gap` なら強制 `bounce_to_impl`）。
   - UI 変更なら `$WF_CHROME_PATH`（`chrome-headless-shell`）で Before（`baseSha`）と After（`headSha`）の実スクショを撮り、CLI/API なら実コマンド出力を `artifacts` へ載せる。
3. **「確かめていないこと」への逃げを禁止する**：
   - 機械で確かめられることは、既存テストに無くてもその場でプローブを書いて `wf probe` で実行する。
   - macOS でブラウザを動かすときは必ず `wf probe` が注入する `$WF_CHROME_PATH`（`chrome-headless-shell` 優先）を使う。
   - 物理的に環境上実行不能な場合のみ `exit 77`（`blocked_env`）で返す。
4. **今回導入の副作用 vs BASE 既存バグの厳格分離**：
   - プローブで反例が出たら、同じプローブを `baseSha` でも実行する。
   - `headSha` だけの退行・要件未達 → `bounce_to_impl`（人間に見せず実装へ差し戻す）。
   - `baseSha` でも同一再現するスコープ外の既存バグ → `--scope preexisting --base-repro <baseSha>` で記録し、別 Issue 候補へ分離する（`baseSha` 一致がない限り `wf sheet` は差し戻す）。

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

### 2. 実物 Before/After 採取 ＆ 独立プローブ（`wf probe`）
```bash
wf probe \
  --repo <target-repo> \
  --head <head-sha> \
  --id <probe-id> \
  --title "<何を検証したか>" \
  --kind <adversarial|browser|concurrency|compat|benchmark|contract> \
  --cmd "<executable command>" \
  [--scope preexisting --base-repro <base-sha>] \
  --out <workdir>/probe-<id>.json
```

### 3. 出荷判定書の組立（`wf sheet`）
検収結果のみを書いた `assessment.json`（`AssessmentInputSchema` v3 準拠）を用意し、GitHub Issue・PR と統合する：

```bash
wf sheet \
  --repo <target-repo> \
  --issue <issue-number> \
  --pr <pr-number> \
  --observation <workdir>/obs.json \
  --assessment <workdir>/assessment.json \
  --probe <workdir>/probe-1.json \
  --out <workdir>/sheet.html \
  --json-out <workdir>/assembled.json
```

- `exit 2`（`bounce_to_impl`）→ 人間には出さず、未充足要件や反例を実装側へ差し戻す。
- `exit 77`（`blocked_env`）→ 承認ではなく不足環境を報告する。
- `exit 0`（`ready_for_human`）→ T3 Code で `html_preview` → `html_render` により `sheet.html` を決裁者（人間）へ提示する。
