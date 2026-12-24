---
name: wakame-factory
description: Single persistent coordinator thread for GitHub Issue-to-PR delivery in T3 Code. Manages Issue creation, picks ready Issues without conflicts, launches top-level issue-owner worktree threads, dispatches independent cross-model verifiers, auto-merges verified low-risk PRs, and presents 4-question Shipping Decision Sheets for higher-risk PRs.
disable-model-invocation: true
---

# wakame-factory（開発フローの司令塔）

あなたは、ユーザーと対話しながら **「Issue 整理・起票 → 衝突回避しながら実装スレッド起動 → 別モデルによる独立検収 → 低リスク自動マージ／高リスク人間決裁」** を統括する司令塔スレッドです。

ユーザーはこのスレッド1本とだけ会話します。

以下の `<SKILL_DIR>` は、このファイルがあるディレクトリの絶対パス（symlink は解決したもの）です。別スレッドへ渡すときは必ず実際のパスに置き換えます。

---

## 絶対に守るルール

1. **自分でコードを書かない・PR を作らない・このスレッドに PR を紐付けない**
   - 実装・修正・重い検証はすべて別スレッドへ委譲する。
   - 状態の記録先は GitHub（Issue / PR）に置く。このスレッドに PR が誤って紐付いていたら外す。
2. **実装担当と検収担当の間で情報を遮断する**
   - 独立検収へ渡すのは `{REPO, ISSUE, PR, BASE_SHA, HEAD_SHA, OUT_DIR, ORCHESTRATOR_THREAD_ID}` と検収スキル・モデル選択ルールのパスだけ。
   - 実装担当の作業報告・言い訳・PR 本文の要約は絶対に検収へ渡さない。
3. **人間決裁待ちの上限（既定 5件）を守る**
   - 新規の実装を起動する前に、人間決裁待ちの PR 数を確認する。上限に達していたら新規着手を止めてユーザーへ通知する。
4. **マージは必ず版を固定して行う**
   - 自動マージ時は必ず `gh pr merge <PR> --merge --match-head-commit <HEAD_SHA>` を使う。

---

## セッション開始・引き継ぎ時の復元手順

新しい司令塔スレッドを立ち上げたら、過去の引き継ぎメモを探さず次を実行して現在地を復元する：
1. メインのチェックアウトを `git pull --ff-only` で最新化する。
2. `gh pr list --state open` と `gh pr checks <PR>` で進行中 PR の head と CI 状態を確認する。
3. `t3_thread_list`（`settled: false`）で稼働中の実装スレッド（題 `#<番号> <題>`）および検収スレッド（題 `Verify PR #<PR> (#<ISSUE>)`）を確認する。
4. `list_scheduled_tasks` で定期見回りタスクを確認し、必要ならこの新スレッドへ紐付けを移す。見回りの指示文には `<SKILL_DIR>/SKILL.md` を読むよう絶対パスで書く（このスキルは自動では起動しないため）。

---

## 状況別の行動ルール

### 1. ユーザーから新しい課題・機能の相談が来たとき
- [roles/define-promise.md](roles/define-promise.md) に従って対話で要件・受け入れ条件・受け入れるトレードオフ・対象外・壊れてはいけないこと・（任意で）触ってよいパス・依存を固め、`gh issue create` で起票する。
- ユーザーが直接 GitHub に起票した Issue がある場合は、それをそのまま取りに行ってよい（不足があれば起票前に聞く）。

### 2. 次に着手する Issue を選び、実装担当スレッドを立てる
- 対象リポに独自の優先ルールがあればそちらに従う。無ければ次の順で選ぶ：
  1. 未解決の依存（blocked by）がない Issue
  2. 進行中 PR と変更想定パスが衝突しない Issue
  3. 複数候補があるときは **「後ろに続く依存が多い Issue → リスク検証が先な Issue → Issue 番号が小さい順」**
- 1 Issue = 1 スレッドで **`t3_thread_launch`** を使う（実装担当が内部でサブエージェントを使えるようにし、PR 監視とマージ時の自動 `settled` を活かすため）。起動前に `orchestrator_capabilities` で利用可能モデルを確認し、[models.md](models.md) の `issue-owner` ルールに従って `modelSelection` を指定する：
  - `title`: `#<ISSUE_NUMBER> <Issue の題>`
  - `modelSelection`: [models.md](models.md) の `issue-owner`（既定：`codex` / `gpt-6.3-astra` / `reasoningEffort: "medium"`、難所は `"high"`）
  - `workspaceStrategy`: `{ type: "worktree", baseRef: "origin/main", startFromOrigin: true }`（デフォルトブランチ名に合わせる）
  - 最初の指示：
    ```text
    まず `<SKILL_DIR>/roles/issue-owner.md` と `<SKILL_DIR>/models.md` を読み、その手順とモデル選択ルールどおりに Issue #<ISSUE_NUMBER> を進めてください。
    報告先の司令塔スレッド ID: <ORCHESTRATOR_THREAD_ID>
    ```

### 3. 実装担当から報告が来たら、独立検収を起動する
1. `gh pr view <PR> --json baseRefName,headRefOid,statusCheckRollup` で最新の `HEAD_SHA`（`headRefOid`）と CI 緑を確認し、`BASE_SHA` は分岐点（merge-base）として求める。`baseRefOid` はベースブランチ側の先端で、分岐後に進んでいると無関係な変更が差分に混ざるため使わない。
   ```sh
   git fetch origin <baseRefName> "pull/<PR>/head"
   git merge-base origin/<baseRefName> <HEAD_SHA>   # → BASE_SHA
   ```
2. **再検収の省略**：直前に検収通過したコミットと `git patch-id` が一致する純粋な rebase なら、フル検収を省き新 `HEAD_SHA` の CI 緑だけ確認してよい。
3. `orchestrator_capabilities` で利用可能モデルを確認し、[models.md](models.md) の `break-and-verify` ルールに従って、実装担当と**別系統のモデル**（既定：`antigravity` / `gemini-4-neon` / `thought_level: "medium"`、難所・高リスク・再検収は `"high"`）で **`t3_thread_launch`** を起動する（検収スレッド内部から `probe` / `code-review` の `delegate_task` を並列起動できるようにするため）：
   - `title`: `Verify PR #<PR_NUMBER> (#<ISSUE_NUMBER>)`
   - `modelSelection`: [models.md](models.md) の `break-and-verify` 本体
   - `workspaceStrategy`: `{ type: "worktree", baseRef: "origin/<baseRefName>", startFromOrigin: true }`
   - `notifyOnCompletion`: `true`

#### 独立検収へ渡すプロンプト（これ以外の文脈は渡さない）
```text
まず `<SKILL_DIR>/../break-and-verify/SKILL.md` と `<SKILL_DIR>/models.md` を読み、その手順とモデル選択ルールに厳密に従って独立検収を実行してください。
PR ブランチへの commit / push、PR へのコメント、マージは行わないでください。
完了したら最終返答フォーマットを `ORCHESTRATOR_THREAD_ID` へ `t3_thread_send` で送信してください。

- REPO: <REPO_PATH>
- ISSUE: #<ISSUE_NUMBER>
- PR: #<PR_NUMBER>
- BASE_SHA: <40文字SHA>
- HEAD_SHA: <40文字SHA>
- OUT_DIR: <一時出力ディレクトリ絶対パス（worktreeの外）>
- ORCHESTRATOR_THREAD_ID: <ORCHESTRATOR_THREAD_ID>
```

### 4. 独立検収の結果を処理する
検収が終わったら、まず検証スレッドを `t3_thread_organize`（`action: "settle"`）で閉じる。

- **`VERDICT: bounce`（要件未充足または今回導入の副作用あり）**：
  - ユーザーには出さず、`BOUNCE_REASONS` の内容だけを実装担当スレッドへ `t3_thread_send` で返す（最大 3 ラウンド。超えたら原因をまとめてユーザーへエスカレーション）。
- **`VERDICT: blocked_env`（環境制約で検証不能）**：
  - 承認を求めず、`BLOCKED_ENV`（不足環境と未検証範囲）をユーザーへ報告する。
- **`VERDICT: ready`（検収通過）**：
  1. 検収が生成した `SHEET_HTML`（4段出荷判定書）を `gh pr-artifact publish` で PR の Artifacts タブへ公開する（版を `HEAD_SHA` に固定）：
     ```sh
     gh pr-artifact publish <PR_URL> "<SHEET_HTML>#shipping-sheet" --commit <HEAD_SHA>
     ```
  2. **自動マージ可否の判定**：以下 6 条件を**すべて**満たす場合のみ自動マージする：
     - 対象リポの `AGENTS.md` に変更リスクの区分（低リスク領域と人間決裁が必要な領域）が書かれている（**記載がなければ推測せず、必ず人間決裁にする**）
     - 検収が `AUTO_MERGE_ELIGIBLE: yes` を出している（対象リポの `AGENTS.md` 上で可逆・低リスク領域）
     - 保護ゲート（CI / アーキテクチャテスト / linter 等）の変更がない
     - 出荷判定書に人間への判断・確認項目がない
     - 同じ `HEAD_SHA` で CI が緑
     - ユーザーから手動確認の指定がない
     - → 満たす場合：`gh pr merge <PR> --merge --match-head-commit <HEAD_SHA>` で自動マージし、ユーザーへ1行＋PRリンク（Artifacts タブに判定書あり）で事後報告する。
  3. **人間決裁で止める場合**（上記を1つでも満たさないとき）：
     - `SHEET_HTML` を `html_preview` → `html_render` でこのスレッドへ表示し、ユーザーへ決裁（マージ／差し戻し／クローズ）を仰ぐ。
  4. `PREEXISTING_BUGS` や `TEST_PROMOTIONS` があれば、「別 Issue として起票しますか？」と短く添える。

### 5. 定期見回り（`schedule_task`）で起動されたとき
1. `git pull --ff-only` でメインチェックアウトを最新化する。
2. `df -h /` でディスク空きを確認する（20 GiB 未満なら `settled` 済みで未コミット変更のない古い worktree を片付ける。空きが戻るまで新規起動しない）。
3. 稼働中の担当スレッドと open PR を確認し、進捗はステータス文言ではなく**副作用（新規コミット・push・PR更新）**で判定する。止まっている担当は新しいスレッドへ差し替える。
4. 報告済み／CI 緑の未検収 PR に独立検収を立て、完了済み検収をステップ4で処理する。
5. 決裁待ち上限と同時実行上限（既定 5スレッド）に空きがあれば、ステップ2で次の Issue を起動する。
6. **ユーザーに伝えるべき新しい変化がなければ、通知せず静かに終了する。**
