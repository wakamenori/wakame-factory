import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fetchIssueSpec, fetchPrMeta } from './github.ts';
import { loadPolicy, observeDiff } from './observe.ts';
import { runProbe } from './probe.ts';
import { renderShippingSheetHtml } from './render.ts';
import {
  AssessmentInputSchema,
  IssueSpecSchema,
  ObservationReportSchema,
  PrMetaSchema,
  ProbeRunSchema,
  assembleShippingSheet,
  type ProbeRun,
} from './schema.ts';

async function writeText(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
  await writeFile(filePath, content, 'utf8');
}

function usage(): string {
  return `wakame-factory (wf) — Shipping Decision Sheet & Verification Runner

Commands:
  wf observe --repo <path> --base <ref> --head <ref> [--policy <json>] [--run-check] [--out <json>]
  wf probe   --repo <path> --head <ref> --id <id> --title <title> --kind <kind> --cmd <shell> [--scope introduced|preexisting] [--base-repro <ref>] [--promote <note>] [--out <json>]
  wf sheet   --observation <obs.json> --assessment <assessment.json> (--issue <num> --repo <path> | --issue-file <json>) [--pr <num>] [--probe <probe.json> ...] [--out <sheet.html>] [--json-out <assembled.json>]

Probe kinds: adversarial | browser | concurrency | compat | benchmark | contract`;
}

async function cmdObserve(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      repo: { type: 'string' },
      base: { type: 'string' },
      head: { type: 'string', default: 'HEAD' },
      policy: { type: 'string' },
      'run-check': { type: 'boolean', default: false },
      'check-cmd': { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (!values.repo || !values.base) {
    throw new Error('wf observe requires --repo <path> and --base <ref>');
  }
  const policy = await loadPolicy(values.policy);
  const report = await observeDiff({
    repoPath: values.repo,
    baseRef: values.base,
    headRef: values.head ?? 'HEAD',
    policy,
    runCheck: values['run-check'],
    checkCommandOverride: values['check-cmd'],
  });
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (values.out) {
    await writeText(values.out, json);
  } else {
    process.stdout.write(json);
  }
}

async function cmdProbe(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      repo: { type: 'string' },
      head: { type: 'string', default: 'HEAD' },
      id: { type: 'string' },
      title: { type: 'string' },
      kind: { type: 'string', default: 'adversarial' },
      cmd: { type: 'string' },
      scope: { type: 'string' },
      'base-repro': { type: 'string' },
      promote: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (!values.repo || !values.id || !values.title || !values.cmd) {
    throw new Error('wf probe requires --repo, --id, --title, and --cmd');
  }
  const probe = await runProbe({
    repoPath: values.repo,
    headRef: values.head ?? 'HEAD',
    id: values.id,
    title: values.title,
    kind: values.kind as ProbeRun['kind'],
    command: values.cmd,
    findingScope:
      values.scope === 'preexisting' || values.scope === 'introduced' ? values.scope : undefined,
    baseReproRef: values['base-repro'],
    promoteToRepoTest: values.promote,
  });
  const json = `${JSON.stringify(probe, null, 2)}\n`;
  if (values.out) {
    await writeText(values.out, json);
  } else {
    process.stdout.write(json);
  }
  if (probe.status === 'fail' && probe.findingScope !== 'preexisting') process.exitCode = 1;
  if (probe.status === 'blocked_env') process.exitCode = 77;
}

async function cmdSheet(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      observation: { type: 'string' },
      assessment: { type: 'string' },
      repo: { type: 'string' },
      issue: { type: 'string' },
      'issue-file': { type: 'string' },
      pr: { type: 'string' },
      probe: { type: 'string', multiple: true },
      out: { type: 'string' },
      'json-out': { type: 'string' },
    },
  });
  if (!values.observation || !values.assessment) {
    throw new Error('wf sheet requires --observation <obs.json> and --assessment <assessment.json>');
  }
  if (!values.issue && !values['issue-file']) {
    throw new Error('wf sheet requires either --issue <num> (with --repo) or --issue-file <json>');
  }

  const obs = ObservationReportSchema.parse(
    JSON.parse(await readFile(values.observation, 'utf8')) as unknown,
  );
  const assessment = AssessmentInputSchema.parse(
    JSON.parse(await readFile(values.assessment, 'utf8')) as unknown,
  );

  const repoPath = values.repo ? path.resolve(values.repo) : obs.repoPath;
  const issue = values['issue-file']
    ? IssueSpecSchema.parse(JSON.parse(await readFile(values['issue-file'], 'utf8')) as unknown)
    : fetchIssueSpec(repoPath, Number(values.issue));

  const pr = values.pr
    ? fetchPrMeta(repoPath, Number(values.pr))
    : PrMetaSchema.parse({ baseSha: obs.baseSha, headSha: obs.headSha });

  const probes: ProbeRun[] = [];
  for (const probePath of values.probe ?? []) {
    probes.push(ProbeRunSchema.parse(JSON.parse(await readFile(probePath, 'utf8')) as unknown));
  }

  const assembled = assembleShippingSheet(issue, pr, obs, assessment, probes);
  const html = renderShippingSheetHtml(assembled);

  if (values['json-out']) {
    await writeText(values['json-out'], `${JSON.stringify(assembled, null, 2)}\n`);
  }
  if (values.out) {
    await writeText(values.out, html);
  } else {
    process.stdout.write(html);
  }

  if (assembled.verdict === 'bounce_to_impl') process.exitCode = 2;
  if (assembled.verdict === 'blocked_env') process.exitCode = 77;
}

async function main() {
  const [sub, ...rest] = process.argv.slice(2);
  if (!sub || sub === '-h' || sub === '--help') {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (sub === 'observe') return cmdObserve(rest);
  if (sub === 'probe') return cmdProbe(rest);
  if (sub === 'sheet') return cmdSheet(rest);
  throw new Error(`Unknown command: ${sub}\n\n${usage()}`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
