# モデル選択ルール（models.md）

`wakame-factory` と `break-and-verify` でスレッド・サブエージェントを起動するときの標準モデル選択ルールです。
起動前に `orchestrator_capabilities` で利用可能モデルを確認し、この表に従って `modelSelection`（`t3_thread_launch`）または `target`（`delegate_task`）を指定します。

## トップレベルスレッド（`t3_thread_launch`）

| ロール | `instanceId` | `model` | 既定オプション | 難所・差し戻し時 | 役割・意図 |
|---|---|---|---|---|---|
| **司令塔（`wakame-factory` / `define-promise`）** | `antigravity`（推奨） | `gemini-4-neon` | `thought_level: "medium"` | `high` | ユーザーが起動。対話・要件整理・最終報告のフロントマン |
| **実装担当（`issue-owner`）** | `codex` | `gpt-6.3-astra` | `reasoningEffort: "medium"` | `high` | コードの深掘り・実装・テスト・CI 修正まで完走 |
| **独立検収本体（`break-and-verify`）** | `antigravity` | `gemini-4-neon` | `thought_level: "medium"` | `high` | 実装と別ベンダー。内部サブエージェントを並列指揮し、採否判定・スクショ確認・出荷判定書 HTML 生成を担当 |

## `issue-owner` 内のサブエージェント（`delegate_task`）

| ロール | 起動方針 | `providerInstanceId` / `model` | 既定オプション | 役割・意図 |
|---|---|---|---|---|
| **`research`** | 必要時 | `codex` / `gpt-6.3-astra` | `reasoningEffort: "medium"` | 深いコード読解・原因調査・影響範囲の洗い出し |
| **`worker`** | 必要時 | `inherit-parent`（親と同じ） | 親に準拠 | 切り出された定型作業・テスト追加などの並列補助 |
| **`review`** | **PR 前に必ず起動** | `codex` / `gpt-6.3-astra` | `reasoningEffort: "medium"` | PR 前の穴を確認。Astra の深掘り指摘は Issue の要件や現実的な利用条件に照らして採否を判断し、ニッチな過剰複雑化を避ける |

## `break-and-verify` 内のサブエージェント（`delegate_task`）

本体（`antigravity / gemini-4-neon`）が **`probe` と `code-review` を並列起動**し、各報告を精査して採否を判定する。

| ロール | 起動方針 | `providerInstanceId` / `model` | 既定オプション | 役割・意図 |
|---|---|---|---|---|
| **`probe`** | **必ず起動（複数並列可）** | `codex` / `gpt-6.3-astra` | `reasoningEffort: "medium"` | 境界値・エッジケース・意地悪な入力や操作の深掘りプローブ実行（観点ごとに複数並列も可） |
| **`code-review`** | **必ず起動** | `codex` / `gpt-6.3-astra` | `reasoningEffort: "medium"` | 仕様・設計・コード差分・保護ゲート・退行リスクを批判的にレビュー |

※ `break-and-verify` 本体の Neon は、上記サブエージェントの報告をそのまま鵜呑みにせず、**「Issue の要件や現実的な利用条件に照らして本当に直すべき問題か」**を精査したうえで、実機確認・スクショ目視と合わせて最終判定（`ready` / `bounce` / `blocked_env`）と出荷判定書 HTML をまとめる。
