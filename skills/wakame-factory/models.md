# モデル選択ルール（models.md）

`wakame-factory` と `break-and-verify` でスレッド・サブエージェントを起動するときの標準モデル選択ルールです。
起動前に `orchestrator_capabilities` で利用可能モデルを確認し、この表に従って `modelSelection`（`t3_thread_launch`）または `target`（`delegate_task`）を指定します。

---

## 基本原則（中心ルール）

1. **モデルごとの役割分担を固定する**
   - **`antigravity / gemini-4-neon`（フロントマン・指揮・まとめ）**：人間との対話、Issue 起票、独立検収の指揮・採否精査、出荷判定書 HTML など**人が読む文章・成果物**を担う。
   - **`codex / gpt-6.3-astra`（実装・深掘り・プローブ・レビュー）**：実装完走、深いコード調査、実地プローブ、およびコードレビューの深掘り視点を担う。
   - **`claudeAgent / claude-opus-5-6`（コードレビュー・バランス視点）**：Astra と組んで必ずコードレビューに入り、仕様・設計・妥当性の視点を提供する。
2. **コードレビューは常に「Astra ＋ Opus」の複数プロバイダ並列にする**
   - `issue-owner` の PR 前レビューでも、`break-and-verify` の内部コードレビューでも、**必ず `codex / gpt-6.3-astra` と `claudeAgent / claude-opus-5-6` の両方を並列起動**する。
3. **採否判断と最終まとめは Neon / Opus の視点で行う**
   - Astra は深掘りに強い一方、起こりにくい局所的・ニッチな指摘まで挙げることがある。指摘の採否は、Issue の要件や現実的な利用条件に照らして **Opus との突き合わせ（`issue-owner`）または本体 Neon の精査（`break-and-verify`）**で決める。
4. **既定の推論レベルは `medium`**
   - 通常タスクはすべて `medium` を基準にし、難所・複雑なバグ・差し戻し（`bounce`）対応のときだけ 1 段上げて `high`（上限 `xhigh`）にする。

---

## ロール別デフォルト割り当て

### トップレベルスレッド（`t3_thread_launch`）

| ロール | `instanceId` | `model` | 既定オプション | 難所・差し戻し時 | 役割・意図 |
|---|---|---|---|---|---|
| **司令塔（`wakame-factory` / `define-promise`）** | `antigravity`（推奨） | `gemini-4-neon` | `thought_level: "medium"` | `high` | ユーザーが起動。対話・要件整理・最終報告のフロントマン |
| **実装担当（`issue-owner`）** | `codex` | `gpt-6.3-astra` | `reasoningEffort: "medium"` | `high` | コードの深掘り・実装・テスト・CI 修正まで完走 |
| **独立検収本体（`break-and-verify`）** | `antigravity` | `gemini-4-neon` | `thought_level: "medium"` | `high` | 実装と別ベンダー。内部サブエージェントを並列指揮し、採否判定・スクショ確認・出荷判定書 HTML 生成を担当 |

### `issue-owner` 内のサブエージェント（`delegate_task`）

| ロール | 起動方針 | `providerInstanceId` / `model` | 既定オプション | 役割・意図 |
|---|---|---|---|---|
| **`research`** | 必要時 | `codex` / `gpt-6.3-astra` | `reasoningEffort: "medium"` | 深いコード読解・原因調査・影響範囲の洗い出し |
| **`worker`** | 必要時 | `inherit-parent`（親と同じ） | 親に準拠 | 切り出された定型作業・テスト追加などの並列補助 |
| **`review`** | **PR 前に必ず複数並列** | ① `codex` / `gpt-6.3-astra`<br>② `claudeAgent` / `claude-opus-5-6` | ① `reasoningEffort: "medium"`<br>② `effort: "medium"` | 2 プロバイダ並列で PR 前の穴を確認。Astra の深掘り指摘は Opus 側の視点と突き合わせて採否を判断し、ニッチな過剰複雑化を避ける |

### `break-and-verify` 内のサブエージェント（`delegate_task`）

本体（`antigravity / gemini-4-neon`）が**必ず複数プロバイダを並列起動**し、各報告を突き合わせて採否を判定する。

| ロール | 起動方針 | `providerInstanceId` / `model` | 既定オプション | 役割・意図 |
|---|---|---|---|---|
| **`probe`** | **必ず起動（複数並列可）** | `codex` / `gpt-6.3-astra` | `reasoningEffort: "medium"` | 境界値・エッジケース・意地悪な入力や操作の深掘りプローブ実行（観点ごとに複数並列も可） |
| **`code-review`** | **必ず複数並列** | ① `codex` / `gpt-6.3-astra`<br>② `claudeAgent` / `claude-opus-5-6` | ① `reasoningEffort: "medium"`<br>② `effort: "medium"` | 2 プロバイダ並列で仕様・設計・コード差分・保護ゲート・退行リスクを批判的にレビュー |

※ `break-and-verify` 本体の Neon は、上記サブエージェントの報告をそのまま鵜呑みにせず、**「Issue の要件や現実的な利用条件に照らして本当に直すべき問題か」**を精査したうえで、実機確認・スクショ目視と合わせて最終判定（`ready` / `bounce` / `blocked_env`）と出荷判定書 HTML をまとめる。

---

## プロバイダ別オプション名対応表

| `instanceId` / `providerInstanceId` | 推論レベルオプション名 | 使用する値 | 備考 |
|---|---|---|---|
| `codex` | `reasoningEffort` | `"medium"`（難所 `"high"`, 上限 `"xhigh"`） | 速度優先にしたいときは `serviceTier: "priority"` を併用可 |
| `claudeAgent` | `effort` | `"medium"`（難所 `"high"`, 上限 `"xhigh"`） | — |
| `antigravity` | `thought_level` | `"medium"`（難所 `"high"`, 上限 `"xhigh"`） | — |

---

## 別ベンダー制約とフォールバック

1. **別ベンダー制約（`break-and-verify` 本体）**
   - 検収本体は必ず実装担当（`issue-owner`）と別ベンダーにする。
   - 実装担当が `codex` なら既定どおり `antigravity / gemini-4-neon` を使う。
   - 万一、実装担当を `antigravity` で動かした場合は、検収本体を `claudeAgent / claude-opus-5-6`（`effort: "medium"`）に切り替え、最終的な人間向け提示の文章は司令塔（Neon）が整える。
2. **起動失敗・利用不可時のフォールバック**
   - `codex` が使えないとき → `claudeAgent / claude-opus-5-6`（`effort: "medium"`）→ `inherit-parent`
   - `antigravity` が使えないとき → `claudeAgent / claude-opus-5-6`（`effort: "medium"`）→ `inherit-parent`
   - `claudeAgent` が使えないとき → `antigravity / gemini-4-neon`（`thought_level: "medium"`）→ `inherit-parent`
   - フォールバックで切り替えた場合は、どのモデルを使ったか報告に 1 行添える。
3. **複数並列レビューの縮退**
   - 複数プロバイダのうち 1 つが利用不可でも、残りの別ベンダーで最低 2 系統（不可なら利用可能な別プロバイダ）を維持し、縮退した旨を報告に明記する。
