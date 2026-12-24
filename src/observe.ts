import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ObservationReportSchema,
  PolicySchema,
  type ObservationReport,
  type Policy,
} from './schema.ts';

export const DEFAULT_POLICY: Policy = {
  name: 'default',
  layers: [
    {
      id: 'layer-a',
      label: 'Layer A (Irreversible)',
      irreversible: true,
      description: 'Migrations, database schemas, auth/security, payment/billing.',
      patterns: ['migration', 'schema', 'auth', 'billing', 'payment'],
    },
    {
      id: 'layer-b',
      label: 'Layer B (Semi-Irreversible)',
      irreversible: false,
      description: 'API contracts, CLI, shared core modules.',
      patterns: ['^src/(shared|server|api|cli)/'],
    },
    {
      id: 'layer-c',
      label: 'Layer C (Reversible)',
      irreversible: false,
      description: 'UI, styling, documentation, and local presentation.',
      patterns: ['.*'],
    },
  ],
  gatePatterns: [
    '^\\.github/workflows/',
    '^package\\.json$',
    'architecture\\.test\\.',
    '^tsconfig.*\\.json$',
  ],
  testPatterns: ['^tests/', '\\.test\\.[cm]?[jt]sx?$', '\\.spec\\.[cm]?[jt]sx?$'],
};

export async function loadPolicy(policyPath?: string): Promise<Policy> {
  if (!policyPath) return DEFAULT_POLICY;
  const raw = JSON.parse(await readFile(policyPath, 'utf8')) as unknown;
  return PolicySchema.parse(raw);
}

function git(repoPath: string, args: string[]): string {
  return execFileSync('git', ['-C', repoPath, ...args], {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  }).trim();
}

export function resolveSha(repoPath: string, ref: string): string {
  return git(repoPath, ['rev-parse', '--verify', `${ref}^{commit}`]);
}

function matchesAny(filePath: string, regexes: RegExp[]): boolean {
  return regexes.some((re) => re.test(filePath));
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `... (truncated ${text.length - maxChars} chars)\n${text.slice(-maxChars)}`;
}

export async function withDetachedWorktree<T>(
  repoPath: string,
  headSha: string,
  fn: (worktreeDir: string) => Promise<T>,
): Promise<T> {
  const workDir = await mkdtemp(path.join(os.tmpdir(), 'wf-wt-'));
  const wtDir = path.join(workDir, 'checkout');
  git(repoPath, ['worktree', 'add', '--quiet', '--detach', wtDir, headSha]);
  try {
    // Share node_modules read-only when lockfile matches HEAD so checks run fast without mutating repo
    const repoNodeModules = path.join(repoPath, 'node_modules');
    const wtNodeModules = path.join(wtDir, 'node_modules');
    if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
      const lockDiff = git(repoPath, [
        'diff',
        '--name-only',
        headSha,
        'HEAD',
        '--',
        'pnpm-lock.yaml',
        'package-lock.json',
        'yarn.lock',
      ]);
      if (!lockDiff) {
        await symlink(repoNodeModules, wtNodeModules);
      }
    }
    return await fn(wtDir);
  } finally {
    try {
      git(repoPath, ['worktree', 'remove', '--force', wtDir]);
    } catch {
      // ignore cleanup error if already removed
    }
    await rm(workDir, { recursive: true, force: true });
  }
}

export interface ObserveOptions {
  repoPath: string;
  baseRef: string;
  headRef: string;
  policy?: Policy;
  runCheck?: boolean;
  checkCommandOverride?: string;
}

export async function observeDiff(options: ObserveOptions): Promise<ObservationReport> {
  const repoPath = path.resolve(options.repoPath);
  const policy = options.policy ?? DEFAULT_POLICY;
  const baseSha = resolveSha(repoPath, options.baseRef);
  const headSha = resolveSha(repoPath, options.headRef);

  const layerMatchers = policy.layers.map((layer) => ({
    layer,
    regexes: layer.patterns.map((p) => new RegExp(p)),
  }));
  const gateRegexes = policy.gatePatterns.map((p) => new RegExp(p));
  const testRegexes = policy.testPatterns.map((p) => new RegExp(p));

  const nameStatusRaw = git(repoPath, ['diff', '--name-status', `${baseSha}..${headSha}`]);
  const statusByPath = new Map<string, string>();
  for (const line of nameStatusRaw.split('\n').filter(Boolean)) {
    const parts = line.split('\t');
    const status = parts[0] ?? 'M';
    const filePath = parts[2] ?? parts[1];
    if (filePath) statusByPath.set(filePath, status);
  }

  const numstatRaw = git(repoPath, ['diff', '--numstat', `${baseSha}..${headSha}`]);
  const files: ObservationReport['files'] = [];
  const touchedByLayer: Record<string, string[]> = {};
  for (const layer of policy.layers) touchedByLayer[layer.id] = [];
  touchedByLayer['other'] = [];

  const gateChanges: ObservationReport['gateChanges'] = [];
  const testsSummary = {
    added: [] as string[],
    modified: [] as string[],
    deleted: [] as string[],
  };

  let totalAdditions = 0;
  let totalDeletions = 0;

  for (const line of numstatRaw.split('\n').filter(Boolean)) {
    const [rawAdd, rawDel, ...rest] = line.split('\t');
    const filePath = rest.join('\t');
    if (!filePath) continue;
    const additions = rawAdd === '-' ? 0 : Number(rawAdd) || 0;
    const deletions = rawDel === '-' ? 0 : Number(rawDel) || 0;
    totalAdditions += additions;
    totalDeletions += deletions;

    const status = statusByPath.get(filePath) ?? 'M';
    const isGate = matchesAny(filePath, gateRegexes);
    const isTest = matchesAny(filePath, testRegexes);

    let matchedLayerId = 'other';
    if (!isTest) {
      for (const entry of layerMatchers) {
        if (matchesAny(filePath, entry.regexes)) {
          matchedLayerId = entry.layer.id;
          break;
        }
      }
    }
    (touchedByLayer[matchedLayerId] ??= []).push(filePath);

    files.push({
      path: filePath,
      status,
      additions,
      deletions,
      layerId: matchedLayerId,
      isGate,
      isTest,
    });

    if (isGate) {
      const diffSnippet = truncateText(
        git(repoPath, ['diff', `${baseSha}..${headSha}`, '--', filePath]),
        3000,
      );
      gateChanges.push({ path: filePath, status, additions, deletions, diffSnippet });
    }

    if (isTest) {
      if (status.startsWith('A')) testsSummary.added.push(filePath);
      else if (status.startsWith('D')) testsSummary.deleted.push(filePath);
      else testsSummary.modified.push(filePath);
    }
  }

  let highest = policy.layers[policy.layers.length - 1]!;
  for (const layer of policy.layers) {
    if ((touchedByLayer[layer.id]?.length ?? 0) > 0) {
      highest = layer;
      break;
    }
  }

  const irreversibleTouched = policy.layers.some(
    (layer) => layer.irreversible && (touchedByLayer[layer.id]?.length ?? 0) > 0,
  );

  let checkRun: ObservationReport['checkRun'];
  const checkCmd = options.checkCommandOverride ?? policy.checkCommand;
  if (options.runCheck && checkCmd) {
    checkRun = await withDetachedWorktree(repoPath, headSha, async (wtDir) => {
      const start = Date.now();
      const res = spawnSync(checkCmd, {
        cwd: wtDir,
        shell: true,
        encoding: 'utf8',
        env: { ...process.env, CI: '1' },
        maxBuffer: 20 * 1024 * 1024,
      });
      const durationMs = Date.now() - start;
      const combined = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
      const exitCode = res.status ?? 1;
      return {
        command: checkCmd,
        headSha,
        exitCode,
        passed: exitCode === 0,
        durationMs,
        outputTail: truncateText(combined, 2500),
      };
    });
  }

  return ObservationReportSchema.parse({
    version: 1,
    repoPath,
    policyName: policy.name,
    baseRef: options.baseRef,
    headRef: options.headRef,
    baseSha,
    headSha,
    observedAt: new Date().toISOString(),
    highestLayer: {
      id: highest.id,
      label: highest.label,
      irreversible: highest.irreversible,
    },
    irreversibleTouched,
    totals: {
      files: files.length,
      additions: totalAdditions,
      deletions: totalDeletions,
    },
    touchedByLayer,
    gateChanges,
    testsSummary,
    files,
    checkRun,
  });
}
