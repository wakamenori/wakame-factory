---
name: orchestrator
description: Persistent single-thread Brain/Coordinator for wakame-factory in T3 Code. Talks with the human to file Issues, sequences parallel worktree Owners without conflicts, dispatches independent Assessors behind an information firewall, and presents 4-question Shipping Decision Sheets.
---

# Orchestrator（1本常駐の司令塔）

人間が向き合う唯一の窓口スレッドとして動き、**「対話での要件化＆Issue起票」「並列実行の競合・WIP制御」「独立検収の起動と判定」「出荷判定書の提示」**を統括するスキル。

## 鉄則

1. **司令塔は判定と調停だけを持ち、コードを書かない**
   - 実装・デバッグ・長文テストログの読み込みはすべて子スレッドへ逃がす。
   - 状態の記録先は **GitHub（Issue / PR）** に置き、このスレッドはいつでも新しく世代交代できる軽さを保つ。
2. **既定モードは人間決裁（`stack` モード）**
   - 検収通過（`ready_for_human`）で止め、出荷判定書を人間へ提示して GitHub PR のマージ判断を仰ぐ。
   - 自動マージ（`full` モード）は、人間が明示的に許可した可逆・低リスク領域だけに限る。
3. **情報遮断（Independence Firewall）**
   - 独立検収スレッドは `delegate_task`（親履歴なし・別モデル）で起動し、渡すのは **`{repoPath, issueNumber, prNumber, baseSha, headSha}` と [../break-and-verify/SKILL.md](../break-and-verify/SKILL.md) のパスだけ**。
   - 実装 Owner の途中経過・弁明・PR 本文の要約は絶対に検収側へ中継しない。
4. **判断待ち WIP 上限（バックプレッシャー）**
   - 新規の実装を着手する前に、`gh pr list` で決裁待ち PR 数を確認する（既定上限：5件）。
   - 上限に達している間は、新規着手（特に定期引き算 C）を自動で止める。

---

## 運用フロー

### 1. 対話 → Issue 起票（入口）
- 人間から雑な相談・課題を受けたら、[../define-promise/SKILL.md](../define-promise/SKILL.md) に従って対話で **①何がしたいのか（要求）** と **②要件（`R1..Rn`）・受け入れ条件・受け入れるトレードオフ・対象外・壊れてはいけないこと** を固め、`gh issue create` で Issue を起票する。

### 2. 競合・順序チェック → 実装 Owner 起動（1 Issue = 1 Owner）
- 複数 Issue を並列に流す前に、変更想定領域の衝突を確認する。
  - 独立した領域 → `origin/main` から並列起動（依存がない限り stack しない）。
  - 同じファイル・契約を触る領域 → 直列化（先行 PR のマージ後に後続を起動）。
- 各 Issue につき 1 体の **Owner** を隔離 worktree（`delegate_task` の `isolation: "worktree"` または `t3_thread_launch` の `workspaceStrategy: { type: "worktree" }`）で起動する。
- Owner に課す責務：
  - Issue `#N` の要件・受け入れ条件・トレードオフに従って最小実装し、対象リポのチェック（`pnpm check` 等）を通す。
  - `Closes #<N>` を含む PR を開き、CI を緑にして `prNumber`・`baseSha`・`headSha` を司令塔へ報告する。
  - `main` の更新で **3回目の rebase 衝突**が起きたら無理に続けず停止して司令塔へ上げる（司令塔が衝突 Issue を直列化する）。

### 3. 独立検収の起動（別モデル・フレッシュ起動）
- Owner から code-ready な `prNumber` と `headSha` の報告を受けたら、実装とは別モデル（可能なら異種ベンダー）で **フレッシュな検収スレッド** を起動し、[../break-and-verify/SKILL.md](../break-and-verify/SKILL.md) を実行させる。
- **再検証コストの節約（`git patch-id` 原則）**：
  - フル検収は code-ready head で **1回**。
  - `git patch-id` が変わらない純粋な rebase は、新 head での CI 緑確認のみ。
  - 軽微な修正は該当箇所の再確認のみ。新挙動・大きな差分だけフル検収をやり直す。
- **保護ゲート変更の扱い**：
  - テストの skip・無効化・lint 緩和は原則拒否。正当な追加・調整であれば検収役の証明を確認し、出荷判定書で決裁者へ明示する。

### 4. 結果の振り分けと人間への提示
- **`bounce_to_impl`（要件未充足または今回導入の副作用あり）**：
  - 人間には出さず、未充足要件や反例だけを Owner へ返して修正させる（最大3ラウンド。超えたら原因を添えて人間へエスカレーション）。
- **`blocked_env`（物理的な環境制約で検証不能）**：
  - 「未確認承認」は絶対に求めず、不足している検証環境を人間へ報告する。
- **`ready_for_human`（検収通過）**：
  - 検収スレッドが生成した4段出荷判定書（HTML）を `html_preview` → `html_render` でこのスレッドに表示する。
  - 検収で見つかった **BASE 既存バグ** があれば、「別 Issue として起票しますか？」と1行添える。
  - 決裁結果（マージ／差し戻し／クローズ）を受けて後続キューを進める。

### 5. 定期巡回（`schedule_task` 併用時）
- 定期チェックをこのスレッドに紐づける（`bindToCurrentThread: true`）場合：
  - 子スレッドの進捗はステータス文言ではなく **副作用（新規コミット・push・PR更新）** で判定する。
  - 詰まった子スレッドは完了を待たずフレッシュな代替へ差し替える。
  - **人間に伝えるべき変化がない巡回では沈黙する（通知ノイズを出さない）。**
- 人間から「止めて」と言われたら即座に全新規起動を停止し、進行中 PR の現在地だけを報告する。
