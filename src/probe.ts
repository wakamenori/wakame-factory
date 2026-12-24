import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { resolveSha, withDetachedWorktree } from './observe.ts';
import { ProbeRunSchema, type ProbeRun } from './schema.ts';

export interface RunProbeOptions {
  repoPath: string;
  headRef: string;
  id: string;
  title: string;
  kind: ProbeRun['kind'];
  command: string;
  promoteToRepoTest?: string;
}

/**
 * Runs an executable verification probe inside a detached worktree pinned to headSha.
 * Exit code conventions:
 *   0  -> pass
 *   77 -> blocked_env (physically unavailable environment, e.g. missing OS/external target)
 *   *  -> fail (counterexample or broken invariant)
 * If stdout contains a JSON object with `{ summary, counterexamples }`, those fields are parsed automatically.
 */
export async function runProbe(options: RunProbeOptions): Promise<ProbeRun> {
  const repoPath = path.resolve(options.repoPath);
  const headSha = resolveSha(repoPath, options.headRef);

  return withDetachedWorktree(repoPath, headSha, async (wtDir) => {
    const start = Date.now();
    const res = spawnSync(options.command, {
      cwd: wtDir,
      shell: true,
      encoding: 'utf8',
      env: { ...process.env, WF_HEAD_SHA: headSha, WF_WORKTREE_DIR: wtDir },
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

    // Try parsing last JSON block from stdout for structured probe summaries
    if (stdout.startsWith('{') && stdout.endsWith('}')) {
      try {
        const parsed = JSON.parse(stdout) as {
          summary?: unknown;
          counterexamples?: unknown;
        };
        if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
          summary = parsed.summary.trim();
        }
        if (Array.isArray(parsed.counterexamples)) {
          counterexamples = parsed.counterexamples.map((c) =>
            typeof c === 'string' ? c : JSON.stringify(c),
          );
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
      durationMs,
      summary,
      counterexamples,
      outputTail: combined.length > 2500 ? combined.slice(-2500) : combined,
      promoteToRepoTest: options.promoteToRepoTest,
    });
  });
}
