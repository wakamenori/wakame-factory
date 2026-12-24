import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseIssueBody } from '../src/github.ts';
import { loadPolicy, observeDiff } from '../src/observe.ts';
import { runProbe } from '../src/probe.ts';
import { renderShippingSheetHtml } from '../src/render.ts';
import {
  assembleShippingSheet,
  type AssessmentInput,
  type IssueSpec,
  type ObservationReport,
  type Policy,
  type PrMeta,
  type ProbeRun,
} from '../src/schema.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function makeTempGitRepo() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wf-test-repo-'));
  tempDirs.push(dir);
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test User');

  await mkdir(path.join(dir, 'src/server'), { recursive: true });
  await mkdir(path.join(dir, 'src/web'), { recursive: true });
  await mkdir(path.join(dir, 'tests'), { recursive: true });
  await writeFile(path.join(dir, 'src/server/store.ts'), 'export const v = 1;\n');
  await writeFile(path.join(dir, 'src/web/app.ts'), 'export const ui = 1;\n');
  await writeFile(path.join(dir, 'tests/architecture.test.ts'), 'export const rules = 1;\n');
  await writeFile(path.join(dir, 'tests/unit.test.ts'), 'export const t = 1;\n');

  git('add', '.');
  git('commit', '-m', 'base');
  const baseSha = git('rev-parse', 'HEAD');

  await writeFile(path.join(dir, 'src/server/store.ts'), 'export const v = 2;\n');
  await writeFile(path.join(dir, 'src/web/app.ts'), 'export const ui = 2;\n');
  await writeFile(path.join(dir, 'tests/architecture.test.ts'), 'export const rules = 2;\n');
  await writeFile(path.join(dir, 'tests/new.test.ts'), 'export const n = 1;\n');
  git('add', '.');
  git('commit', '-m', 'change');
  const headSha = git('rev-parse', 'HEAD');

  return { dir, baseSha, headSha };
}

const TEST_POLICY: Policy = {
  name: 'test-policy',
  layers: [
    { id: 'layer-a', label: 'Layer A', irreversible: true, patterns: ['^src/server/store\\.ts$'] },
    { id: 'layer-c', label: 'Layer C', irreversible: false, patterns: ['^src/web/'] },
  ],
  gatePatterns: ['^tests/architecture\\.test\\.ts$'],
  testPatterns: ['^tests/'],
};

const SAMPLE_ISSUE_BODY = `## 何がしたいのか（要求）
保存形式を v2 へ上げ、UI からも新形式で迷わず編集できる状態にしたい。

## 要件
- R1: store が v2 形式で読み書きできること
- R2: UI から新形式で編集できること

## 受け入れ条件
- v2 で保存したボードを再読込してもデータが欠損しないこと

## 受け入れるトレードオフ
- v2 保存後のファイルは旧 v1 バイナリでは読めないことを許容する

## 対象外
- v1 からの自動オンライン移行

## 壊れてはいけないこと
- 既存テストとアーキテクチャ境界を破らない`;

function makeIssue(): IssueSpec {
  return {
    number: 42,
    url: 'https://github.com/example/repo/issues/42',
    ...parseIssueBody('v2 store と UI 編集', SAMPLE_ISSUE_BODY),
  };
}

function makeAssessment(obs: ObservationReport): AssessmentInput {
  return {
    version: 3,
    baseSha: obs.baseSha,
    headSha: obs.headSha,
    reversibility: 'store v2 形式の保存ファイルは旧バージョンで読めないため単純 revert 不可',
    requirementResults: [
      { id: 'R1', status: 'met', evidence: 'probe で v=2 の読み書きを確認' },
      { id: 'R2', status: 'met', evidence: 'UI 出力の Before/After を確認' },
    ],
    artifacts: [
      {
        kind: 'before_after_text',
        title: '保存出力の Before / After',
        before: 'version: 1',
        after: 'version: 2',
      },
    ],
    sideEffectChecks: [
      { area: 'store v2 読み書き', before: 'v=1', after: 'v=2 観測済み', status: 'pass', source: 'probe' },
    ],
    humanDecisions: [
      {
        kind: 'irreversibility',
        question: '旧 v1 データとの後方互換を切ってよいか',
        context: 'v2 形式で保存後は旧バイナリで読めない',
        defaultPosition: '移行スクリプト同梱で許容',
      },
    ],
    preexistingBugs: [],
    blockedEnvironmentReasons: [],
    promotionCandidates: ['v1/v2 互換テストを恒久テストへ昇格'],
  };
}

describe('parseIssueBody', () => {
  it('extracts structured goal, R1..Rn requirements, acceptance criteria, tradeoffs, non-goals, and invariants', () => {
    const parsed = parseIssueBody('v2 store と UI 編集', SAMPLE_ISSUE_BODY);
    expect(parsed.goal).toContain('保存形式を v2 へ上げ');
    expect(parsed.requirements).toEqual([
      { id: 'R1', text: 'store が v2 形式で読み書きできること' },
      { id: 'R2', text: 'UI から新形式で編集できること' },
    ]);
    expect(parsed.acceptanceCriteria).toEqual([
      'v2 で保存したボードを再読込してもデータが欠損しないこと',
    ]);
    expect(parsed.acceptedTradeoffs).toEqual([
      'v2 保存後のファイルは旧 v1 バイナリでは読めないことを許容する',
    ]);
    expect(parsed.nonGoals).toEqual(['v1 からの自動オンライン移行']);
    expect(parsed.invariants).toEqual(['既存テストとアーキテクチャ境界を破らない']);
  });

  it('falls back cleanly for rough 1-line issues', () => {
    const parsed = parseIssueBody('割引すると送料無料が外れる', '');
    expect(parsed.goal).toBe('割引すると送料無料が外れる');
    expect(parsed.requirements).toEqual([{ id: 'R1', text: '割引すると送料無料が外れる' }]);
  });
});

describe('observeDiff + runProbe + assembleShippingSheet (v3 4-Question Sheet)', () => {
  it('classifies layers, detects gate file diffs, and summarizes test changes deterministically', async () => {
    const { dir, baseSha, headSha } = await makeTempGitRepo();
    const obs = await observeDiff({
      repoPath: dir,
      baseRef: baseSha,
      headRef: headSha,
      policy: TEST_POLICY,
    });

    expect(obs.baseSha).toBe(baseSha);
    expect(obs.headSha).toBe(headSha);
    expect(obs.highestLayer.id).toBe('layer-a');
    expect(obs.irreversibleTouched).toBe(true);
    expect(obs.gateChanges[0]?.path).toBe('tests/architecture.test.ts');
    expect(obs.testsSummary.added).toEqual(['tests/new.test.ts']);
  });

  it('executes probes in isolated worktrees and parses preexisting scope metadata', async () => {
    const { dir, baseSha, headSha } = await makeTempGitRepo();
    const preexistingProbe = await runProbe({
      repoPath: dir,
      headRef: headSha,
      id: 'p-pre',
      title: 'zoom float drift',
      kind: 'browser',
      findingScope: 'preexisting',
      baseReproRef: baseSha,
      command: `node -e "console.log(JSON.stringify({summary: 'reproduced identically on base', counterexamples: ['zoom 69%']})); process.exit(1);"`,
    });
    expect(preexistingProbe.status).toBe('fail');
    expect(preexistingProbe.findingScope).toBe('preexisting');
    expect(preexistingProbe.baseShaReproduced).toBe(baseSha);
  });

  it('enforces Issue requirement completeness, requirement gaps, SHA match, and preexisting baseSha check', async () => {
    const { dir, baseSha, headSha } = await makeTempGitRepo();
    const obs = await observeDiff({ repoPath: dir, baseRef: baseSha, headRef: headSha, policy: TEST_POLICY });
    const issue = makeIssue();
    const pr: PrMeta = { number: 99, title: 'feat: store v2', baseSha, headSha };
    const assessment = makeAssessment(obs);

    // 1. Missing requirement assessment throws immediately (verifier cannot drop an Issue requirement)
    expect(() =>
      assembleShippingSheet(
        issue,
        pr,
        obs,
        { ...assessment, requirementResults: [assessment.requirementResults[0]!] },
        [],
      ),
    ).toThrow(/Missing assessment for Issue requirement "R2"/);

    // 2. Requirement gap forces bounce_to_impl
    const gapSheet = assembleShippingSheet(
      issue,
      pr,
      obs,
      {
        ...assessment,
        requirementResults: [
          assessment.requirementResults[0]!,
          { id: 'R2', status: 'gap', evidence: 'UI 編集画面が未接続' },
        ],
      },
      [],
    );
    expect(gapSheet.verdict).toBe('bounce_to_impl');
    expect(gapSheet.verdictReasons[0]).toContain('要件未充足 [R2]');

    // 3. Unverified preexisting probe still forces bounce_to_impl
    const unverifiedPre: ProbeRun = {
      version: 1,
      id: 'fake-pre',
      title: 'unverified preexisting',
      kind: 'adversarial',
      command: 'false',
      headSha,
      executedAt: new Date().toISOString(),
      exitCode: 1,
      status: 'fail',
      findingScope: 'preexisting',
      durationMs: 10,
      summary: 'failed',
      counterexamples: ['c1'],
      outputTail: '',
    };
    expect(assembleShippingSheet(issue, pr, obs, assessment, [unverifiedPre]).verdict).toBe(
      'bounce_to_impl',
    );

    // 4. Verified preexisting probe does NOT block ready_for_human and renders all 4 sections
    const verifiedPre: ProbeRun = { ...unverifiedPre, id: 'real-pre', baseShaReproduced: baseSha };
    const ready = assembleShippingSheet(issue, pr, obs, assessment, [verifiedPre]);
    expect(ready.verdict).toBe('ready_for_human');
    expect(ready.rollbackTriggerRequired).toBe(true);

    const html = renderShippingSheetHtml(ready);
    expect(html).toContain('① 何がしたいのか（要求）');
    expect(html).toContain('② どういう要件・条件を設定したか');
    expect(html).toContain('受け入れ条件：');
    expect(html).toContain('受け入れるトレードオフ：');
    expect(html).toContain('③ その要件は実際に満たされているか（達成確認）');
    expect(html).toContain('④ 副作用はないか（影響・退行・可逆性）');
    expect(html).toContain('Issue #42');
    expect(html).toContain('PR #99');
    expect(html).toContain('今回の副作用ではない既存バグ');
  });

  it('loads the bundled agent-whiteboard policy cleanly', async () => {
    const policy = await loadPolicy(path.resolve('policies/agent-whiteboard.json'));
    expect(policy.name).toBe('agent-whiteboard');
    expect(policy.layers[0]?.irreversible).toBe(true);
  });
});
