import type { Site } from '../types.ts';

/**
 * condition: personal conditions (age, gender, military service, place of living). soft: personal traits.
 * Neither is ever judged by the server; both become questions for the user.
 */
export type FitCategory = 'skill' | 'experience' | 'leadership' | 'education' | 'language' | 'domain' | 'condition' | 'soft';
export type FitStatus = 'met' | 'partial' | 'missing' | 'unknown';
export type FitImportance = 'must' | 'nice';
export type FitDimensionKey = 'skill' | 'experience' | 'education' | 'language' | 'domain';

/**
 * Where the resume shows a requirement is met.
 * skill: a skill name from a site profile or the local profile. experience / education: an entry ref such as "jobvision:exp:2".
 * language: a language name from a profile.
 */
export interface FitEvidence {
  type: 'skill' | 'experience' | 'education' | 'language';
  ref: string;
}

/** One requirement as the model read it from the ad. */
export interface FitRequirementInput {
  /** Words copied from the ad (description, skills, requirements or employer criteria). */
  quote: string;
  /** A short name for the requirement, in the report's language. */
  label: string;
  category: FitCategory;
  importance: FitImportance;
  status: FitStatus;
  evidence?: FitEvidence[];
  /** For a years requirement ("at least 7 years"): the server counts the years from the dated entries given as evidence. */
  minYears?: number;
  note?: string;
}

export interface AssessedRequirement {
  quote: string;
  label: string;
  category: FitCategory;
  importance: FitImportance;
  /** The status after the server's checks. */
  status: FitStatus;
  /** What the model said, when the server changed it. */
  statusGiven?: FitStatus;
  scored: boolean;
  evidence: Array<FitEvidence & { text: string }>;
  minYears?: number;
  /** Years counted from the evidence entries, overlapping periods counted once. */
  years?: number;
  note?: string;
}

export interface FitDimension {
  key: FitDimensionKey;
  label: string;
  /** Share of the total score, 0-100 after normalising. */
  weight: number;
  weightSource: 'employer' | 'default';
  /** 0-100; null when nothing in this dimension could be scored. */
  score: number | null;
  counts: Record<FitStatus, number>;
}

export interface FitFlag {
  kind: 'quote_not_found' | 'unsupported_claim' | 'bad_evidence' | 'years_from_dates' | 'not_judged' | 'undated_entry';
  label: string;
  message: string;
}

export interface FitQuestion {
  label: string;
  quote: string;
  kind: 'condition' | 'soft' | 'unknown';
  ask: string;
}

export interface FitResult {
  job: { site: Site; id: string; title: string; company: string; url: string };
  /** 0-100: how much of the ad's requirements the resume covers. Not a hiring chance or a rank. */
  score: number;
  /** The weighted average before the must-have cap. */
  rawScore: number;
  cap: { value: number; reason: string } | null;
  meaning: string;
  /** Two or three sentences the model wrote; free text the server cannot check. */
  summary?: string;
  dimensions: FitDimension[];
  requirements: AssessedRequirement[];
  /** Must-have requirements the resume does not show. */
  gaps: string[];
  strengths: string[];
  questions: FitQuestion[];
  flags: FitFlag[];
  /** Share of the employer's own criteria weights (Jobvision) that this assessment used; null when the site gives none. */
  employerWeights: { used: number; total: number; unscoredCriteria: string[] } | null;
}
