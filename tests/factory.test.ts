import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPolicy, observeDiff } from '../src/observe.ts';
import { runProbe } from '../src/probe.ts';
import { renderDecisionCardHtml } from '../src/render.ts';
import {
  validateDecisionCard,
  type DecisionCardInput,
  type ObservationReport,
  type Policy,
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

function makeCard(obs: ObservationReport): DecisionCardInput {
  return {
    version: 2,
    baseSha: obs.baseSha,
    headSha: obs.headSha,
    decision: 'store v2 と UI 更新を main に入れてよいか',
    originalRequest: '保存形式を v2 に上げて、UI からも新形式で編集できるようにしたい',
    scope: 'src/server/store.ts, src/web/app.ts',
    reversibility: 'store v2 はデータ形式が変わるため単純 revert 不可',
    requirements: [
      {
        id: 'R1',
        requirement: 'store が v2 形式で読み書きできること',
        status: 'met',
        evidence: 'probe で v=2 の保存・読み込みを確認',
      },
      {
        id: 'R2',
        requirement: 'UI から新形式で編集できること',
        status: 'met',
        evidence: 'UI 出力の Before/After を確認',
      },
    ],
    artifacts: [
      {
        kind: 'before_after_text',
        title: '保存出力の Before / After',
        before: 'version: 1',
        after: 'version: 2',
      },
    ],
    claims: [
      { claim: 'store v2 読み書き', before: 'v=1', after: 'v=2 観測済み', status: 'pass', source: 'probe' },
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

describe('observeDiff + runProbe + validateDecisionCard (v2 Validation x Verification)', () => {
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
    expect(obs.gateChanges).toHaveLength(1);
    expect(obs.gateChanges[0]?.path).toBe('tests/architecture.test.ts');
    expect(obs.gateChanges[0]?.diffSnippet).toContain('+export const rules = 2;');
    expect(obs.testsSummary.added).toEqual(['tests/new.test.ts']);
    expect(obs.testsSummary.modified).toEqual(['tests/architecture.test.ts']);
  });

  it('executes probes in isolated worktrees and parses preexisting scope metadata', async () => {
    const { dir, baseSha, headSha } = await makeTempGitRepo();

    const passProbe = await runProbe({
      repoPath: dir,
      headRef: headSha,
      id: 'p-pass',
      title: 'version check',
      kind: 'contract',
      command: `node -e "const fs=require('fs'); const s=fs.readFileSync('src/server/store.ts','utf8'); console.log(JSON.stringify({summary: s.includes('v = 2') ? 'v=2 confirmed' : 'mismatch'}));"`,
    });
    expect(passProbe.status).toBe('pass');
    expect(passProbe.headSha).toBe(headSha);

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

  it('enforces requirement gaps, stale SHAs, and strict baseSha verification for preexisting bugs', async () => {
    const { dir, baseSha, headSha } = await makeTempGitRepo();
    const obs = await observeDiff({ repoPath: dir, baseRef: baseSha, headRef: headSha, policy: TEST_POLICY });
    const card = makeCard(obs);

    // 1. Requirement gap forces bounce_to_impl even when verification is green
    const gapCard: DecisionCardInput = {
      ...card,
      requirements: [
        ...card.requirements,
        { id: 'R3', requirement: 'Export button works', status: 'gap', evidence: 'Button not implemented' },
      ],
    };
    const gapResult = validateDecisionCard(obs, gapCard, []);
    expect(gapResult.verdict).toBe('bounce_to_impl');
    expect(gapResult.verdictReasons[0]).toContain('Requirement gap [R3]');

    // 2. Claiming preexisting WITHOUT baseSha reproduction still forces bounce_to_impl
    const unverifiedPreexisting: ProbeRun = {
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
    expect(validateDecisionCard(obs, card, [unverifiedPreexisting]).verdict).toBe('bounce_to_impl');

    // 3. Verified preexisting bug (baseShaReproduced === obs.baseSha) does NOT block ready_for_human
    const verifiedPreexisting: ProbeRun = {
      ...unverifiedPreexisting,
      id: 'real-pre',
      baseShaReproduced: baseSha,
      summary: 'fails identically on base',
    };
    const ready = validateDecisionCard(obs, card, [verifiedPreexisting]);
    expect(ready.verdict).toBe('ready_for_human');
    expect(ready.preexistingProbes).toHaveLength(1);
    expect(ready.rollbackTriggerRequired).toBe(true);

    const html = renderDecisionCardHtml(ready);
    expect(html).toContain('【Validation】要求・要件との突き合わせ');
    expect(html).toContain('実物証跡（Before / After）');
    expect(html).toContain('BASE から存在する既存バグ');
    expect(html).not.toContain('確かめていないこと');

    // 4. Stale SHA rejected
    expect(() => validateDecisionCard(obs, { ...card, headSha: baseSha }, [])).toThrow(/SHA mismatch/);
  });

  it('loads the bundled agent-whiteboard policy cleanly', async () => {
    const policy = await loadPolicy(path.resolve('policies/agent-whiteboard.json'));
    expect(policy.name).toBe('agent-whiteboard');
    expect(policy.layers[0]?.irreversible).toBe(true);
  });
});
