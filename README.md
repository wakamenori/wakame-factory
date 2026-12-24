# wakame-factory

T3 Code × GitHub 上で動かす、スキルベースのソフトウェア開発オーケストレーションキット。

1本の常駐 **司令塔スレッド（`orchestrator`）** がユーザーと対話し、GitHub Issue の起票から、隔離 worktree での実装、別モデルによる独立検収、4段の出荷判定書（`html_render`）提示までを束ねます。

全体設計は [docs/architecture.md](docs/architecture.md) を参照してください。

## 構成（依存ゼロ・Markdown のみ）

- [skills/orchestrator/SKILL.md](skills/orchestrator/SKILL.md) — 常駐の司令塔（対話起票・衝突回避・実装担当と独立検収の起動・出荷判定書提示）
- [skills/define-promise/SKILL.md](skills/define-promise/SKILL.md) — 対話で「何がしたいのか・要件・受け入れ条件・受け入れるトレードオフ・対象外・壊れてはいけないこと」を固めて GitHub Issue を起票
- [skills/break-and-verify/SKILL.md](skills/break-and-verify/SKILL.md) — PR マージ直前の独立検収（Issue 直読み・隔離実機検証・Before/After 採取・4段出荷判定書 HTML 生成）
- [docs/architecture.md](docs/architecture.md) — 全体設計・運用ルール・拡張方針

## 使い方（T3 Code）

1. 対象リポジトリで T3 Code スレッドを1本立て、[skills/orchestrator/SKILL.md](skills/orchestrator/SKILL.md) を読ませて司令塔にする。
2. やりたいことや困りごとを雑に伝える → 対話で要件を固めて GitHub Issue を起票する。
3. 司令塔が隔離 worktree の実装担当を起動し、PR 作成後に別モデルで独立検収を実行する。
4. 検収を通過した PR だけ、4段の出荷判定書（①何がしたいのか → ②要件・条件 → ③満たされているか＋実物 Before/After → ④副作用はないか）が表示されるので、GitHub PR でマージを決裁する。
