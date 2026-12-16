import { z } from 'zod';

export const STATUSES = [
  /** Captured, not yet decided on — lives in the Screening inbox. */
  'Screening',
  'Saved',
  'Applied',
  'Recruiter Screen',
  'Hiring Manager',
  'Interview Loop',
  'Offer',
  'Rejected',
  'Withdrawn',
  'Ghosted',
  /** Screened and decided against. */
  'Passed',
] as const;
export type Status = (typeof STATUSES)[number];

/** Terminal states — the application is closed. */
export const CLOSED_STATUSES: readonly Status[] = [
  'Offer',
  'Rejected',
  'Withdrawn',
  'Ghosted',
  'Passed',
];

/** Statuses that mean you never applied: no applied date, kept out of pipeline stats. */
export const NOT_APPLIED_STATUSES: readonly Status[] = [
  'Screening',
  'Saved',
  'Withdrawn',
  'Passed',
];

/** Owned by the Screening page; hidden from the Applications list and Kanban by default. */
export const SCREENING_STATUSES: readonly Status[] = ['Screening', 'Passed'];

/** Statuses that mean the employer actually responded (used for response-rate stats). */
export const RESPONSE_STATUSES: readonly Status[] = [
  'Recruiter Screen',
  'Hiring Manager',
  'Interview Loop',
  'Offer',
  'Rejected',
];

export const SOURCES = [
  'LinkedIn',
  'Greenhouse',
  'Lever',
  'Ashby',
  'Workday',
  'Indeed',
  'Glassdoor',
  'ZipRecruiter',
  'Dice',
  'Referral',
  'Recruiter',
  'Company site',
  'Other',
] as const;
export const REMOTE_TYPES = ['Remote', 'Hybrid', 'Onsite'] as const;

/** The kinds of role you're pursuing; each job is scored as one, against that track's resume. */
export const ROLE_TRACKS = ['TPM', 'FDE', 'CoS'] as const;
export type RoleTrack = (typeof ROLE_TRACKS)[number];
export const ROLE_TRACK_LABELS: Record<RoleTrack, string> = {
  TPM: 'Technical Program Manager',
  FDE: 'Forward Deployed Engineer',
  CoS: 'Chief of Staff',
};

const FDE_TITLE =
  /forward[\s-]*deploy|\bfde\b|deployment (engineer|strategist|lead)|applied (ai|ml) engineer|solutions? (engineer|architect)|(customer|field) engineer/i;

const COS_TITLE = /chief of staff|\bcos\b/i;

/** The track a title reads as; anything that isn't plainly CoS or FDE is a TPM role. */
export function trackFromTitle(title: string): RoleTrack {
  if (COS_TITLE.test(title)) return 'CoS';
  return FDE_TITLE.test(title) ? 'FDE' : 'TPM';
}

/** The track a job is scored as: your choice, else what its title says. */
export const jobTrack = (job: { title: string; track?: string | null }): RoleTrack =>
  ROLE_TRACKS.includes(job.track as RoleTrack)
    ? (job.track as RoleTrack)
    : trackFromTitle(job.title);
export const RELATIONSHIPS = [
  'Connection',
  'Recruiter',
  'Hiring manager',
  'Referral',
  'Other',
] as const;

/** Dated touchpoints on an application. Response/Interview count as the employer responding. */
export const ACTIVITY_KINDS = ['Applied', 'Follow-up', 'Response', 'Interview', 'Note'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const RESPONSE_ACTIVITY_KINDS: readonly ActivityKind[] = ['Response', 'Interview'];

export function guessSource(url: string | null | undefined): (typeof SOURCES)[number] | null {
  if (!url) return null;
  const u = url.toLowerCase();
  if (u.includes('linkedin.com')) return 'LinkedIn';
  if (u.includes('greenhouse.io')) return 'Greenhouse';
  if (u.includes('lever.co')) return 'Lever';
  if (u.includes('ashbyhq.com')) return 'Ashby';
  if (u.includes('myworkdayjobs.com') || u.includes('workday')) return 'Workday';
  if (u.includes('indeed.com')) return 'Indeed';
  if (/glassdoor\.[a-z.]+\//.test(u)) return 'Glassdoor';
  if (u.includes('ziprecruiter.com')) return 'ZipRecruiter';
  if (u.includes('dice.com')) return 'Dice';
  return 'Company site';
}

// ---------- API input schemas ----------

export const quickAddSchema = z.object({
  company: z.string().trim().min(1),
  title: z.string().trim().min(1),
  url: z.string().trim().optional().nullable(),
  location: z.string().trim().optional().nullable(),
  remoteType: z.enum(REMOTE_TYPES).optional().nullable(),
  source: z.enum(SOURCES).optional().nullable(),
  descriptionText: z.string().optional().nullable(),
  status: z.enum(STATUSES).default('Saved'),
  appliedAt: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});
export type QuickAddInput = z.input<typeof quickAddSchema>;

export const applicationPatchSchema = z.object({
  status: z.enum(STATUSES).optional(),
  appliedAt: z.string().nullable().optional(),
  resumeVersionId: z.number().int().nullable().optional(),
  coverLetter: z.string().nullable().optional(),
  nextAction: z.string().nullable().optional(),
  nextActionDate: z.string().nullable().optional(),
  priority: z.number().int().min(0).max(3).nullable().optional(),
  notes: z.string().nullable().optional(),
});
export type ApplicationPatch = z.infer<typeof applicationPatchSchema>;

export const jobPatchSchema = z.object({
  title: z.string().trim().min(1).optional(),
  url: z.string().nullable().optional(),
  source: z.enum(SOURCES).nullable().optional(),
  location: z.string().nullable().optional(),
  remoteType: z.enum(REMOTE_TYPES).nullable().optional(),
  salaryMin: z.number().int().nullable().optional(),
  salaryMax: z.number().int().nullable().optional(),
  descriptionText: z.string().nullable().optional(),
  postedAt: z.string().nullable().optional(),
  /** Move the job to this company (created if new) — e.g. fixing a captured "Unknown". */
  companyName: z.string().trim().min(1).optional(),
  /** Manual override, e.g. when one site says filled and another says open. */
  postingStatus: z.enum(['open', 'closed']).nullable().optional(),
  postingNote: z.string().nullable().optional(),
  /** Score as this track; null = go by the title. */
  track: z.enum(ROLE_TRACKS).nullable().optional(),
});
export type JobPatch = z.infer<typeof jobPatchSchema>;

export const contactSchema = z.object({
  companyId: z.number().int(),
  name: z.string().trim().min(1),
  role: z.string().nullable().optional(),
  linkedinUrl: z.string().nullable().optional(),
  relationship: z.enum(RELATIONSHIPS).nullable().optional(),
  notes: z.string().nullable().optional(),
});
export type ContactInput = z.infer<typeof contactSchema>;

export const activitySchema = z.object({
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Expected YYYY-MM-DD'),
  kind: z.enum(ACTIVITY_KINDS),
  summary: z.string().trim().nullable().optional(),
  /** Optionally move the application to this status at the same time. */
  setStatus: z.enum(STATUSES).nullable().optional(),
});
export type ActivityInput = z.infer<typeof activitySchema>;

/** Profile list fields: one criterion per line. */
export const PROFILE_LISTS = [
  'mustHaves',
  'dealBreakers',
  'strongPluses',
  'niceToHaves',
  'knownGaps',
] as const;
export type ProfileListKey = (typeof PROFILE_LISTS)[number];

export const profilePatchSchema = z.object({
  name: z.string().nullable().optional(),
  /** Background + target roles, free text. */
  goals: z.string().nullable().optional(),
  /** Minimum base salary (USD); checked in code against the posted range. */
  minBase: z.number().int().nullable().optional(),
  mustHaves: z.string().nullable().optional(),
  dealBreakers: z.string().nullable().optional(),
  strongPluses: z.string().nullable().optional(),
  niceToHaves: z.string().nullable().optional(),
  knownGaps: z.string().nullable().optional(),
  /** The career profile (built from resume + LinkedIn), as you've edited it. */
  careerProfile: z.string().nullable().optional(),
});
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

export const splitLines = (s: string | null | undefined) =>
  (s ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean);

// ---------- AI fit assessment (0–10) ----------

/** The parts of a fit score and how much each contributes to the total. */
export const FIT_PARTS = {
  skills: { label: 'Skills match', weight: 0.35 },
  level: { label: 'Level match', weight: 0.2 },
  logistics: { label: 'Logistics', weight: 0.15 },
  pay: { label: 'Pay', weight: 0.15 },
  upside: { label: 'Upside & interest', weight: 0.15 },
} as const;
export type FitPartKey = keyof typeof FIT_PARTS;

const part = z.object({
  score: z.number().describe('0-10, one decimal allowed'),
  why: z.string().describe('One or two sentences: why this score and not higher'),
});

export const CRITERION_STATUSES = ['ok', 'fails', 'unclear'] as const;

export const fitResultSchema = z.object({
  verdict: z.enum(['Strong fit', 'Good fit', 'Stretch', 'Weak fit']),
  summary: z.string().describe('2-3 sentence bottom line for the candidate'),
  whyNotHigher: z
    .string()
    .describe('The main things holding the total back from a higher score, concretely'),
  parts: z.object({
    skills: part.describe(
      'Program types, domain and technical depth vs. the resume and career profile',
    ),
    level: part.describe('Title/level/years/scope vs. the target level for this track'),
    logistics: part.describe('Location, office days per week, commute from home base, travel'),
    pay: part.describe('Posted range vs. the minimum base and a high top end; equity'),
    upside: part.describe('Strong pluses, company trajectory, equity upside, how interesting'),
  }),
  criteria: z
    .array(
      z.object({
        kind: z.enum(['must', 'dealbreaker']),
        criterion: z.string().describe('The criterion text, copied from the candidate list'),
        status: z
          .enum(CRITERION_STATUSES)
          .describe('must: ok = met, fails = not met. dealbreaker: fails = triggered, ok = clear'),
        note: z.string().describe('Evidence from the posting, or what is missing'),
      }),
    )
    .describe('One entry for every must-have and every deal-breaker, in order'),
  strengths: z.array(
    z.object({
      label: z.string().describe('3-6 word label for a list, e.g. "Led 12-team K8s migration"'),
      point: z.string(),
      evidence: z
        .string()
        .describe('Specific line or fact from the resume or career profile that supports it'),
    }),
  ),
  gaps: z.array(
    z.object({
      label: z.string().describe('3-6 word label for a list, e.g. "Led 12-team K8s migration"'),
      gap: z.string().describe('The specific gap for this job'),
      theme: z
        .string()
        .describe('Short reusable label, 2-5 words; reuse an existing theme when it fits'),
      severity: z.enum(['Minor', 'Moderate', 'Major']),
      knownGap: z.boolean().describe("True if it matches one of the candidate's known gaps"),
      mitigation: z.string().describe('How to address it in the application or interview'),
    }),
  ),
  flags: z.object({
    levelMismatch: z
      .string()
      .nullable()
      .describe('If the level/years asked are clearly below or above target, say how; else null'),
    outreach: z.object({
      recommended: z.boolean(),
      why: z.string().describe('Whether contacting someone directly would help, and who'),
    }),
  }),
  facts: z.object({
    officeDaysPerWeek: z.number().nullable().describe('Required in-office days, null if unstated'),
    travelPercent: z.number().nullable(),
    yearsRequired: z.number().nullable(),
    employmentType: z.enum(['Full-time', 'Contract', 'Part-time', 'Unknown']),
  }),
  interviewFocus: z.array(z.string()).describe('Topics the interviewers will most likely probe'),
  talkingPoints: z.array(z.string()).describe('Exactly 3 talking points to lead with'),
});
export type FitResult = z.infer<typeof fitResultSchema>;

/** Weighted 0–10 total from the parts, one decimal. */
export function fitTotal(parts: FitResult['parts']): number {
  const t = (Object.keys(FIT_PARTS) as FitPartKey[]).reduce(
    (sum, k) => sum + Math.max(0, Math.min(10, parts[k].score)) * FIT_PARTS[k].weight,
    0,
  );
  return Math.round(t * 10) / 10;
}

export type Gate = 'pass' | 'fail' | 'check';
export interface GateReason {
  kind: 'must' | 'dealbreaker' | 'pay';
  label: string;
  status: 'fails' | 'unclear';
  note: string;
}

// ---------- screening capture ----------

const optText = z.string().trim().max(200_000).nullable().optional();

/**
 * A short field (title, company, location, salary) as a page gave it: its first non-empty line,
 * spaces tidied, at most `max` characters. A site template that points at a big block of the
 * page then still yields something sensible instead of an error.
 */
export function shortField(v: string | null | undefined, max = 200): string | null {
  const line = (v ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .find(Boolean);
  if (!line) return null;
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
/** Headings a "Company" template pick can land on instead of the name. */
const NOT_A_COMPANY =
  /^(about( us| the (company|team|role|job))?|overview|job (details|description|summary)|description|details|summary|careers?|jobs?|home|apply( now)?|company|location|responsibilities|qualifications|who we are|our company|benefits)$/i;

/** Whether a template's "Company" text is plausibly a company name (short, not a heading). */
export function looksLikeCompanyName(v: string | null | undefined): v is string {
  const s = shortField(v, 200);
  return Boolean(
    s && s.length <= 60 && s.split(' ').length <= 6 && !NOT_A_COMPANY.test(s.replace(/[:.]$/, '')),
  );
}

/** Optional short text, trimmed to one line (see shortField); never rejected for length. */
export const shortText = (max = 200) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((v) => (v == null ? v : shortField(v, max)));

/** What the Chrome extension (or "Screen a URL") sends to capture a job. */
export const captureSchema = z.object({
  url: z.string().trim().url(),
  pageTitle: optText,
  /** Text the user highlighted — overrides everything else as the description. */
  selectionText: optText,
  /** Readable text of the whole page (fallback description). */
  pageText: optText,
  /** Raw schema.org JSON-LD blocks found on the page. */
  jsonLd: z.array(z.string().max(200_000)).max(20).nullable().optional(),
  /** Fields read by a site template (selectors). */
  fields: z
    .object({
      title: shortText(),
      company: shortText(),
      location: shortText(),
      // A pay range can sit a few lines into a block; the server parses it out of this.
      salaryText: optText,
      descriptionText: optText,
    })
    .nullable()
    .optional(),
  /** The posting's own header, read without a template (heading and company link). */
  heading: z.object({ title: shortText(), company: shortText() }).nullable().optional(),
  /** Name of the site template used, e.g. "LinkedIn (signed in)". */
  templateName: optText,
  /** Signed-in LinkedIn details. */
  linkedin: z
    .object({
      applicantsText: optText,
      insights: z.array(z.string().max(500)).max(20).nullable().optional(),
      hiringTeam: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(200),
            title: optText,
            profileUrl: optText,
          }),
        )
        .max(20)
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});
export type CaptureInput = z.input<typeof captureSchema>;

// ---------- posted dates ----------

/** When a posting went up, and where that date came from. */
export interface PostedInfo {
  /** YYYY-MM-DD */
  date: string;
  /** e.g. "Ashby publishedAt", "LinkedIn page text", "Entered manually". Null for older rows. */
  source: string | null;
  /** True when derived from relative text like "2 weeks ago" or "30+ days ago". */
  approx: boolean;
  /** The original text/value, e.g. "Posted 30+ Days Ago". */
  raw: string | null;
}

const DAY_MS = 86_400_000;
const longDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** "Posted 162d ago" / "~14d" / "30d+", with a tooltip citing where the date came from. */
export function describePosted(p: PostedInfo, now = new Date()) {
  const days = Math.max(
    0,
    Math.floor((now.getTime() - Date.parse(`${p.date}T12:00:00Z`)) / DAY_MS),
  );
  const atLeast = p.approx && /\+/.test(p.raw ?? '');
  const age = atLeast ? `${days}d+` : p.approx ? `~${days}d` : `${days}d`;
  const from = p.source ?? 'Source not recorded (checked before sources were tracked)';
  const value = p.raw && p.raw !== p.date ? `"${p.raw}"` : longDate(p.date);
  return {
    days,
    label: `Posted ${age} ago`,
    title: `${from}: ${value}${p.approx ? ` → about ${longDate(p.date)} (approximate)` : ''}`,
  };
}

// ---------- AI usage pricing ----------

/** USD per million tokens (Anthropic list prices, Sep 2026). Cache reads bill at 10% of input, writes at 125%. */
export const MODEL_PRICING: Record<string, { label: string; input: number; output: number }> = {
  'claude-fable-5-1': { label: 'Claude Fable 5.1', input: 10, output: 50 },
  'claude-opus-5-5': { label: 'Claude Opus 5.5', input: 4, output: 20 },
  'claude-opus-5': { label: 'Claude Opus 5', input: 5, output: 25 },
  'claude-sonnet-5-5': { label: 'Claude Sonnet 5.5', input: 2, output: 10 },
  'claude-sonnet-5': { label: 'Claude Sonnet 5', input: 2, output: 10 },
  'claude-haiku-5-5': { label: 'Claude Haiku 5.5', input: 0.1, output: 0.5 },
  'claude-haiku-4-5': { label: 'Claude Haiku 4.5', input: 1, output: 5 },
};
export const PRICING_AS_OF = 'Sep 2026';

/** Longest-prefix match so dated/suffixed ids (e.g. "claude-opus-5-…") still price correctly. */
export function pricingFor(model: string) {
  const key = Object.keys(MODEL_PRICING)
    .filter((k) => model === k || model.startsWith(`${k}-`) || model.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? { id: key, ...MODEL_PRICING[key] } : null;
}

/** Web search is billed per search on top of tokens ($10 per 1,000). */
export const WEB_SEARCH_USD = 0.01;

export function estimateCostUsd(
  model: string,
  t: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    webSearches?: number;
  },
): number | null {
  const p = pricingFor(model);
  if (!p) return null;
  const input = t.inputTokens + (t.cacheReadTokens ?? 0) * 0.1 + (t.cacheWriteTokens ?? 0) * 1.25;
  return (
    (input * p.input + t.outputTokens * p.output) / 1_000_000 +
    (t.webSearches ?? 0) * WEB_SEARCH_USD
  );
}

// ---------- company research ----------

const cited = { sourceIds: z.array(z.number()).describe('ids from sources that support this') };

/** A cited brief about a company, researched with web search. */
export const companyResearchSchema = z.object({
  flags: z
    .array(
      z.object({
        tone: z.enum(['red', 'green']),
        title: z
          .string()
          .describe(
            '3-6 word label for a list, e.g. "Layoffs in May 2026" or "2 office days a week"',
          ),
        detail: z.string(),
        whyItMatters: z.string().describe("How it relates to the candidate's profile"),
        ...cited,
      }),
    )
    .describe('Most important first; 3-8 flags specific to this candidate'),
  snapshot: z.object({
    whatTheyDo: z.string(),
    headquarters: z.string().nullable(),
    headcount: z.string().nullable().describe('e.g. "~7,000 (2026)"'),
    ownership: z.enum(['Public', 'Private', 'Subsidiary', 'Unknown']),
    ticker: z.string().nullable().describe('Primary US ticker if public, e.g. "DOCU"; else null'),
    exchange: z.string().nullable(),
    fundingStage: z.string().nullable().describe('For private companies, e.g. "Series F"'),
    lastFunding: z.string().nullable().describe('e.g. "$13B Series F at $183B, Sep 2026"'),
    ...cited,
  }),
  momentum: z.object({
    trend: z.enum(['Growing', 'Stable', 'Shrinking', 'Mixed', 'Unknown']),
    summary: z.string(),
    ...cited,
  }),
  news: z
    .array(
      z.object({
        date: z.string().describe('YYYY-MM-DD, or YYYY-MM if the day is unknown'),
        headline: z.string(),
        summary: z.string(),
        category: z.enum([
          'Layoffs',
          'Earnings',
          'Funding',
          'Leadership',
          'Product',
          'Legal',
          'Other',
        ]),
        ...cited,
      }),
    )
    .describe('Newest first, prefer the last 90 days'),
  culture: z.object({
    summary: z.string(),
    ratings: z.array(
      z.object({ site: z.string(), rating: z.number(), reviews: z.number().nullable(), ...cited }),
    ),
    pros: z.array(z.string()),
    cons: z.array(z.string()),
    workLifeBalance: z.string().nullable(),
    returnToOffice: z
      .string()
      .nullable()
      .describe('Office-days policy, as specific as sources allow'),
    tpmOrg: z.string().nullable().describe('Anything about the TPM / program management org'),
    officeDaysPerWeek: z
      .number()
      .nullable()
      .describe('Typical required office days per week under the current policy, if stated'),
    ...cited,
  }),
  interview: z.object({
    process: z.string().nullable(),
    rounds: z.array(z.string()),
    tips: z.array(z.string()),
    ...cited,
  }),
  comp: z.object({
    tpmBands: z.string().nullable().describe('TPM pay by level, e.g. from levels.fyi'),
    ...cited,
  }),
  financials: z.object({
    marketCap: z.string().nullable(),
    revenueTrend: z.string().nullable(),
    ...cited,
  }),
  questionsToAsk: z.array(z.string()).describe('4-6 sharp questions for recruiter/HM screens'),
  sources: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      url: z.string(),
      publisher: z.string().nullable(),
      date: z.string().nullable(),
    }),
  ),
});
export type CompanyResearch = z.infer<typeof companyResearchSchema>;

/** Research older than this is refreshed the next time a job there is scored. */
export const RESEARCH_MAX_AGE_DAYS = 14;

// ---------- staffing agencies: who is the job really for? ----------

/** Common staffing firms; any variant (name or email domain word) marks a company as one. */
export const STAFFING_AGENCIES: { name: string; variants: string[] }[] = [
  { name: 'TEKsystems', variants: ['teksystems', 'tek systems'] },
  { name: 'Aerotek', variants: ['aerotek'] },
  { name: 'Allegis Group', variants: ['allegis', 'allegis group'] },
  { name: 'Robert Half', variants: ['robert half', 'roberthalf', 'protiviti talent'] },
  { name: 'Insight Global', variants: ['insight global', 'insightglobal'] },
  { name: 'Randstad', variants: ['randstad', 'randstadusa'] },
  { name: 'Kforce', variants: ['kforce'] },
  { name: 'Apex Systems', variants: ['apex systems', 'apexsystems', 'apexsystemsinc'] },
  { name: 'Akkodis', variants: ['akkodis', 'modis'] },
  { name: 'Collabera', variants: ['collabera'] },
  { name: 'Kelly Services', variants: ['kelly services', 'kellyservices', 'kelly'] },
  { name: 'Adecco', variants: ['adecco', 'adeccousa'] },
  { name: 'Motion Recruitment', variants: ['motion recruitment', 'motionrecruitment'] },
  { name: 'CyberCoders', variants: ['cybercoders', 'cyber coders'] },
  { name: 'Hays', variants: ['hays'] },
  { name: 'Diverse Lynx', variants: ['diverse lynx', 'diverselynx'] },
  { name: 'Judge Group', variants: ['judge group', 'judge'] },
  { name: 'Beacon Hill', variants: ['beacon hill', 'beaconhill', 'beacon hill staffing'] },
  { name: 'Experis', variants: ['experis', 'manpowergroup', 'manpower'] },
  { name: 'Hired by Matrix', variants: ['matrix resources', 'hired by matrix'] },
  { name: 'ALKU', variants: ['alku'] },
  { name: 'LanceSoft', variants: ['lancesoft'] },
  { name: 'Mondo', variants: ['mondo'] },
  { name: 'Yoh', variants: ['yoh', 'yoh services'] },
  { name: 'Volt', variants: ['volt', 'volt workforce'] },
  { name: 'Russell Tobin', variants: ['russell tobin', 'russelltobin'] },
  { name: 'Vaco', variants: ['vaco'] },
  { name: 'Creative Circle', variants: ['creative circle'] },
  { name: 'Jobot', variants: ['jobot'] },
  { name: 'Harnham', variants: ['harnham'] },
  { name: 'Synergis', variants: ['synergis'] },
  { name: 'Pyramid Consulting', variants: ['pyramid consulting', 'pyramidci'] },
  { name: 'Infojini', variants: ['infojini'] },
  { name: 'Mindlance', variants: ['mindlance'] },
  { name: 'Net2Source', variants: ['net2source'] },
  { name: 'Ampcus', variants: ['ampcus'] },
  { name: 'Artech', variants: ['artech', 'artech information systems'] },
  { name: 'Hirequest', variants: ['hirequest'] },
  { name: 'Dexian', variants: ['dexian', 'signature consultants', 'disys'] },
  { name: 'Genesis10', variants: ['genesis10'] },
  { name: 'VDart', variants: ['vdart', 'vdartinc'] },
  { name: 'Harvey Nash', variants: ['harvey nash', 'harveynash'] },
  { name: 'Ascendion', variants: ['ascendion'] },
  { name: 'Kavaliro', variants: ['kavaliro'] },
  { name: 'Compunnel', variants: ['compunnel'] },
  { name: 'TalentBridge', variants: ['talentbridge', 'talent bridge'] },
];

const agencyKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|usa|us|staffing|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Variants as words ("robert half") and squashed ("roberthalf", as an email domain gives it). */
const AGENCY_KEYS = STAFFING_AGENCIES.flatMap((a) =>
  [a.name, ...a.variants].map(agencyKey).filter(Boolean),
);

/** Names that say what they are: "Bay Area Staffing", "Acme Recruiting". */
const AGENCY_WORDS =
  /\b(?:staffing|recruit(?:ing|ment|ers)|talent (?:solutions|partners|acquisition group))\b/i;

/** "TEKsystems", "Teksystems" (from jane@teksystems.com), "Robert Half Technology" → true. */
export function isListedAgency(name: string | null | undefined): boolean {
  if (AGENCY_WORDS.test(name ?? '')) return true;
  const k = agencyKey(name ?? '');
  if (!k) return false;
  const squashed = k.replace(/ /g, '');
  // A longer name only counts when it starts with a distinctive variant ("Kelly" alone is too common).
  return AGENCY_KEYS.some(
    (v) => k === v || squashed === v.replace(/ /g, '') || (v.length >= 6 && k.startsWith(`${v} `)),
  );
}

/** How staffing vendors write: each pattern is one signal. */
const AGENCY_EMAIL_SIGNALS = [
  /\b(?:end|our|my|the|direct) client\b|\bimplementation partner\b|\bprime vendor\b/i,
  /\b(?:w-?2|c2c|corp[- ]to[- ]corp|1099|c2h|contract[- ]to[- ]hire)\b/i,
  /\bduration\s*:|\b\d+\+?\s*months?\s+(?:contract|engagement)\b|\blong[- ]term contract\b/i,
  /\$\s?\d+(?:\.\d+)?\s*(?:\/|per)\s*(?:hr|hour)\b|\bhourly rate\b|\bbill rate\b/i,
  /\b(?:share|send)\b[^.\n]{0,40}\b(?:profiles?|candidates?|consultants?|resumes?)\b|\bupdated resume\b/i,
  /\b(?:staffing|consulting|recruiting) (?:firm|company|partner|services)\b|\bstaffing\b/i,
  /\b(?:visa|h-?1b|gc|green card|usc)\b[^.\n]{0,20}\b(?:status|holders?|only|ead)\b/i,
];

/** Signals in an email that it's from a staffing vendor ("W2", "end client", "$95/hr", …). */
export function agencyEmailSignals(text: string | null | undefined): number {
  return text ? AGENCY_EMAIL_SIGNALS.filter((re) => re.test(text)).length : 0;
}

/** Two or more signals: a vendor pitching someone else's job. */
export const AGENCY_EMAIL_MIN_SIGNALS = 2;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The company was named after the sender's email domain ("Itech-us" from jo@itech-us.com). */
export function namedAfterSender(company: string, fromAddr: string | null | undefined): boolean {
  const labels = fromAddr?.split('@')[1]?.toLowerCase().split('.') ?? [];
  if (labels.length < 2) return false;
  let base = labels[labels.length - 2]!;
  if (/^(?:co|com|org|net|ac)$/.test(base) && labels.length >= 3) base = labels[labels.length - 3]!;
  return squash(base) !== '' && squash(base) === squash(company);
}

/** A recruiter email a job came from: its text and who sent it. */
export interface LeadEmail {
  text: string | null;
  fromAddr: string | null;
}

/**
 * Your setting wins; with none, the built-in list, then — for a job from a recruiter's email —
 * how the email reads. Named after the sender plus one vendor signal is enough (an in-house
 * recruiter's email is named after its sender too, but rarely talks W2 or "end client").
 */
export function isAgencyCompany(
  c: { name: string; isAgency?: boolean | null },
  lead?: LeadEmail | null,
): boolean {
  if (c.isAgency != null) return c.isAgency;
  if (isListedAgency(c.name)) return true;
  if (!lead) return false;
  const signals = agencyEmailSignals(lead.text);
  return (
    signals >= AGENCY_EMAIL_MIN_SIGNALS || (signals >= 1 && namedAfterSender(c.name, lead.fromAddr))
  );
}

/** A role on the client's own board that looks like the agency's. */
export interface DirectMatch {
  title: string;
  url: string;
  location: string | null;
  /** Title words in common, 0–1. */
  overlap: number;
  /** Share of the agency email's wording the posting repeats, 0–1 (when the board gives text). */
  copied?: number;
  /** Already in your tracker (the application id). */
  applicationId?: number;
}

/** Whether the client posts the role itself, where you could apply directly. */
export interface DirectCheck {
  checkedAt: string;
  /** match: a similar role is on their board; none: board read, nothing similar; no_board: no board found. */
  status: 'match' | 'none' | 'no_board' | 'error';
  boardUrl: string | null;
  matches: DirectMatch[];
  /** Why there's no board / what went wrong. */
  note?: string;
}

export interface ClientCandidate {
  company: string;
  confidence: 'high' | 'medium' | 'low';
  /** How it was found: "clues" (your own data), "ai" (web search), "manual" (you). */
  via: 'clues' | 'ai' | 'manual';
  evidence: { text: string; url?: string | null }[];
  /** Careers page or job board, when known. */
  careersUrl?: string | null;
  direct?: DirectCheck;
}

export interface ClientLookupResult {
  /** Hints about the client read from the email ("Fortune 100", "fintech", "Pleasanton"). */
  clues: string[];
  candidates: ClientCandidate[];
  /** The web-search lookup's own word on how sure it is. */
  notes?: string;
}

/** Live runs of the lookup start with this, so the card can tell them from a fit score. */
export const CLIENT_RUN_LABEL = 'Finding the client';

/** What the paid web-search lookup returns. */
export const clientGuessSchema = z.object({
  candidates: z
    .array(
      z.object({
        company: z.string().describe("The end client's name as it brands itself"),
        confidence: z.enum(['high', 'medium', 'low']),
        evidence: z
          .array(
            z.object({
              text: z.string().describe('One sentence: what matches, e.g. the same JD wording'),
              url: z.string().nullable().describe('The page that shows it; null if none'),
            }),
          )
          .describe('1-3 pieces of evidence, strongest first'),
        careersUrl: z
          .string()
          .nullable()
          .describe(
            "The client's own posting for this role if found, else its careers page or job board; null if not found",
          ),
      }),
    )
    .max(3)
    .describe('Most likely first; empty if nothing credible was found'),
  notes: z.string().describe('One or two sentences on how sure you are and what you searched'),
});
export type ClientGuess = z.infer<typeof clientGuessSchema>;


// ---------- interview coach ----------

export const INTERVIEW_ROUNDS = [
  'Recruiter screen',
  'Hiring manager',
  'Technical',
  'Panel / loop',
  'Other',
] as const;
export type InterviewRound = (typeof INTERVIEW_ROUNDS)[number];

export type Speaker = 'me' | 'them';

/** One glanceable card shown while the interviewer is talking. */
export const coachHintSchema = z.object({
  kind: z
    .enum(['question', 'same', 'note', 'none'])
    .describe(
      'question: they asked something new. same: still on the question already on screen. note: no question, but one thing worth keeping. none: nothing new to show',
    ),
  question: z
    .string()
    .nullable()
    .describe('The question actually being asked, reworded clearly; null if the last turn is not a question'),
  points: z
    .array(z.string())
    .max(3)
    .describe('Up to 3 points to make, 8 words or fewer each, only facts from the applicant inputs'),
  story: z
    .string()
    .nullable()
    .describe('The one experience to reach for, named by company and program; null if none fits'),
  watch: z.string().nullable().describe('A trap or red flag, only when real; otherwise null'),
  askBack: z.string().nullable().describe('A question to ask them, only when natural; otherwise null'),
  probing: z.string().describe('What they are really assessing, 8 words or fewer; empty if not a question'),
});
export type CoachHint = z.infer<typeof coachHintSchema>;

/** A finished card in a live call, as the browser keeps it for scrolling back. */
export interface LiveCard {
  id: number;
  /** When it fired, on the session clock. */
  atMs: number;
  trigger: 'utterance' | 'nudge';
  hint: CoachHint;
}

/** The one line that stands for a card in a list. */
export const hintHeadline = (h: Partial<CoachHint>): string =>
  h.question || h.watch || h.points?.[0] || h.askBack || h.probing || '';

/**
 * Whether two wordings are the same question. The model rewords a question each time it hears a
 * little more of it; a card that is being read must not be swapped for its own paraphrase.
 */
export function sameQuestion(a: string | null | undefined, b: string | null | undefined): boolean {
  const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const x = words(a ?? '');
  const y = words(b ?? '');
  if (!x.size || !y.size) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.6;
}

export const prepCardSchema = z.object({
  headline: z.string().describe('One line: what this round is really about'),
  leadWith: z.array(z.string()).max(3).describe('Up to 3 things to lead with'),
  likelyQuestions: z
    .array(z.object({ question: z.string(), approach: z.string() }))
    .max(7),
  stories: z
    .array(z.object({ name: z.string(), use: z.string() }))
    .max(5)
    .describe('Experiences from the career profile to have ready, with what each is good for'),
  risks: z.array(z.string()).describe('Gaps, level mismatch or red flags, each with how to handle it'),
  askThem: z.array(z.string()).describe('Questions to ask, suited to this round'),
  logistics: z.array(z.string()).describe('Process, rounds, comp or timeline facts from the brief'),
});
export type PrepCard = z.infer<typeof prepCardSchema>;

export const debriefSchema = z.object({
  summary: z.string().describe('3-5 sentences, second person'),
  questions: z.array(
    z.object({
      question: z.string(),
      yourAnswer: z.string().describe('One sentence on what the applicant said'),
      landed: z.enum(['strong', 'ok', 'weak', 'unclear']),
      better: z.string().nullable().describe('What would have been stronger, or null'),
    }),
  ),
  theyShared: z.array(z.string()).describe('Process, timeline, comp or team facts they shared'),
  followUps: z.array(z.string()).describe('Things the applicant promised to send or do'),
  thankYouPoints: z.array(z.string()).describe('3-4 points for the thank-you email'),
  nextRound: z.string().nullable(),
});
export type Debrief = z.infer<typeof debriefSchema>;

/**
 * Closes a half-streamed JSON object (open strings, arrays, objects) and parses it, so a card can
 * show the question before the bullets have finished arriving. Null when it still can't parse.
 */
export function closePartialJson(text: string): unknown | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let out = '';
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (const ch of text.slice(start)) {
    out += ch;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  if (escaped) out = out.slice(0, -1);
  if (inString) out += '"';
  const attempts = [out, out.replace(/,\s*$/, ''), out.replace(/,?\s*"[^"]*"\s*:\s*$/, ''), out.replace(/,?\s*"[^"]*"\s*$/, '')];
  for (const base of attempts) {
    try {
      return JSON.parse(base + [...stack].reverse().join(''));
    } catch {
      // try the next repair
    }
  }
  return null;
}
