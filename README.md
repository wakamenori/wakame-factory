# wakame-factory

T3 Code × GitHub 上で動かす、**出荷判定書（Shipping Decision Sheet）起点** の Software Factory 最小ツールキット。

全体設計の詳細は [docs/architecture.md](docs/architecture.md) を参照してください。

## コア構造（情報の置き場分離 × 4段の出荷判定）

- **① 何がしたかったのか（要求）** ＆ **② どういう要件を設定したか（要件・対象外）**：**GitHub Issue** に置く（対話で固めて起票し、`wf sheet` が `gh` で直読みする）。
- **③ 要件は実際に満たされているか（達成確認）**：全要件（`R1..Rn`）の実機判定 ＋ Before/After 実物証跡（スクショ・実出力）。1つでも未充足（`gap`）があれば自動差し戻し（`bounce_to_impl`）。
- **④ 副作用はないか（影響・退行・可逆性）**：`wf observe`（Layer A/B/C・保護ゲート改変diff・隔離 `pnpm check`）＋ `wf probe`（`headSha` 固定の独立プローブ・`chrome-headless-shell` 自動検出）。今回退行だけ差し戻し、BASE既存バグは別Issue候補へ分離。

## コマンド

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

# 3. GitHub Issue(①②) ＋ PR(③) ＋ 実測(④) を統合して出荷判定書 HTML を生成
pnpm wf sheet \
  --repo ../agent-whiteboard \
  --issue <issue-num> \
  --pr <pr-num> \
  --observation .wf-tmp/obs.json \
  --assessment .wf-tmp/assessment.json \
  --probe .wf-tmp/probe-elbow.json \
  --out .wf-tmp/sheet.html
```

## 構成

- `docs/architecture.md` — 全体設計（情報の置き場・不変条件・ローカル×GitHub接続・UI着手条件）
- `src/github.ts` — GitHub Issue（①②）と PR（③）の直読み＆パーサ
- `src/schema.ts` — Policy / Observation / Probe / IssueSpec / Assessment / ShippingSheet の Zod スキーマとハード検証
- `src/observe.ts` / `src/probe.ts` — 隔離 worktree 上での観測・プローブ実行器
- `src/render.ts` — 4段構成の出荷判定書 HTML レンダラー（T3 Code `html_render` 対応）
- `src/cli.ts` / `bin/wf.mjs` — `wf observe` / `wf probe` / `wf sheet`
- `skills/orchestrator/SKILL.md` — 1本常駐の司令塔（対話起票・競合＆WIP制御・Owner/独立検収の束ね）
- `skills/define-promise/SKILL.md` / `skills/break-and-verify/SKILL.md`
- `policies/agent-whiteboard.json`
