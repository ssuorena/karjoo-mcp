/**
 * A resume the model tailored for one job. It may choose, order and reword, but every job and education entry
 * points by `ref` to an entry of the user's real profile; dates always come from that profile.
 */
export interface TailoredResume {
  language: 'fa' | 'en';
  headline: string;
  summary?: string;
  skills: string[];
  experiences: Array<{ ref: string; company?: string; role?: string; bullets?: string[] }>;
  educations: Array<{ ref: string; field?: string; institute?: string; level?: string }>;
  languages?: Array<{ name: string; level?: string | null }>;
}

export interface ResolvedExperience {
  ref: string;
  company: string;
  role: string;
  start: string | null;
  end: string | null;
  current: boolean;
  bullets: string[];
  /** The entry as the profile has it, shown next to a reworded one in the preview. */
  source: { company: string; role: string };
}

export interface ResolvedEducation {
  ref: string;
  field: string;
  institute: string | null;
  level: string | null;
  start: number | null;
  end: number | null;
  ongoing: boolean;
}

export interface HonestyFlag {
  kind: 'unlisted_skill' | 'renamed_company' | 'renamed_role' | 'renamed_education' | 'translated' | 'unlisted_language' | 'changed_language_level' | 'duplicate_entry' | 'untranslated';
  detail: string;
}

export interface HonestyResult {
  /** Problems that stop the resume from being made: an entry that is not in any profile. */
  blocking: string[];
  /** Things the user must look at in the preview before using the resume. */
  flags: HonestyFlag[];
  resolved: { experiences: ResolvedExperience[]; educations: ResolvedEducation[] };
}
