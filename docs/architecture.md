# wakame-factory 全体設計（Architecture）

## 1. 目的関数

**将来の変更能力を毀損せず、許容リスクの範囲で、価値ある変更を出荷判断するまでの総仕事量（特に人間の注意力と判断力）を減らす。**

PR件数・自律実行率・トークン消費量・無人マージ率は目的関数に入れない。

---

## 2. 情報の正本（Single Source of Truth）

各情報は本来あるべき1か所にだけ置き、後段の検収役が「何がしたかったのか」を書き写したり作文したりしない。

| 情報 | 正本（Source of Truth） | 書く人 |
|---|---|---|
| **① 何がしたかったのか（要求）** | **GitHub Issue 本文**（`## 何がしたかったのか（要求）`） | 人間（対話で整理して起票。将来は雑な起票やCからの自動起票も可） |
| **② どういう要件を設定したか（要件・対象外）** | **GitHub Issue 本文**（`## 要件` `R1:`..`Rn:` / `## 対象外`） | 人間＋上流整理役（実装前に合意・固定） |
| **③ 何をどう変えたか（差分・版）** | **GitHub PR**（`baseSha..headSha`、Issueへ紐づけ） | 実装役（隔離 worktree） |
| **④ 達成確認・副作用チェックの事実** | **`wf observe` / `wf probe` の実行結果**（`headSha` 固定JSON＋Before/After実物） | 決定論的ランナー ＋ 独立検証役 |
| **⑤ 出荷判定書（人間が見るビュー）** | **①〜④を束ねて描画するだけの View**（独自DBを持たない）。決裁記録は GitHub PR のマージ履歴 | `wf sheet` が自動組立 → 人間が決裁 |

---

## 3. 出荷判定書のポジションと4段構成

- **起動タイミング**：PR が開かれ（または push され）、人間が「マージする／差し戻す／閉じる」を決裁する直前。
- **話し手（スタンス）**：実装者ではなく、**独立した検収・検証役（第三者）**。実装者の売り込み文言は書かない。
- **構成（人間の出荷判断の順番に完全一致させる）**：
  1. **① 何がしたかったのか（要求）** — GitHub Issue から直読み
  2. **② どういう要件を設定したか（要件・対象外）** — GitHub Issue から直読み
  3. **③ その要件は実際に満たされているか（達成確認）** — 要件ごとの実機判定 ＋ 実物 Before/After（スクショ・実出力）
  4. **④ 副作用はないか（影響・退行・可逆性）** — 影響範囲（Layer A/B/C）・戻し方・保護ゲート変更検知・`pnpm check`＆独立プローブ・BASE既存バグの別Issue候補分離

---

## 4. 譲ってはいけない6つの不変条件

1. **正本参照と要件網羅の強制**：`wf sheet` は GitHub Issue の全要件（`R1..Rn`）が判定されていることを機械検査する。1つでも未充足（`gap`）があれば強制 `bounce_to_impl`（exit 2）。
2. **証拠のSHA固定と独立性**：`prMeta`・`observation`・`assessment`・全 `probe` の `headSha` が完全一致しない限り拒否。独立検証役は PR 本文を読まず、Issue（①②）とコード・実機から検証する。
3. **逃げ道としての「確かめていないこと欄」を置かない**：既存テストに無くても、機械で確かめられるものはその場でプローブ（property / 並列 / `chrome-headless-shell` CDP）を書いて確かめ切る。物理的に環境不能な場合のみ `blocked_env`（exit 77）。
4. **今回導入の副作用と BASE 既存バグの分離**：失敗プローブが `preexisting` として許容されるのは、`observation.baseSha` と一致する `baseShaReproduced` がある場合のみ。それ以外は強制 `bounce_to_impl`。既存バグは PR を止めず別 Issue 候補（C の入口）へ分離する。
5. **隔離と権限境界**：worktree で親リポの `node_modules` を symlink 共有しない。ブラウザは `chrome-headless-shell` を優先し macOS ダイアログを出さない。本番運用では GitHub Ruleset（main保護）＋実装用トークン分離でマージ権限を外す。
6. **次回への還元（C）**：有効な独立プローブは恒久テスト昇格候補へ、BASE既存バグや満期フラグは新規 Issue 候補へ流す（人間の判断待ち WIP 上限つき）。

---

## 5. ライフサイクル全体図（A・B・C の接続）

```text
[Step 1: 要件化]  人間との対話（define-promise）
                    └─ ①要求・②要件(R1..Rn)・対象外・不変条件を GitHub Issue として起票
                         ↓
[Step 2: 実装]    人間 or 実装エージェント（隔離 worktree）
                    └─ Issue に紐づく Draft PR を作成（ゲート・要件の変更不可）
                         ↓
[Step 3: 独立検収] PRイベント / 定期ポーリング / 手動起動で別スレッド起動（break-and-verify）
                    └─ wf observe（Layer・ゲート・check）
                    └─ wf probe（実物Before/After採取・壊し切りプローブ）
                    └─ wf sheet（GitHub Issue①② ＋ PR③ ＋ 実測④ を統合検証）
                       ├─ 要件未充足(gap) / 今回退行 → bounce_to_impl（人間に出さず実装へ差し戻し）
                       ├─ 環境制約で検証不能          → blocked_env（承認させない）
                       └─ 通過（ready_for_human）↓
[Step 4: 出荷決裁] T3 Code 上で出荷判定書（html_render）を人間が確認
                    └─ GitHub PR で [マージ（SHA固定） / 差し戻し / クローズ] を決裁
                         ↓
[Step 5: 還流(C)] BASE既存バグを新規Issue化 ／ 有効プローブを恒久テストへ昇格 ／ 満期廃止
```

---

## 6. GitHub ↔ ローカルマシン（T3 Code）の接続方式

ローカルマシン（Mac）と GitHub の接続は、自前サーバーを立てず T3 Code の `schedule_task` で行う：

- **初期（Phase 1）**：手動起動、または `schedule_task` の **`interval` ポーリング**（数分おきに `gh` で未処理 Issue / PR を拾う。Mac スリープ復帰後の取りこぼしがなく、GitHub 側の設定ゼロ）。
- **即応化（Phase 2）**：T3 Connect の **`webhook` トリガー**（`x-hub-signature-256` 署名検証＋フィルタ＋重複排除）を GitHub へ登録し、PR 作成・push から即時起動。ポーリングはスリープ取りこぼし保険＆定期還流（C）として併用。

---

## 7. 責務分担と専用UIを作る条件

- **GitHub**：正本ストア（Issue / PR / Ruleset / CI / 決裁履歴 / Webhook）
- **T3 Code**：起動・隔離 worktree・異種モデル委譲・受信箱（サイドバー `pin`/`settle`）・`html_render`
- **対象リポジトリ**：Layer A/B/C 定義・保護ゲート・恒久テスト（`pnpm check` 等）
- **`wakame-factory`**：`wf observe` / `wf probe` / `wf sheet` ＋ 薄いスキル群

**専用 Web UI は今は作らない。** 以下3条件がすべて揃ったときだけ「出荷判定書を連続で裁いて SHA 固定マージする」専用 Inbox UI を作る：
1. 出荷判定書の項目が2週間以上安定している
2. 1日の人間決裁が約8件を超える
3. 時間を食っているのが判断ではなく**画面移動**だと実測できたとき
