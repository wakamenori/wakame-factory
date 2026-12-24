import type { ValidatedDecisionCard } from './schema.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderDecisionCardHtml(validated: ValidatedDecisionCard): string {
  const { verdict, verdictReasons, rollbackTriggerRequired, observation, probes, card } = validated;
  const shortBase = observation.baseSha.slice(0, 7);
  const shortHead = observation.headSha.slice(0, 7);

  const layerClass = observation.irreversibleTouched
    ? 'layer-a'
    : observation.highestLayer.id === 'layer-b'
      ? 'layer-b'
      : 'layer-c';

  const verdictBadge =
    verdict === 'bounce_to_impl'
      ? '<span class="badge fail">反証あり → 実装へ差し戻し</span>'
      : verdict === 'blocked_env'
        ? '<span class="badge warn">環境制約でブロック（承認不可）</span>'
        : '<span class="badge ok">機械検証完了 → 人間判断待ち</span>';

  const bannerHtml =
    verdict === 'bounce_to_impl'
      ? `<div class="banner fail"><strong>自動差し戻し（bounce_to_impl）：</strong>機械検証または独立プローブで失敗が検出されたため、人間の承認対象にしません。<ul>${verdictReasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`
      : verdict === 'blocked_env'
        ? `<div class="banner warn"><strong>環境制約ブロック（blocked_env）：</strong>検証手段が環境上実行できません。人間への「未確認承認」にせず、検証環境を整えてください。<ul>${verdictReasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`
        : '';

  const gateHtml =
    observation.gateChanges.length > 0
      ? `<div class="section">
          <div class="section-label">
            <span>保護ゲート変更の機械検知（要確認）</span>
            <span class="tag warn">${observation.gateChanges.length}ファイル</span>
          </div>
          ${observation.gateChanges
            .map(
              (g) => `<details class="gate-box" open>
                <summary class="mono">${esc(g.path)} (+${g.additions} / -${g.deletions})</summary>
                <pre class="diff">${esc(g.diffSnippet)}</pre>
              </details>`,
            )
            .join('')}
        </div>`
      : '';

  const probesHtml =
    probes.length > 0
      ? `<div class="section">
          <div class="section-label">
            <span>独立プローブ実行結果（SHA固定・実機観測）</span>
            <span class="tag det">${probes.length}本実行</span>
          </div>
          ${probes
            .map(
              (p) => `<div class="probe-box ${p.status}">
                <div class="probe-head">
                  <strong>[${esc(p.kind)}] ${esc(p.title)}</strong>
                  <span class="mono ${p.status}">${p.status.toUpperCase()} (${p.durationMs}ms / exit ${p.exitCode})</span>
                </div>
                <div class="mono cmd">$ ${esc(p.command)}</div>
                <div>${esc(p.summary)}</div>
                ${
                  p.counterexamples.length > 0
                    ? `<ul class="ce-list">${p.counterexamples.map((ce) => `<li class="mono">${esc(ce)}</li>`).join('')}</ul>`
                    : ''
                }
              </div>`,
            )
            .join('')}
        </div>`
      : '';

  const decisionsHtml =
    card.humanDecisions.length > 0
      ? `<div class="decision-box">
          <div class="section-label">
            <span>人間が決めること（トレードオフ・ポリシー・手触り）</span>
            <span class="tag">確認漏れではなく意思決定</span>
          </div>
          ${card.humanDecisions
            .map(
              (d) => `<div class="decision-item">
                <div class="d-head"><span class="badge layer-c">${esc(d.kind)}</span> <strong>${esc(d.question)}</strong></div>
                <div class="d-ctx">${esc(d.context)}</div>
                ${d.defaultPosition ? `<div class="d-def">提案：${esc(d.defaultPosition)}</div>` : ''}
              </div>`,
            )
            .join('')}
        </div>`
      : `<div class="decision-box empty">
          <div class="section-label">
            <span>人間が決めること</span>
            <span class="tag ok">追加の意思決定なし</span>
          </div>
          <div>機械検証で全不変条件を確認済み。ポリシー・トレードオフ上の未決事項はありません。</div>
        </div>`;

  const promoItems = [
    ...card.promotionCandidates,
    ...probes.map((p) => p.promoteToRepoTest).filter((x): x is string => Boolean(x)),
  ];
  const promoHtml =
    promoItems.length > 0
      ? `<div class="section">
          <div class="section-label">
            <span>次回への還元（恒久テスト昇格候補）</span>
            <span class="tag">${promoItems.length}件</span>
          </div>
          <ul class="promo-list">${promoItems.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
        </div>`
      : '';

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Decision Card: ${shortBase}..${shortHead}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    font-family: var(--font-sans, -apple-system, BlinkMacSystemFont, sans-serif);
    color: var(--foreground);
    font-size: 13.5px;
    line-height: 1.55;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius, 10px);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .card-head { display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--border); padding-bottom: 12px; }
  .meta-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid transparent; }
  .badge.layer-a, .badge.fail { background: var(--destructive-surface); color: var(--destructive); border-color: var(--destructive); }
  .badge.layer-b, .badge.warn { background: var(--warning-surface); color: var(--warning); border-color: var(--warning); }
  .badge.layer-c { background: var(--secondary); color: var(--foreground); border-color: var(--border); }
  .badge.ok { background: var(--secondary); color: var(--success); border-color: var(--success); }
  .badge.sha { font-family: var(--font-mono, ui-monospace, monospace); background: var(--code-background); color: var(--muted-foreground); font-weight: 500; }
  h1 { margin: 0; font-size: 15.5px; font-weight: 700; line-height: 1.4; }
  .scope { font-size: 12.5px; color: var(--muted-foreground); display: flex; flex-direction: column; gap: 2px; }
  .scope strong { color: var(--foreground); }
  .banner { border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; border: 1px solid; }
  .banner.fail { background: var(--destructive-surface); border-color: var(--destructive); }
  .banner.warn { background: var(--warning-surface); border-color: var(--warning); }
  .banner ul { margin: 6px 0 0; padding-left: 18px; }
  .section { display: flex; flex-direction: column; gap: 6px; }
  .section-label { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted-foreground); }
  .tag { font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: 4px; background: var(--code-background); color: var(--muted-foreground); text-transform: none; }
  .tag.det { color: var(--info, var(--primary)); }
  .tag.warn { color: var(--warning); }
  .tag.ok { color: var(--success); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 11px; color: var(--muted-foreground); font-weight: 600; white-space: nowrap; }
  .mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: 11.5px; }
  .pass, .ok { color: var(--success); font-weight: 600; }
  .fail { color: var(--destructive); font-weight: 700; }
  .warn, .blocked_env { color: var(--warning); font-weight: 600; }
  .probe-box { background: var(--code-background); border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; display: flex; flex-direction: column; gap: 4px; }
  .probe-box.fail { background: var(--destructive-surface); border-color: var(--destructive); }
  .probe-box.blocked_env { background: var(--warning-surface); border-color: var(--warning); }
  .probe-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .cmd { color: var(--muted-foreground); word-break: break-all; }
  .ce-list { margin: 4px 0 0; padding-left: 18px; }
  .gate-box { background: var(--warning-surface); border: 1px solid var(--warning); border-radius: var(--radius, 8px); padding: 8px 10px; }
  .gate-box summary { cursor: pointer; font-weight: 600; }
  .diff { margin: 8px 0 0; padding: 8px; background: var(--code-background); border-radius: 6px; overflow-x: auto; font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; white-space: pre; }
  .decision-box { background: var(--secondary); border: 1px solid var(--primary); border-radius: var(--radius, 8px); padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .decision-box.empty { border-color: var(--border); }
  .decision-item { display: flex; flex-direction: column; gap: 3px; padding-top: 6px; border-top: 1px solid var(--border); }
  .decision-item:first-of-type { border-top: none; padding-top: 0; }
  .d-ctx { font-size: 12.5px; color: var(--muted-foreground); }
  .d-def { font-size: 12px; color: var(--foreground); }
  .promo-list { margin: 0; padding-left: 18px; font-size: 12.5px; }
  .rollback-box { background: var(--warning-surface); border: 1px solid var(--warning); border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; }
</style>
</head>
<body>
<div class="card">
  <div class="card-head">
    <div class="meta-row">
      <span class="badge ${layerClass}">${esc(observation.highestLayer.label)}</span>
      <span class="badge sha">${shortBase} → ${shortHead}</span>
      ${verdictBadge}
      <span class="badge layer-c">${observation.totals.files} files (+${observation.totals.additions} / -${observation.totals.deletions})</span>
    </div>
    <h1>判断：${esc(card.decision)}</h1>
    <div class="scope">
      <div><strong>範囲：</strong>${esc(card.scope)}</div>
      <div><strong>戻し方：</strong>${esc(card.reversibility)}</div>
      <div><strong>テスト変更：</strong>追加 ${observation.testsSummary.added.length} / 改変 ${observation.testsSummary.modified.length} / 削除 ${observation.testsSummary.deleted.length}</div>
    </div>
  </div>

  ${bannerHtml}

  <div class="section">
    <div class="section-label">
      <span>約束と観測（機械確認できた事実）</span>
      <span class="tag det">決定論的ランナー</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>約束 / 検証項目</th><th>変更前</th><th>変更後 / 観測値</th><th>出所</th></tr>
        </thead>
        <tbody>
          ${
            observation.checkRun
              ? `<tr>
                  <td>リポジトリゲート (<span class="mono">${esc(observation.checkRun.command)}</span>)</td>
                  <td class="mono">—</td>
                  <td class="${observation.checkRun.passed ? 'pass' : 'fail'}">${observation.checkRun.passed ? 'PASS' : `FAIL (exit ${observation.checkRun.exitCode})`} (${observation.checkRun.durationMs}ms)</td>
                  <td class="mono">check</td>
                </tr>`
              : ''
          }
          ${card.claims
            .map(
              (c) => `<tr>
                <td>${esc(c.claim)}</td>
                <td class="mono">${esc(c.before)}</td>
                <td class="${c.status}">${esc(c.after)}</td>
                <td class="mono">${esc(c.source)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
  </div>

  ${gateHtml}
  ${probesHtml}
  ${decisionsHtml}

  ${
    rollbackTriggerRequired && verdict === 'ready_for_human'
      ? `<div class="rollback-box"><strong>危険領域ゲート（承認前に人間の言葉で1行）：</strong>不可逆領域または保護ゲートに触れています。承認時、「どの兆候が出たら切り戻すか」を自分の言葉で1行残してください。</div>`
      : ''
  }

  ${promoHtml}
</div>
</body>
</html>`;
}
