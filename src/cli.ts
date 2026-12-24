import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadPolicy, observeDiff } from './observe.ts';
import { runProbe } from './probe.ts';
import { renderDecisionCardHtml } from './render.ts';
import {
  DecisionCardInputSchema,
  ObservationReportSchema,
  ProbeRunSchema,
  validateDecisionCard,
  type ProbeRun,
} from './schema.ts';

async function writeText(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
  await writeFile(filePath, content, 'utf8');
}

function usage(): string {
  return `wakame-factory (wf) — Validation & Verification runner

Commands:
  wf observe --repo <path> --base <ref> --head <ref> [--policy <json>] [--run-check] [--out <json>]
  wf probe   --repo <path> --head <ref> --id <id> --title <title> --kind <kind> --cmd <shell> [--scope introduced|preexisting] [--base-repro <ref>] [--promote <note>] [--out <json>]
  wf card    --observation <obs.json> --card <card.json> [--probe <probe.json> ...] [--out <card.html>] [--json-out <validated.json>]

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

async function cmdCard(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      observation: { type: 'string' },
      card: { type: 'string' },
      probe: { type: 'string', multiple: true },
      out: { type: 'string' },
      'json-out': { type: 'string' },
    },
  });
  if (!values.observation || !values.card) {
    throw new Error('wf card requires --observation <obs.json> and --card <card.json>');
  }
  const obs = ObservationReportSchema.parse(
    JSON.parse(await readFile(values.observation, 'utf8')) as unknown,
  );
  const cardInput = DecisionCardInputSchema.parse(
    JSON.parse(await readFile(values.card, 'utf8')) as unknown,
  );
  const probes: ProbeRun[] = [];
  for (const probePath of values.probe ?? []) {
    probes.push(ProbeRunSchema.parse(JSON.parse(await readFile(probePath, 'utf8')) as unknown));
  }

  const validated = validateDecisionCard(obs, cardInput, probes);
  const html = renderDecisionCardHtml(validated);

  if (values['json-out']) {
    await writeText(values['json-out'], `${JSON.stringify(validated, null, 2)}\n`);
  }
  if (values.out) {
    await writeText(values.out, html);
  } else {
    process.stdout.write(html);
  }

  if (validated.verdict === 'bounce_to_impl') process.exitCode = 2;
  if (validated.verdict === 'blocked_env') process.exitCode = 77;
}

async function main() {
  const [sub, ...rest] = process.argv.slice(2);
  if (!sub || sub === '-h' || sub === '--help') {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (sub === 'observe') return cmdObserve(rest);
  if (sub === 'probe') return cmdProbe(rest);
  if (sub === 'card') return cmdCard(rest);
  throw new Error(`Unknown command: ${sub}\n\n${usage()}`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
