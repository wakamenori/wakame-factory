# wakame-factory

T3 Code × GitHub 上で動かす、**Validation × Verification 二層構造**の Software Factory 最小ツールキット。

PRを量産する工場でも、単なるバグハンターでもなく、**「① Validation（元の要求・要件を実物で満たしているか）を人間判断の主役に置き、② Verification（壊れていないか・退行していないか）は機械が裏で100%背負い切る」**ための薄い基盤とスキル群です。

## 設計原則（譲ってはいけない条件）

1. **Validation を主役、Verification を門番に分ける**：判断カードの上段には「元の要求原文・要件充足表・Before/After 実物証跡・人間が決めるトレードオフ」を置き、壊れていないことの機械検証（Verification）は通っていれば薄く、落ちたときだけ大きく出す。
2. **要件未充足（`gap`）も退行も同じ重みで自動差し戻し（`bounce_to_impl`）**：要件が1つでも欠けていれば、`pnpm check` が緑でも `wf card` は `exit 2` で差し戻す。
3. **「今回導入の退行」と「BASE 既存バグ」を分離する**：独立プローブで反例が出た場合、`baseSha` でも同一再現するスコープ外の既存バグだけは `--scope preexisting --base-repro <baseSha>` で分離し、今回PRを止めずに「別Issue起票候補（Cの入口）」へ流す（`baseSha` 一致がなければ機械的に拒否）。
4. **証拠の由来と鮮度（SHA固定）＆ 逃げ道ゼロ**：証拠はAIの作文ではなく、`wf observe` / `wf probe` が隔離 worktree 上で対象 `headSha` に対して実測した事実。機械で確かめられるものは `chrome-headless-shell` や並列・property プローブで全部確かめ切る（物理的に不能な場合のみ `blocked_env` / exit 77）。
5. **親リポを汚さない隔離**：worktree で親リポの `node_modules` を symlink 共有しない。ブラウザプローブは `chrome-headless-shell` を優先し、macOS のデフォルトブラウザ確認ダイアログを出さない。
6. **今回の仕事が次回の仕事を減らす**：有効だった独立プローブは `promotionCandidates`、見つかった既存バグは `preexistingBugs` として次回資産へ還流する。

## 構成

- `src/schema.ts` — Policy / Observation / Probe / DecisionCard (v2) の Zod スキーマとハード検証
- `src/observe.ts` — `base..head` の差分解析（Layer判定・ゲート改変diff抽出・テスト増減・隔離 worktree での `checkCommand` 実行）
- `src/probe.ts` — `headSha` 固定の隔離 worktree プローブ実行（`chrome-headless-shell` 自動検出＆環境変数注入）
- `src/render.ts` — T3 Code `html_render` 対応の2層判断カード HTML レンダラー（Before/After 画像・テキスト対応）
- `src/cli.ts` / `bin/wf.mjs` — `wf observe` / `wf probe` / `wf card` CLI
- `skills/define-promise/SKILL.md` — 要求・要件（Validation）と不変条件（Verification）を実装前に固定するスキル
- `skills/break-and-verify/SKILL.md` — 要求突合＋Before/After採取＋壊し切りプローブを行う独立スキル
- `policies/agent-whiteboard.json` — `agent-whiteboard` 用ポリシー定義

## 使い方

```bash
# 1. base..head の決定論的観測
pnpm wf observe \
  --repo ../agent-whiteboard \
  --base <base-sha> \
  --head <head-sha> \
  --policy policies/agent-whiteboard.json \
  --run-check \
  --out .wf-tmp/obs.json

# 2. headSha 固定の独立プローブ実行（0=pass, 77=blocked_env, その他=fail）
pnpm wf probe \
  --repo ../agent-whiteboard \
  --head <head-sha> \
  --id elbow-prop \
  --title "折れ線ドラッグ不変条件プローブ" \
  --kind adversarial \
  --cmd "node ./my-probe.mjs" \
  --out .wf-tmp/probe-elbow.json

# 3. Validation × Verification を機械検証し、判断カード HTML を出力
pnpm wf card \
  --observation .wf-tmp/obs.json \
  --card .wf-tmp/card.json \
  --probe .wf-tmp/probe-elbow.json \
  --out .wf-tmp/card.html
```

## 専用UIを作る条件（今は作らない）

専用Web UIは、以下3条件がすべて揃ってから着工する：
1. 判断カードの項目が2週間以上変わらない
2. 1日の人間判断が約8件を超える
3. ボトルネックが「判断」ではなく「画面移動」であると実測できたとき
