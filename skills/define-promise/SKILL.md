---
name: define-promise
description: Collaboratively clarify a rough request with the human into ① Goal (何がしたいのか), ② Requirements (R1..Rn), Acceptance Criteria, Accepted Tradeoffs, Non-Goals, and Invariants, then file the structured GitHub Issue.
---

# Define Promise（対話で要求・要件を固め、GitHub Issue を切る）

実装前に人間と対話しながら、**① 何がしたいのか（要求）** と **② 要件・受け入れ条件・受け入れるトレードオフ・対象外・壊れてはいけないこと** を整理し、GitHub Issue に起票するスキル。

## 原則
- **要求と要件は GitHub Issue に置く**。ここに書いた内容を後段の実装・独立検収がそのまま直読みするため、曖昧さや不要な実装細部の混入を避ける。
- **①要求には「どう作るか」を書かない**。達成したい状態・解決したい困りごとを書く。
- **②要件は `R1:`, `R2:` で番号を振る**。後段の `wf sheet` が全要件の達成確認を機械チェックする。
- **受け入れ条件は「観測して合否が分かれる形」で書く**（「きれいにする」ではなく、具体的な入出力や画面挙動）。
- **受け入れるトレードオフを明文化する**。事前に合意して引き受ける割り切り（例：旧バージョン非互換、簡易実装の割り切り等）を書いておき、検収時の蒸し返しを防ぐ。
- **人間に確認するのは「不可逆な影響」または「体験・トレードオフが割れる分岐」だけ**。

## 手順
1. 対象リポジトリの `AGENTS.md`（または `policies/<repo>.json`）を読み、Layer A/B/C と既存制約を把握する。
2. 人間の雑な相談から、下記フォーマットの Issue 下書きを作って提示し、分岐がある点だけ 2〜3 択で聞く。
3. 合意が取れたら `gh issue create` で GitHub Issue を起票し、Issue 番号と URL を返す。

## GitHub Issue テンプレート（`wf sheet` が直読みするフォーマット）
```markdown
## 何がしたいのか（要求）
（どんな困りごとを解決し、どういう状態を達成したいか。実装手段は書かない）

## 要件
- R1: ...
- R2: ...

## 受け入れ条件
- （観測可能な合否条件・再現例など）

## 受け入れるトレードオフ
- （事前に合意して割り切る点・引き受ける制約）

## 対象外
- ...

## 壊れてはいけないこと
- ...
```
