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
  findingScope: z.enum(['introduced', 'preexisting']).default('introduced'),
  baseShaReproduced: ShaSchema.optional(),
  durationMs: z.number().int().nonnegative(),
  summary: z.string().min(1),
  counterexamples: z.array(z.string()).default([]),
  outputTail: z.string().default(''),
  promoteToRepoTest: z.string().optional(),
});

export type ProbeRun = z.infer<typeof ProbeRunSchema>;

/** ① & ② Source of Truth: fetched directly from GitHub Issue (never authored by the verifier). */
export const IssueSpecSchema = z.object({
  number: z.number().int().positive().optional(),
  url: z.string().url().optional(),
  title: z.string().min(1),
  goal: z.string().min(1),
  requirements: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
      }),
    )
    .min(1),
  acceptanceCriteria: z.array(z.string()).default([]),
  acceptedTradeoffs: z.array(z.string()).default([]),
  nonGoals: z.array(z.string()).default([]),
  invariants: z.array(z.string()).default([]),
  rawBody: z.string().default(''),
});

export type IssueSpec = z.infer<typeof IssueSpecSchema>;

/** ③ Source of Truth: fetched directly from GitHub PR (or resolved from git refs). */
export const PrMetaSchema = z.object({
  number: z.number().int().positive().optional(),
  title: z.string().optional(),
  url: z.string().url().optional(),
  headRefName: z.string().optional(),
  baseSha: ShaSchema,
  headSha: ShaSchema,
  isDraft: z.boolean().optional(),
});

export type PrMeta = z.infer<typeof PrMetaSchema>;

export const RequirementResultSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['met', 'partial', 'gap', 'scope_cut']),
  evidence: z.string().min(1),
  note: z.string().optional(),
});

export const ArtifactSchema = z.object({
  kind: z.enum(['image', 'text', 'before_after_image', 'before_after_text']),
  title: z.string().min(1),
  caption: z.string().optional(),
  before: z.string().optional(),
  after: z.string().min(1),
});

export const SideEffectCheckSchema = z.object({
  area: z.string().min(1),
  before: z.string().default('—'),
  after: z.string().min(1),
  status: z.enum(['pass', 'fail', 'warn']),
  source: z.enum(['check', 'probe', 'diff']),
});

export const HumanDecisionSchema = z.object({
  kind: z.enum(['requirement_fit', 'tradeoff', 'policy', 'taste', 'irreversibility']),
  question: z.string().min(1),
  context: z.string().min(1),
  defaultPosition: z.string().optional(),
});

export const PreexistingBugSchema = z.object({
  title: z.string().min(1),
  repro: z.string().min(1),
  baseSha: ShaSchema,
  suggestedIssueTitle: z.string().optional(),
});

/** Independent Assessor output: ONLY records ③ requirement attainment & ④ side-effect findings. */
export const AssessmentInputSchema = z.object({
  version: z.literal(3),
  baseSha: ShaSchema,
  headSha: ShaSchema,
  reversibility: z.string().min(1),
  requirementResults: z.array(RequirementResultSchema).min(1),
  artifacts: z.array(ArtifactSchema).default([]),
  sideEffectChecks: z.array(SideEffectCheckSchema).min(1),
  humanDecisions: z.array(HumanDecisionSchema).default([]),
  preexistingBugs: z.array(PreexistingBugSchema).default([]),
  blockedEnvironmentReasons: z.array(z.string().min(1)).default([]),
  promotionCandidates: z.array(z.string().min(1)).default([]),
});

export type AssessmentInput = z.infer<typeof AssessmentInputSchema>;

export const SheetVerdictSchema = z.enum(['ready_for_human', 'bounce_to_impl', 'blocked_env']);
export type SheetVerdict = z.infer<typeof SheetVerdictSchema>;

export interface MergedRequirementRow {
  id: string;
  text: string;
  status: 'met' | 'partial' | 'gap' | 'scope_cut';
  evidence: string;
  note?: string;
}

export interface AssembledShippingSheet {
  verdict: SheetVerdict;
  verdictReasons: string[];
  rollbackTriggerRequired: boolean;
  issue: IssueSpec;
  pr: PrMeta;
  observation: ObservationReport;
  assessment: AssessmentInput;
  mergedRequirements: MergedRequirementRow[];
  probes: ProbeRun[];
  preexistingProbes: ProbeRun[];
}

export function assembleShippingSheet(
  issue: IssueSpec,
  pr: PrMeta,
  observation: ObservationReport,
  assessment: AssessmentInput,
  probes: ProbeRun[],
): AssembledShippingSheet {
  if (pr.baseSha !== observation.baseSha || assessment.baseSha !== observation.baseSha) {
    throw new Error(
      `baseSha mismatch: pr=${pr.baseSha}, obs=${observation.baseSha}, assessment=${assessment.baseSha}`,
    );
  }
  if (pr.headSha !== observation.headSha || assessment.headSha !== observation.headSha) {
    throw new Error(
      `headSha mismatch: pr=${pr.headSha}, obs=${observation.headSha}, assessment=${assessment.headSha}`,
    );
  }
  for (const probe of probes) {
    if (probe.headSha !== observation.headSha) {
      throw new Error(
        `Stale probe "${probe.id}": probe.headSha (${probe.headSha}) !== observation.headSha (${observation.headSha})`,
      );
    }
  }
  for (const bug of assessment.preexistingBugs) {
    if (bug.baseSha !== observation.baseSha) {
      throw new Error(
        `Invalid preexistingBug "${bug.title}": baseSha (${bug.baseSha}) !== observation.baseSha (${observation.baseSha})`,
      );
    }
  }

  // Hard completeness gate: every requirement from the Issue MUST be accounted for
  const resultById = new Map(assessment.requirementResults.map((r) => [r.id, r]));
  const mergedRequirements: MergedRequirementRow[] = [];
  for (const req of issue.requirements) {
    const res = resultById.get(req.id);
    if (!res) {
      throw new Error(`Missing assessment for Issue requirement "${req.id}" (${req.text})`);
    }
    mergedRequirements.push({
      id: req.id,
      text: req.text,
      status: res.status,
      evidence: res.evidence,
      note: res.note,
    });
  }

  const bounceReasons: string[] = [];
  const blockedReasons: string[] = [...assessment.blockedEnvironmentReasons];
  const preexistingProbes: ProbeRun[] = [];

  for (const req of mergedRequirements) {
    if (req.status === 'gap') {
      bounceReasons.push(`要件未充足 [${req.id}]: ${req.text}（${req.evidence}）`);
    }
  }

  if (observation.checkRun && !observation.checkRun.passed) {
    bounceReasons.push(
      `リポジトリゲート "${observation.checkRun.command}" が失敗 (exit ${observation.checkRun.exitCode})。`,
    );
  }

  for (const probe of probes) {
    if (probe.status === 'fail') {
      if (probe.findingScope === 'preexisting' && probe.baseShaReproduced === observation.baseSha) {
        preexistingProbes.push(probe);
      } else {
        const count = probe.counterexamples.length;
        const scopeNote =
          probe.findingScope === 'preexisting'
            ? ' [baseShaでの再現証明なし]'
            : '';
        bounceReasons.push(
          `独立プローブ "${probe.title}" 失敗${count > 0 ? `（反例 ${count}件）` : ''}${scopeNote}: ${probe.summary}`,
        );
      }
    } else if (probe.status === 'blocked_env') {
      blockedReasons.push(`プローブ "${probe.title}" が環境制約でブロック: ${probe.summary}`);
    }
  }

  for (const check of assessment.sideEffectChecks) {
    if (check.status === 'fail') {
      bounceReasons.push(`副作用チェック失敗: ${check.area}（${check.after}）`);
    }
  }

  let verdict: SheetVerdict = 'ready_for_human';
  let verdictReasons: string[] = [];

  if (bounceReasons.length > 0) {
    verdict = 'bounce_to_impl';
    verdictReasons = bounceReasons;
  } else if (blockedReasons.length > 0) {
    verdict = 'blocked_env';
    verdictReasons = blockedReasons;
  } else {
    verdictReasons = ['全要件の達成確認と、今回変更の副作用チェックを通過しました。'];
  }

  const rollbackTriggerRequired =
    observation.irreversibleTouched ||
    observation.gateChanges.length > 0 ||
    assessment.humanDecisions.some((d) => d.kind === 'irreversibility');

  return {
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
  };
}
