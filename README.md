# wakame-factory

T3 Code × GitHub 上で動かす、**Assurance-first（判断から逆向きにたどる）** な Software Factory の最小ツールキット。

PRを量産する工場ではなく、**「機械で確かめられることは人間に上げる前に全部確かめ切り、人間には本当に人間しか決められない意思決定（トレードオフ・ポリシー・手触り・不可逆の引き受け）だけを届ける」**ための薄い基盤とスキル群です。

## 設計原則（譲ってはいけない条件）

1. **権限の非対称性**：実装エージェントはマージ・ゲート定義変更・受入条件改変を行わない。
2. **合格条件の先行固定と独立性**：実装より先に約束を固定し、検証側はPR本文ではなく「約束＋`base..head SHA`」から独立に検証する。
3. **証拠の由来と鮮度（SHA固定）**：証拠はAIの作文ではなく、`wf observe` / `wf probe` が対象 `headSha` の隔離 worktree 上で実行・観測した事実。SHAが一致しないカードは `wf card` が機械的に拒否する。
4. **逃げ道としての「確かめていないこと欄」を置かない**：既存テストに無い項目は、検証側がその場でプローブ（property test・並列負荷・headless Chrome CDP等）を書いて `wf probe` で確かめ切る。物理的に環境上実行不能な場合だけ `blocked_env`（exit 77）として分離する。
5. **反例は人間に見せない（`bounce_to_impl`）**：チェックや独立プローブが1件でも失敗したカードは `wf card` が強制的に `bounce_to_impl`（exit 2）へ落とし、再現可能な反例つきで実装へ返す。
6. **今回の仕事が次回の仕事を減らす**：有効だった独立プローブは `promotionCandidates` として恒久テスト昇格候補に残す。

## 構成

- `src/schema.ts` — ポリシー・観測結果・プローブ結果・判断カードの Zod スキーマとハード検証（SHA一致・反例遮断・環境ブロック判定）
- `src/observe.ts` — `base..head` の差分解析（Layer A/B/C 機械判定・保護ゲート変更のdiff抽出・テスト増減・隔離 worktree での `checkCommand` 実行）
- `src/probe.ts` — 隔離 worktree 上で `headSha` 固定の独立プローブを実行し構造化結果を生成
- `src/render.ts` — T3 Code `html_render` 対応の判断カード HTML レンダラー
- `src/cli.ts` / `bin/wf.mjs` — `wf observe` / `wf probe` / `wf card` CLI
- `skills/define-promise/SKILL.md` — 「約束を作る」スキル
- `skills/break-and-verify/SKILL.md` — 「壊し切って確かめ切る」スキル
- `policies/agent-whiteboard.json` — 最初の対象リポジトリ用ポリシー定義

## 使い方

```bash
# 1. base..head の決定論的観測（任意で --run-check）
pnpm wf observe \
  --repo ../agent-whiteboard \
  --base acb3ec3 \
  --head d0ea58b \
  --policy policies/agent-whiteboard.json \
  --out .wf-tmp/obs.json

# 2. headSha 固定の独立プローブ実行（終了コード: 0=pass, 77=blocked_env, その他=fail）
pnpm wf probe \
  --repo ../agent-whiteboard \
  --head d0ea58b \
  --id elbow-prop \
  --title "折れ線ドラッグ不変条件プローブ" \
  --kind adversarial \
  --cmd "node ./my-probe.mjs" \
  --out .wf-tmp/probe-elbow.json

# 3. 観測＋プローブ＋判断入力を機械検証して判断カードHTMLを生成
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
