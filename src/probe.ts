import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveSha, withDetachedWorktree } from './observe.ts';
import { ProbeRunSchema, type ProbeRun } from './schema.ts';

/**
 * Prefer chrome-headless-shell over system Google Chrome.app so macOS never pops up
 * "change default web browser" dialogs or Dock icons during automated probes.
 */
export function findHeadlessBrowser(): string | undefined {
  if (process.env.WF_CHROME_PATH && existsSync(process.env.WF_CHROME_PATH)) {
    return process.env.WF_CHROME_PATH;
  }
  const home = os.homedir();
  const playwrightRoot = path.join(home, 'Library', 'Caches', 'ms-playwright');
  if (existsSync(playwrightRoot)) {
    const dirs = readdirSync(playwrightRoot)
      .filter((d) => d.startsWith('chromium_headless_shell-'))
      .sort()
      .reverse();
    for (const dir of dirs) {
      for (const arch of [
        'chrome-headless-shell-mac-arm64',
        'chrome-headless-shell-mac-x64',
        'chrome-linux',
      ]) {
        const bin = path.join(playwrightRoot, dir, arch, 'chrome-headless-shell');
        if (existsSync(bin)) return bin;
      }
    }
  }
  return undefined;
}

export interface RunProbeOptions {
  repoPath: string;
  headRef: string;
  id: string;
  title: string;
  kind: ProbeRun['kind'];
  command: string;
  findingScope?: ProbeRun['findingScope'];
  baseReproRef?: string;
  promoteToRepoTest?: string;
}

/**
 * Runs an executable verification probe inside a detached worktree pinned to headSha.
 * Exit code conventions:
 *   0  -> pass
 *   77 -> blocked_env (physically unavailable environment, e.g. missing OS/external target)
 *   *  -> fail (counterexample or broken invariant)
 * If stdout contains a JSON object with `{ summary, counterexamples, findingScope, baseShaReproduced }`,
 * those fields are parsed automatically.
 */
export async function runProbe(options: RunProbeOptions): Promise<ProbeRun> {
  const repoPath = path.resolve(options.repoPath);
  const headSha = resolveSha(repoPath, options.headRef);
  const explicitBaseSha = options.baseReproRef
    ? resolveSha(repoPath, options.baseReproRef)
    : undefined;

  return withDetachedWorktree(repoPath, headSha, async (wtDir) => {
    const start = Date.now();
    const headlessBin = findHeadlessBrowser();
    const res = spawnSync(options.command, {
      cwd: wtDir,
      shell: true,
      encoding: 'utf8',
      env: {
        ...process.env,
        WF_HEAD_SHA: headSha,
        WF_WORKTREE_DIR: wtDir,
        ...(headlessBin ? { WF_CHROME_PATH: headlessBin, WB_CHROME_PATH: headlessBin } : {}),
      },
      maxBuffer: 20 * 1024 * 1024,
    });
    const durationMs = Date.now() - start;
    const exitCode = res.status ?? 1;
    const stdout = (res.stdout ?? '').trim();
    const stderr = (res.stderr ?? '').trim();
    const combined = [stdout, stderr].filter(Boolean).join('\n');

    let summary =
      exitCode === 0
        ? `Passed in ${durationMs}ms`
        : exitCode === 77
          ? 'Blocked by environment constraint (exit 77)'
          : `Failed with exit code ${exitCode}`;
    let counterexamples: string[] = [];
    let findingScope: ProbeRun['findingScope'] = options.findingScope ?? 'introduced';
    let baseShaReproduced: string | undefined = explicitBaseSha;

    if (stdout.startsWith('{') && stdout.endsWith('}')) {
      try {
        const parsed = JSON.parse(stdout) as {
          summary?: unknown;
          counterexamples?: unknown;
          findingScope?: unknown;
          baseShaReproduced?: unknown;
        };
        if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
          summary = parsed.summary.trim();
        }
        if (Array.isArray(parsed.counterexamples)) {
          counterexamples = parsed.counterexamples.map((c) =>
            typeof c === 'string' ? c : JSON.stringify(c),
          );
        }
        if (parsed.findingScope === 'introduced' || parsed.findingScope === 'preexisting') {
          findingScope = parsed.findingScope;
        }
        if (typeof parsed.baseShaReproduced === 'string' && /^[0-9a-f]{40}$/.test(parsed.baseShaReproduced)) {
          baseShaReproduced = parsed.baseShaReproduced;
        }
      } catch {
        // plain-text stdout is fine
      }
    }

    const status: ProbeRun['status'] =
      exitCode === 0 ? 'pass' : exitCode === 77 ? 'blocked_env' : 'fail';

    return ProbeRunSchema.parse({
      version: 1,
      id: options.id,
      title: options.title,
      kind: options.kind,
      command: options.command,
      headSha,
      executedAt: new Date().toISOString(),
      exitCode,
      status,
      findingScope,
      baseShaReproduced,
      durationMs,
      summary,
      counterexamples,
      outputTail: combined.length > 2500 ? combined.slice(-2500) : combined,
      promoteToRepoTest: options.promoteToRepoTest,
    });
  });
}
