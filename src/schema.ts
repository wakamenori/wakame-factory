import { z } from 'zod';

export const ShaSchema = z.string().regex(/^[0-9a-f]{40}$/, 'must be a full 40-char git SHA');

export const LayerRuleSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  irreversible: z.boolean().default(false),
  description: z.string().optional(),
  patterns: z.array(z.string().min(1)).min(1),
});

export const PolicySchema = z.object({
  name: z.string().min(1),
  checkCommand: z.string().min(1).optional(),
  layers: z.array(LayerRuleSchema).min(1),
  gatePatterns: z.array(z.string().min(1)).default([]),
  testPatterns: z.array(z.string().min(1)).default(['^tests/', '\\.test\\.[cm]?[jt]sx?$']),
});

export type Policy = z.infer<typeof PolicySchema>;
export type LayerRule = z.infer<typeof LayerRuleSchema>;

export const FileChangeSchema = z.object({
  path: z.string().min(1),
  status: z.string().min(1),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  layerId: z.string().min(1),
  isGate: z.boolean(),
  isTest: z.boolean(),
});

export const GateChangeSchema = z.object({
  path: z.string().min(1),
  status: z.string().min(1),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  diffSnippet: z.string(),
});

export const CheckRunSchema = z.object({
  command: z.string().min(1),
  headSha: ShaSchema,
  exitCode: z.number().int(),
  passed: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  outputTail: z.string(),
});

export const ObservationReportSchema = z.object({
  version: z.literal(1),
  repoPath: z.string().min(1),
  policyName: z.string().min(1),
  baseRef: z.string().min(1),
  headRef: z.string().min(1),
  baseSha: ShaSchema,
  headSha: ShaSchema,
  observedAt: z.string().datetime(),
  highestLayer: z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    irreversible: z.boolean(),
  }),
  irreversibleTouched: z.boolean(),
  totals: z.object({
    files: z.number().int().nonnegative(),
    additions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
  }),
  touchedByLayer: z.record(z.string(), z.array(z.string())),
  gateChanges: z.array(GateChangeSchema),
  testsSummary: z.object({
    added: z.array(z.string()),
    modified: z.array(z.string()),
    deleted: z.array(z.string()),
  }),
  files: z.array(FileChangeSchema),
  checkRun: CheckRunSchema.optional(),
});

export type ObservationReport = z.infer<typeof ObservationReportSchema>;

export const ProbeRunSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1),
  title: z.string().min(1),
  kind: z.enum(['adversarial', 'browser', 'concurrency', 'compat', 'benchmark', 'contract']),
  command: z.string().min(1),
  headSha: ShaSchema,
  executedAt: z.string().datetime(),
  exitCode: z.number().int(),
  status: z.enum(['pass', 'fail', 'blocked_env']),
  durationMs: z.number().int().nonnegative(),
  summary: z.string().min(1),
  counterexamples: z.array(z.string()).default([]),
  outputTail: z.string().default(''),
  promoteToRepoTest: z.string().optional(),
});

export type ProbeRun = z.infer<typeof ProbeRunSchema>;

export const ClaimRowSchema = z.object({
  claim: z.string().min(1),
  before: z.string().default('—'),
  after: z.string().min(1),
  status: z.enum(['pass', 'fail', 'warn']),
  source: z.enum(['check', 'probe', 'diff']),
});

export const HumanDecisionSchema = z.object({
  kind: z.enum(['tradeoff', 'policy', 'taste', 'irreversibility']),
  question: z.string().min(1),
  context: z.string().min(1),
  options: z.array(z.string().min(1)).min(2).optional(),
  defaultPosition: z.string().optional(),
});

export const DecisionCardInputSchema = z.object({
  version: z.literal(1),
  baseSha: ShaSchema,
  headSha: ShaSchema,
  decision: z.string().min(1),
  scope: z.string().min(1),
  reversibility: z.string().min(1),
  claims: z.array(ClaimRowSchema).min(1),
  humanDecisions: z.array(HumanDecisionSchema).default([]),
  blockedEnvironmentReasons: z.array(z.string().min(1)).default([]),
  promotionCandidates: z.array(z.string().min(1)).default([]),
});

export type DecisionCardInput = z.infer<typeof DecisionCardInputSchema>;

export const CardVerdictSchema = z.enum(['ready_for_human', 'bounce_to_impl', 'blocked_env']);
export type CardVerdict = z.infer<typeof CardVerdictSchema>;

export interface ValidatedDecisionCard {
  verdict: CardVerdict;
  verdictReasons: string[];
  rollbackTriggerRequired: boolean;
  observation: ObservationReport;
  probes: ProbeRun[];
  card: DecisionCardInput;
}

export function validateDecisionCard(
  observation: ObservationReport,
  card: DecisionCardInput,
  probes: ProbeRun[],
): ValidatedDecisionCard {
  if (card.baseSha !== observation.baseSha) {
    throw new Error(
      `SHA mismatch: card.baseSha (${card.baseSha}) !== observation.baseSha (${observation.baseSha})`,
    );
  }
  if (card.headSha !== observation.headSha) {
    throw new Error(
      `SHA mismatch: card.headSha (${card.headSha}) !== observation.headSha (${observation.headSha})`,
    );
  }
  for (const probe of probes) {
    if (probe.headSha !== observation.headSha) {
      throw new Error(
        `Stale probe "${probe.id}": probe.headSha (${probe.headSha}) !== observation.headSha (${observation.headSha})`,
      );
    }
  }

  const bounceReasons: string[] = [];
  const blockedReasons: string[] = [...card.blockedEnvironmentReasons];

  if (observation.checkRun && !observation.checkRun.passed) {
    bounceReasons.push(
      `Repo check "${observation.checkRun.command}" failed (exit ${observation.checkRun.exitCode}).`,
    );
  }

  for (const probe of probes) {
    if (probe.status === 'fail') {
      const count = probe.counterexamples.length;
      bounceReasons.push(
        `Probe "${probe.title}" failed${count > 0 ? ` (${count} counterexample${count > 1 ? 's' : ''})` : ''}: ${probe.summary}`,
      );
    } else if (probe.status === 'blocked_env') {
      blockedReasons.push(`Probe "${probe.title}" blocked by environment: ${probe.summary}`);
    }
  }

  for (const claim of card.claims) {
    if (claim.status === 'fail') {
      bounceReasons.push(`Claim failed: ${claim.claim} (${claim.after})`);
    }
  }

  let verdict: CardVerdict = 'ready_for_human';
  let verdictReasons: string[] = [];

  if (bounceReasons.length > 0) {
    verdict = 'bounce_to_impl';
    verdictReasons = bounceReasons;
  } else if (blockedReasons.length > 0) {
    verdict = 'blocked_env';
    verdictReasons = blockedReasons;
  } else {
    verdictReasons = ['All deterministic checks and probes passed for this exact head SHA.'];
  }

  const rollbackTriggerRequired =
    observation.irreversibleTouched ||
    observation.gateChanges.length > 0 ||
    card.humanDecisions.some((d) => d.kind === 'irreversibility');

  return {
    verdict,
    verdictReasons,
    rollbackTriggerRequired,
    observation,
    probes,
    card,
  };
}
