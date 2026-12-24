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
    version: 1,
    baseSha: obs.baseSha,
    headSha: obs.headSha,
    decision: 'store v2 と UI 更新を main に入れてよいか',
    scope: 'src/server/store.ts, src/web/app.ts',
    reversibility: 'store v2 はデータ形式が変わるため単純 revert 不可',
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
    blockedEnvironmentReasons: [],
    promotionCandidates: ['v1/v2 互換テストを恒久テストへ昇格'],
  };
}

describe('observeDiff + runProbe + validateDecisionCard', () => {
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

  it('executes probes inside a detached worktree pinned to headSha and parses structured JSON', async () => {
    const { dir, headSha } = await makeTempGitRepo();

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
    expect(passProbe.summary).toBe('v=2 confirmed');

    const failProbe = await runProbe({
      repoPath: dir,
      headRef: headSha,
      id: 'p-fail',
      title: 'adversarial break',
      kind: 'adversarial',
      command: `node -e "console.log(JSON.stringify({summary: 'found counterexample', counterexamples: ['case#1: snapback']})); process.exit(1);"`,
    });
    expect(failProbe.status).toBe('fail');
    expect(failProbe.counterexamples).toEqual(['case#1: snapback']);

    const envBlocked = await runProbe({
      repoPath: dir,
      headRef: headSha,
      id: 'p-env',
      title: 'safari check',
      kind: 'browser',
      command: `node -e "console.log(JSON.stringify({summary: 'Safari unavailable on Linux CI'})); process.exit(77);"`,
    });
    expect(envBlocked.status).toBe('blocked_env');
  });

  it('rejects stale SHAs and enforces bounce_to_impl / blocked_env verdicts', async () => {
    const { dir, baseSha, headSha } = await makeTempGitRepo();
    const obs = await observeDiff({ repoPath: dir, baseRef: baseSha, headRef: headSha, policy: TEST_POLICY });
    const card = makeCard(obs);

    // 1. Stale card SHA rejected
    expect(() =>
      validateDecisionCard(obs, { ...card, headSha: baseSha }, []),
    ).toThrow(/SHA mismatch/);

    // 2. Stale probe SHA rejected
    const staleProbe: ProbeRun = {
      version: 1,
      id: 'stale',
      title: 'stale',
      kind: 'adversarial',
      command: 'true',
      headSha: baseSha,
      executedAt: new Date().toISOString(),
      exitCode: 0,
      status: 'pass',
      durationMs: 5,
      summary: 'ok',
      counterexamples: [],
      outputTail: '',
    };
    expect(() => validateDecisionCard(obs, card, [staleProbe])).toThrow(/Stale probe/);

    // 3. Failed probe forces bounce_to_impl
    const failedProbe: ProbeRun = {
      ...staleProbe,
      id: 'bad',
      headSha,
      exitCode: 1,
      status: 'fail',
      summary: 'collinear snapback',
      counterexamples: ['a(0,0)->b(400,0)'],
    };
    const bounced = validateDecisionCard(obs, card, [failedProbe]);
    expect(bounced.verdict).toBe('bounce_to_impl');
    expect(renderDecisionCardHtml(bounced)).toContain('自動差し戻し（bounce_to_impl）');

    // 4. Environment blocked forces blocked_env
    const envProbe: ProbeRun = {
      ...staleProbe,
      id: 'env',
      headSha,
      exitCode: 77,
      status: 'blocked_env',
      summary: 'missing browser',
    };
    const blocked = validateDecisionCard(obs, card, [envProbe]);
    expect(blocked.verdict).toBe('blocked_env');
    expect(renderDecisionCardHtml(blocked)).toContain('環境制約ブロック（blocked_env）');

    // 5. All pass -> ready_for_human + rollbackTriggerRequired
    const okProbe: ProbeRun = { ...staleProbe, id: 'ok', headSha };
    const ready = validateDecisionCard(obs, card, [okProbe]);
    expect(ready.verdict).toBe('ready_for_human');
    expect(ready.rollbackTriggerRequired).toBe(true);
    const html = renderDecisionCardHtml(ready);
    expect(html).toContain('人間が決めること');
    expect(html).toContain('保護ゲート変更の機械検知');
    expect(html).not.toContain('確かめていないこと');
  });

  it('loads the bundled agent-whiteboard policy cleanly', async () => {
    const policy = await loadPolicy(path.resolve('policies/agent-whiteboard.json'));
    expect(policy.name).toBe('agent-whiteboard');
    expect(policy.layers[0]?.irreversible).toBe(true);
  });
});
