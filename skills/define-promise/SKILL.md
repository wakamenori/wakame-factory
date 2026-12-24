---
name: define-promise
description: Collaboratively clarify a rough request with the human into ① Goal (何がしたかったか) and ② Requirements (R1..Rn + Non-Goals + Invariants), then file the structured GitHub Issue as the Single Source of Truth.
---

# Define Promise（対話で要求・要件を固め、GitHub Issue を正本として切る）

実装前に人間と対話しながら、**① 何がしたかったのか（要求）** と **② どういう要件を設定するか（要件・対象外・不変条件）** を整理し、GitHub Issue に起票するスキル。

## 原則
- **正本は GitHub Issue**。ここに書いた①②を後段の検収役がそのまま直読みするため、曖昧さや実装手段の混入を避ける。
- **①要求には「どう作るか」を書かない**。達成したい状態・解決したい困りごとを書く。
- **②要件は `R1:`, `R2:` で番号を振る**。後段の `wf sheet` が全要件の達成確認を機械チェックする。
- **確認するのは「不可逆な影響」または「体験が割れる分岐」だけ**。

## 手順
1. 対象リポジトリの `AGENTS.md`（または `policies/<repo>.json`）を読み、Layer A/B/C と既存制約を把握する。
2. 人間の雑な相談から、下書きの Issue 本文（下記フォーマット）を作って提示し、分岐がある点だけ 2〜3 択で聞く。
3. 合意が取れたら `gh issue create` で GitHub Issue を起票し、Issue 番号と URL を返す。

## GitHub Issue テンプレート（`wf sheet` が直読みする正本フォーマット）
```markdown
## 何がしたかったのか（要求）
（どんな困りごとを解決し、どういう状態を達成したいか。実装手段は書かない）

## 要件
- R1: ...
- R2: ...

## 対象外
- ...

## 壊れてはいけないこと
- ...
```
