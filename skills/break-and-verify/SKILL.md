---
name: break-and-verify
description: Independently validate requirements against real Before/After artifacts AND verify invariants against exact base..head SHAs using wf observe/probe/card. Separates introduced regressions (bounce_to_impl) from base-reproduced preexisting bugs (separate issue candidates).
---

# Validate & Verify（要求突合 ＋ 壊し切り）

実装者とは独立した立場から、対象コミット（`baseSha..headSha`）に対して **① Validation（元の要求・要件を満たしているか）** と **② Verification（壊れていないか・退行していないか）** の両輪を実機で確かめ切り、判断カードを生成するスキル。

## 譲ってはいけないルール
1. **PR本文・実装者の言い訳から入らない**：入力は `{Promise（元の要求・要件 R1..Rn・不変条件）, repo, baseRef, headRef, policy}` と実際の差分・実行結果のみ。
2. **「バグハンター」だけで終わらない（Validation 最優先）**：
   - 必ず `originalRequest` と `R1..Rn` を実物と突き合わせ、**要件の漏れ（`gap`）・過剰実装・解釈のズレ** を点検する。
   - UI変更なら `chrome-headless-shell` で **Before / After の実スクリーンショット**、CLI変更なら **Before / After の実出力** を採取し、`artifacts` へ載せる。
   - `gap`（未充足の要件）が1つでもあれば `wf card` が強制的に `bounce_to_impl` にする。
3. **「確かめていないこと」への逃げを禁止する**：
   - 機械で確かめられることは、既存テストに無くてもその場でプローブを書いて `wf probe` で実行する。
   - **macOS ブラウザ実行注意**：`wf probe` が自動設定する `$WF_CHROME_PATH`（`chrome-headless-shell` 優先）を使う。通常 Chrome を使う場合も `--headless=new --no-first-run --no-default-browser-check --use-mock-keychain --disable-default-apps --disable-extensions --disable-sync` を必須とする。
   - 物理的に環境上実行不能な場合だけ `exit 77`（`blocked_env`）で返す。
4. **「今回導入の退行」と「BASE 既存バグ」を切り分ける**：
   - 独立プローブで反例が出たら、**同じプローブを `baseSha` でも実行して確認する**。
   - `headSha` だけで失敗（または今回 Promise の要件未達）→ `findingScope: "introduced"` → **`bounce_to_impl`（人間に見せず実装へ返す）**。
   - `baseSha` でも全く同様に失敗するスコープ外の既存バグ → `--scope preexisting --base-repro <baseSha>` で記録する（今回PRは止めず、別Issue起票候補＝Cの入口としてカード下段へ分離）。
5. **人間に見せるのは「人間しか決められない意思決定」だけ**：
   - `humanDecisions` には `requirement_fit` / `tradeoff` / `policy` / `taste` / `irreversibility` のみを載せる。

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

### 2. Validation（要求・要件突合 ＋ 実物 Before/After 採取）
- `originalRequest` と `R1..Rn` を1つずつ実物に対して確認し、充足（`met` / `partial` / `gap` / `scope_cut`）と過不足を記録する。
- UI なら `$WF_CHROME_PATH` で Before（`baseSha`）と After（`headSha`）のスクリーンショットを撮り、CLI/API なら実コマンド出力を採取する。

### 3. Verification（壊しに行く独立プローブ：`wf probe`）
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
※ `preexisting` 指定は `baseShaReproduced === obs.baseSha` が一致しない限り `wf card` が無効扱い（`bounce_to_impl`）にします。

### 4. 判断カード生成（`wf card`）＆ 提示
`card.json`（`DecisionCardInputSchema` v2 準拠）を作成して検証・描画する：
```bash
wf card \
  --observation <workdir>/obs.json \
  --card <workdir>/card.json \
  --probe <workdir>/probe-1.json \
  --out <workdir>/card.html \
  --json-out <workdir>/validated.json
```
- `exit 2`（`bounce_to_impl`）→ 人間に出さず、未充足要件や反例を実装へ戻す。
- `exit 77`（`blocked_env`）→ 承認ではなく不足環境を報告する。
- `exit 0`（`ready_for_human`）→ T3 Code で `html_preview` → `html_render` により `card.html` を人間へ提示する。
