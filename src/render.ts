import type { AssembledShippingSheet } from './schema.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function reqStatusBadge(status: 'met' | 'partial' | 'gap' | 'scope_cut'): string {
  switch (status) {
    case 'met':
      return '<span class="pill ok">満たした</span>';
    case 'partial':
      return '<span class="pill warn">解釈・一部</span>';
    case 'gap':
      return '<span class="pill fail">未充足</span>';
    case 'scope_cut':
      return '<span class="pill muted">対象外</span>';
  }
}

export function renderShippingSheetHtml(sheet: AssembledShippingSheet): string {
  const {
    verdict,
    verdictReasons,
    rollbackTriggerRequired,
    issue,
    pr,
    observation,
    assessment,
    mergedRequirements,
    probes,
    preexistingProbes,
  } = sheet;

  const shortBase = observation.baseSha.slice(0, 7);
  const shortHead = observation.headSha.slice(0, 7);

  const layerClass = observation.irreversibleTouched
    ? 'layer-a'
    : observation.highestLayer.id === 'layer-b'
      ? 'layer-b'
      : 'layer-c';

  const verdictBadge =
    verdict === 'bounce_to_impl'
      ? '<span class="badge fail">差し戻し（未充足または副作用あり）</span>'
      : verdict === 'blocked_env'
        ? '<span class="badge warn">環境制約ブロック（承認不可）</span>'
        : '<span class="badge ok">検収通過 → 出荷決裁待ち</span>';

  const prTitleLine = pr.number
    ? `PR #${pr.number}${pr.title ? `：${esc(pr.title)}` : ''}`
    : `変更 ${shortBase} → ${shortHead}`;

  const issueRef = issue.number
    ? issue.url
      ? `<a href="${esc(issue.url)}">Issue #${issue.number}</a>`
      : `Issue #${issue.number}`
    : 'Issue';

  const bannerHtml =
    verdict === 'bounce_to_impl'
      ? `<div class="banner fail"><strong>自動差し戻し（bounce_to_impl）：</strong>要件の未充足、または今回変更による副作用・反例が検出されたため、人間の出荷決裁へ上げません。<ul>${verdictReasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`
      : verdict === 'blocked_env'
        ? `<div class="banner warn"><strong>環境制約ブロック（blocked_env）：</strong>必要な検証手段がこの環境で実行できません。人間への「未確認承認」にせず、検証環境を整えてください。<ul>${verdictReasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`
        : '';

  const artifactsHtml =
    assessment.artifacts.length > 0
      ? `<div class="sub-block">
          <div class="sub-label">実物の Before / After</div>
          ${assessment.artifacts
            .map((a) => {
              if (a.kind === 'before_after_image') {
                return `<div class="artifact-box">
                  <div class="artifact-title">${esc(a.title)}</div>
                  <div class="ba-grid">
                    <div class="ba-col"><div class="ba-label">Before (${shortBase})</div><img src="${esc(a.before ?? '')}" alt="Before" /></div>
                    <div class="ba-col"><div class="ba-label">After (${shortHead})</div><img src="${esc(a.after)}" alt="After" /></div>
                  </div>
                  ${a.caption ? `<div class="artifact-cap">${esc(a.caption)}</div>` : ''}
                </div>`;
              }
              if (a.kind === 'image') {
                return `<div class="artifact-box">
                  <div class="artifact-title">${esc(a.title)}</div>
                  <img src="${esc(a.after)}" alt="${esc(a.title)}" />
                  ${a.caption ? `<div class="artifact-cap">${esc(a.caption)}</div>` : ''}
                </div>`;
              }
              if (a.kind === 'before_after_text') {
                return `<div class="artifact-box">
                  <div class="artifact-title">${esc(a.title)}</div>
                  <div class="ba-grid">
                    <div class="ba-col"><div class="ba-label">Before (${shortBase})</div><pre class="diff">${esc(a.before ?? '')}</pre></div>
                    <div class="ba-col"><div class="ba-label">After (${shortHead})</div><pre class="diff">${esc(a.after)}</pre></div>
                  </div>
                  ${a.caption ? `<div class="artifact-cap">${esc(a.caption)}</div>` : ''}
                </div>`;
              }
              return `<div class="artifact-box">
                <div class="artifact-title">${esc(a.title)}</div>
                <pre class="diff">${esc(a.after)}</pre>
                ${a.caption ? `<div class="artifact-cap">${esc(a.caption)}</div>` : ''}
              </div>`;
            })
            .join('')}
        </div>`
      : '';

  const gateHtml =
    observation.gateChanges.length > 0
      ? `<div class="sub-block">
          <div class="sub-label warn">保護ゲート変更を検知（${observation.gateChanges.length}ファイル）</div>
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

  const activeProbes = probes.filter((p) => !preexistingProbes.includes(p));
  const sideEffectsGreen = verdict === 'ready_for_human' && observation.gateChanges.length === 0;

  const sideEffectsTable = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>確認した領域</th><th>変更前</th><th>変更後 / 観測値</th><th>出所</th></tr>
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
          ${assessment.sideEffectChecks
            .map(
              (c) => `<tr>
                <td>${esc(c.area)}</td>
                <td class="mono">${esc(c.before)}</td>
                <td class="${c.status}">${esc(c.after)}</td>
                <td class="mono">${esc(c.source)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
    ${activeProbes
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
  `;

  const decisionsHtml =
    assessment.humanDecisions.length > 0
      ? `<div class="decision-box">
          <div class="section-label">
            <span>決裁者が確認・判断する点</span>
            <span class="tag">${assessment.humanDecisions.length}件</span>
          </div>
          ${assessment.humanDecisions
            .map(
              (d) => `<div class="decision-item">
                <div class="d-head"><span class="badge layer-c">${esc(d.kind)}</span> <strong>${esc(d.question)}</strong></div>
                <div class="d-ctx">${esc(d.context)}</div>
                ${d.defaultPosition ? `<div class="d-def">検収所見：${esc(d.defaultPosition)}</div>` : ''}
              </div>`,
            )
            .join('')}
        </div>`
      : '';

  const preexistingItems = [
    ...assessment.preexistingBugs.map((b) => ({
      title: b.suggestedIssueTitle ?? b.title,
      detail: `${b.repro}（BASE ${b.baseSha.slice(0, 7)} で同一再現）`,
    })),
    ...preexistingProbes.map((p) => ({
      title: `[別Issue候補] ${p.title}`,
      detail: `${p.summary}（BASE ${p.baseShaReproduced?.slice(0, 7) ?? shortBase} で同一再現）`,
    })),
  ];

  const preexistingHtml =
    preexistingItems.length > 0
      ? `<div class="preexisting-box">
          <div class="section-label">
            <span>今回の副作用ではない既存バグ（別Issue起票候補）</span>
            <span class="tag">${preexistingItems.length}件</span>
          </div>
          <ul>
            ${preexistingItems.map((item) => `<li><strong>${esc(item.title)}</strong>：${esc(item.detail)}</li>`).join('')}
          </ul>
        </div>`
      : '';

  const promoItems = [
    ...assessment.promotionCandidates,
    ...probes.map((p) => p.promoteToRepoTest).filter((x): x is string => Boolean(x)),
  ];
  const promoHtml =
    promoItems.length > 0
      ? `<div class="sub-block">
          <div class="sub-label">次回への還元（恒久テスト昇格候補）</div>
          <ul class="promo-list">${promoItems.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
        </div>`
      : '';

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>出荷判定書: ${prTitleLine}</title>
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
  a { color: var(--primary); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .sheet {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius, 10px);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head { display: flex; flex-direction: column; gap: 6px; border-bottom: 1px solid var(--border); padding-bottom: 12px; }
  .meta-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid transparent; }
  .badge.layer-a, .badge.fail { background: var(--destructive-surface); color: var(--destructive); border-color: var(--destructive); }
  .badge.layer-b, .badge.warn { background: var(--warning-surface); color: var(--warning); border-color: var(--warning); }
  .badge.layer-c { background: var(--secondary); color: var(--foreground); border-color: var(--border); }
  .badge.ok { background: var(--secondary); color: var(--success); border-color: var(--success); }
  .badge.sha { font-family: var(--font-mono, ui-monospace, monospace); background: var(--code-background); color: var(--muted-foreground); font-weight: 500; }
  h1 { margin: 0; font-size: 15.5px; font-weight: 700; line-height: 1.4; }
  .subtitle { font-size: 12px; color: var(--muted-foreground); }
  .banner { border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; border: 1px solid; }
  .banner.fail { background: var(--destructive-surface); border-color: var(--destructive); }
  .banner.warn { background: var(--warning-surface); border-color: var(--warning); }
  .banner ul { margin: 6px 0 0; padding-left: 18px; }
  .step { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border); }
  .step:first-of-type { border-top: none; padding-top: 0; }
  .step-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .step-title { font-size: 13px; font-weight: 700; color: var(--foreground); }
  .section-label { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11px; font-weight: 700; color: var(--muted-foreground); }
  .tag { font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: 4px; background: var(--code-background); color: var(--muted-foreground); }
  .goal-box { border-left: 3px solid var(--primary); background: var(--secondary); padding: 10px 12px; border-radius: 0 var(--radius, 6px) var(--radius, 6px) 0; white-space: pre-wrap; }
  .req-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
  .non-goals { font-size: 12px; color: var(--muted-foreground); }
  .pill { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
  .pill.ok { background: var(--secondary); color: var(--success); }
  .pill.warn { background: var(--warning-surface); color: var(--warning); }
  .pill.fail { background: var(--destructive-surface); color: var(--destructive); }
  .pill.muted { background: var(--code-background); color: var(--muted-foreground); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 11px; color: var(--muted-foreground); font-weight: 600; white-space: nowrap; }
  .mono { font-family: var(--font-mono, ui-monospace, monospace); font-size: 11.5px; }
  .pass, .ok { color: var(--success); font-weight: 600; }
  .fail { color: var(--destructive); font-weight: 700; }
  .warn, .blocked_env { color: var(--warning); font-weight: 600; }
  .sub-block { display: flex; flex-direction: column; gap: 6px; }
  .sub-label { font-size: 11.5px; font-weight: 700; color: var(--muted-foreground); }
  .artifact-box { background: var(--code-background); border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .artifact-title { font-weight: 600; font-size: 12.5px; }
  .artifact-cap { font-size: 12px; color: var(--muted-foreground); }
  .ba-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
  .ba-col { display: flex; flex-direction: column; gap: 4px; }
  .ba-label { font-size: 11px; font-weight: 600; color: var(--muted-foreground); font-family: var(--font-mono, ui-monospace, monospace); }
  .artifact-box img { max-width: 100%; height: auto; border-radius: 6px; border: 1px solid var(--border); }
  .rev-line { font-size: 12.5px; color: var(--muted-foreground); }
  .rev-line strong { color: var(--foreground); }
  .verify-panel { border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 10px 12px; background: var(--secondary); }
  .verify-panel summary { cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 8px; font-weight: 600; font-size: 12.5px; }
  .verify-body { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .probe-box { background: var(--code-background); border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; display: flex; flex-direction: column; gap: 4px; }
  .probe-box.fail { background: var(--destructive-surface); border-color: var(--destructive); }
  .probe-box.blocked_env { background: var(--warning-surface); border-color: var(--warning); }
  .probe-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .cmd { color: var(--muted-foreground); word-break: break-all; }
  .ce-list, .promo-list, .preexisting-box ul { margin: 4px 0 0; padding-left: 18px; font-size: 12.5px; }
  .gate-box { background: var(--warning-surface); border: 1px solid var(--warning); border-radius: var(--radius, 8px); padding: 8px 10px; }
  .gate-box summary { cursor: pointer; font-weight: 600; }
  .diff { margin: 4px 0 0; padding: 8px; background: var(--card); border: 1px solid var(--border); border-radius: 6px; overflow-x: auto; font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; white-space: pre-wrap; word-break: break-word; }
  .decision-box { background: var(--secondary); border: 1px solid var(--primary); border-radius: var(--radius, 8px); padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .decision-item { display: flex; flex-direction: column; gap: 3px; padding-top: 6px; border-top: 1px solid var(--border); }
  .decision-item:first-of-type { border-top: none; padding-top: 0; }
  .d-ctx { font-size: 12.5px; color: var(--muted-foreground); }
  .d-def { font-size: 12px; color: var(--foreground); }
  .preexisting-box { background: var(--code-background); border: 1px dashed var(--border); border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; }
  .rollback-box { background: var(--warning-surface); border: 1px solid var(--warning); border-radius: var(--radius, 8px); padding: 10px 12px; font-size: 12.5px; }
</style>
</head>
<body>
<div class="sheet">
  <div class="head">
    <div class="meta-row">
      <span class="badge ${layerClass}">${esc(observation.highestLayer.label)}</span>
      <span class="badge sha">${shortBase} → ${shortHead}</span>
      ${verdictBadge}
      <span class="badge layer-c">${observation.totals.files} files (+${observation.totals.additions} / -${observation.totals.deletions})</span>
    </div>
    <h1>出荷判定書 — ${prTitleLine}</h1>
    <div class="subtitle">独立検収役 → 決裁者（PR マージ直前） ｜ 参照元：${issueRef}</div>
  </div>

  ${bannerHtml}

  <div class="step">
    <div class="step-head">
      <div class="step-title">① 何がしたいのか（要求）</div>
      <span class="tag">${issueRef} から直読み</span>
    </div>
    <div class="goal-box">${esc(issue.goal)}</div>
  </div>

  <div class="step">
    <div class="step-head">
      <div class="step-title">② どういう要件・条件を設定したか</div>
      <span class="tag">${issue.requirements.length}要件</span>
    </div>
    <ul class="req-list">
      ${issue.requirements.map((r) => `<li><span class="mono">${esc(r.id)}</span>：${esc(r.text)}</li>`).join('')}
    </ul>
    ${
      issue.acceptanceCriteria.length > 0
        ? `<div class="non-goals"><strong>受け入れ条件：</strong>${issue.acceptanceCriteria.map(esc).join(' ／ ')}</div>`
        : ''
    }
    ${
      issue.acceptedTradeoffs.length > 0
        ? `<div class="non-goals"><strong>受け入れるトレードオフ：</strong>${issue.acceptedTradeoffs.map(esc).join(' ／ ')}</div>`
        : ''
    }
    ${
      issue.nonGoals.length > 0
        ? `<div class="non-goals"><strong>対象外（作らないこと）：</strong>${issue.nonGoals.map(esc).join(' ／ ')}</div>`
        : ''
    }
  </div>

  <div class="step">
    <div class="step-head">
      <div class="step-title">③ その要件は実際に満たされているか（達成確認）</div>
      <span class="tag">${mergedRequirements.filter((r) => r.status === 'met').length} / ${mergedRequirements.length} 充足</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>ID</th><th>判定</th><th>実機での確認根拠・過不足</th></tr>
        </thead>
        <tbody>
          ${mergedRequirements
            .map(
              (r) => `<tr>
                <td class="mono">${esc(r.id)}</td>
                <td>${reqStatusBadge(r.status)}</td>
                <td>${esc(r.evidence)}${r.note ? `<div class="d-ctx">${esc(r.note)}</div>` : ''}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
    ${artifactsHtml}
  </div>

  <div class="step">
    <div class="step-head">
      <div class="step-title">④ 副作用はないか（影響・退行・可逆性）</div>
      <span class="tag">${observation.highestLayer.label}</span>
    </div>
    <div class="rev-line"><strong>戻し方：</strong>${esc(assessment.reversibility)}</div>
    <div class="rev-line"><strong>テスト変更：</strong>追加 ${observation.testsSummary.added.length} ／ 改変 ${observation.testsSummary.modified.length} ／ 削除 ${observation.testsSummary.deleted.length}</div>
    ${gateHtml}
    <details class="verify-panel" ${sideEffectsGreen ? '' : 'open'}>
      <summary>
        <span>既存機能・ゲート・独立プローブの確認結果</span>
        <span class="mono ${sideEffectsGreen ? 'pass' : 'fail'}">${
          sideEffectsGreen
            ? `PASS（退行ゼロ / ゲート無改変 / probe ${activeProbes.length}本通過）`
            : verdict === 'bounce_to_impl'
              ? 'FAIL（副作用・反例あり）'
              : '要確認'
        }</span>
      </summary>
      <div class="verify-body">${sideEffectsTable}</div>
    </details>
    ${preexistingHtml}
    ${promoHtml}
  </div>

  ${decisionsHtml}

  ${
    rollbackTriggerRequired && verdict === 'ready_for_human'
      ? `<div class="rollback-box"><strong>危険領域ゲート（決裁前に1行）：</strong>不可逆領域または保護ゲートに触れています。マージ前に「どの兆候が出たら切り戻すか」を決裁者の言葉で1行残してください。</div>`
      : ''
  }
</div>
</body>
</html>`;
}
