# wakame-factory

T3 Code × GitHub 上で動かす、**スキルベース**の Software Factory 最小セット。

1本の常駐 **Orchestrator スレッド（司令塔）** が人間と対話し、GitHub Issue を起点に隔離 worktree で実装を並列実行させ、別モデルの **独立検収スレッド** が実機検証＋4段の **出荷判定書** を作って人間へ返す構成です。

全体設計の詳細は [docs/architecture.md](docs/architecture.md) を参照してください。

## なぜ CLI ではなくスキルだけで始めるのか

- T3 Code の `delegate_task`（親履歴なし・別モデル指定・`isolation: "worktree"`）と `gh` だけで、実装と検収の独立性は低コストに確保できる。
- 最初から独自 CLI や JSON スキーマで縛るより、まずは薄いスキルで実戦を回し、**ログを見直して本当にチートや抜け漏れが2回起きた箇所だけ**を最小スクリプトやリポ側の機械ゲートへ昇格させる（引き算の原則）。

## 構成

- [docs/architecture.md](docs/architecture.md) — 全体設計（射程・情報の置き場・1本オーケストレーター・運用規律・専用UI着手条件）
- [skills/orchestrator/SKILL.md](skills/orchestrator/SKILL.md) — 常駐司令塔（対話起票・競合＆WIP制御・Owner/独立検収の起動・出荷判定書提示）
- [skills/define-promise/SKILL.md](skills/define-promise/SKILL.md) — 対話で「何がしたいのか・要件・受け入れ条件・受け入れるトレードオフ」を固めて GitHub Issue を切る
- [skills/break-and-verify/SKILL.md](skills/break-and-verify/SKILL.md) — 独立検収役（Issue 突合・実機プローブ・Before/After 採取・4段出荷判定書 HTML 生成）

## 使い方（T3 Code）

1. 対象リポジトリ（例：`agent-whiteboard`）で T3 Code スレッドを1本立て、[skills/orchestrator/SKILL.md](skills/orchestrator/SKILL.md) を読ませて司令塔にする。
2. 雑な相談・課題を投げる → 対話で要件を固めて `gh issue create`（`define-promise`）。
3. 司令塔が隔離 worktree の実装 Owner を起動 → PR 作成後に別モデルで独立検収（`break-and-verify`）を起動。
4. 検収を通過した PR だけ、4段の出荷判定書が `html_render` で届く → 人間が GitHub PR で決裁する。
