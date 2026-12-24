import { execFileSync } from 'node:child_process';
import { IssueSpecSchema, PrMetaSchema, type IssueSpec, type PrMeta } from './schema.ts';

function gh(repoPath: string, args: string[]): string {
  return execFileSync('gh', args, {
    cwd: repoPath,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  }).trim();
}

function extractSection(body: string, headingPattern: RegExp): string {
  const lines = body.replaceAll('\r\n', '\n').split('\n');
  let capturing = false;
  const collected: string[] = [];
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      if (capturing) break;
      if (headingPattern.test(line)) {
        capturing = true;
        continue;
      }
    } else if (capturing) {
      collected.push(line);
    }
  }
  return collected.join('\n').trim();
}

function parseBulletLines(section: string): string[] {
  return section
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line))
    .map((line) => line.replace(/^([-*]|\d+\.)\s+/, '').trim())
    .filter(Boolean);
}

/**
 * Parses a GitHub Issue body into structured ① Goal (要求) and ② Requirements (要件).
 * Supports both structured `define-promise` issues and rough 1-line issues cleanly.
 */
export function parseIssueBody(title: string, body: string): Omit<IssueSpec, 'number' | 'url'> {
  const trimmedBody = body.trim();
  const goalSection = extractSection(
    trimmedBody,
    /^#{1,3}\s+(何がしたいのか|何がしたかったのか|要求|目的|背景|Goal|Why)/i,
  );
  const reqSection = extractSection(
    trimmedBody,
    /^#{1,3}\s+(どういう要件|要件|Requirements)/i,
  );
  const acceptanceSection = extractSection(
    trimmedBody,
    /^#{1,3}\s+(受け?入れ条件|受入条件|Acceptance(\s+Criteria)?)/i,
  );
  const tradeoffSection = extractSection(
    trimmedBody,
    /^#{1,3}\s+(受け?入れるトレードオフ|トレードオフ|Tradeoffs|Accepted\s+Tradeoffs)/i,
  );
  const nonGoalSection = extractSection(
    trimmedBody,
    /^#{1,3}\s+(対象外|作らないこと|Non-?Goals|Out of Scope)/i,
  );
  const invariantSection = extractSection(
    trimmedBody,
    /^#{1,3}\s+(壊れてはいけない|不変条件|制約|Invariants)/i,
  );

  const goal = goalSection || trimmedBody || title;

  const rawReqLines = parseBulletLines(reqSection);
  const requirements: IssueSpec['requirements'] = [];
  let autoIndex = 1;
  for (const line of rawReqLines) {
    const match = /^(R\d+)\s*[:：]\s*(.+)$/.exec(line);
    if (match?.[1] && match[2]) {
      requirements.push({ id: match[1], text: match[2].trim() });
    } else {
      requirements.push({ id: `R${autoIndex++}`, text: line });
    }
  }
  if (requirements.length === 0) {
    requirements.push({ id: 'R1', text: title });
  }

  return {
    title,
    goal,
    requirements,
    acceptanceCriteria: parseBulletLines(acceptanceSection),
    acceptedTradeoffs: parseBulletLines(tradeoffSection),
    nonGoals: parseBulletLines(nonGoalSection),
    invariants: parseBulletLines(invariantSection),
    rawBody: trimmedBody,
  };
}

export function fetchIssueSpec(repoPath: string, issueNumber: number): IssueSpec {
  const raw = gh(repoPath, ['issue', 'view', String(issueNumber), '--json', 'number,title,url,body']);
  const parsed = JSON.parse(raw) as { number: number; title: string; url: string; body: string };
  const extracted = parseIssueBody(parsed.title, parsed.body ?? '');
  return IssueSpecSchema.parse({
    number: parsed.number,
    url: parsed.url,
    ...extracted,
  });
}

export function fetchPrMeta(repoPath: string, prNumber: number): PrMeta {
  const raw = gh(repoPath, [
    'pr',
    'view',
    String(prNumber),
    '--json',
    'number,title,url,headRefName,baseRefOid,headRefOid,isDraft',
  ]);
  const parsed = JSON.parse(raw) as {
    number: number;
    title: string;
    url: string;
    headRefName: string;
    baseRefOid: string;
    headRefOid: string;
    isDraft: boolean;
  };
  return PrMetaSchema.parse({
    number: parsed.number,
    title: parsed.title,
    url: parsed.url,
    headRefName: parsed.headRefName,
    baseSha: parsed.baseRefOid,
    headSha: parsed.headRefOid,
    isDraft: parsed.isDraft,
  });
}
