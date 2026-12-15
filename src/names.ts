import { canonicalWords } from './rank.ts';
import { normKey, tokens } from './text.ts';
import type { FilterOption } from './types.ts';

/** Words that say what kind of organisation it is, not which one. */
const GENERIC = new Set(['شرکت', 'گروه', 'موسسه', 'مؤسسه', 'موسسهی', 'آموزشگاه', 'هلدینگ', 'سهامی', 'خاص', 'عام']);

/** The words that identify a company. */
export const companyWords = (s: string): string[] => tokens(s.replace(/-/g, ' ')).map(normKey).filter((w) => w && !GENERIC.has(w));

/** Whether `part` appears in `whole` as consecutive whole words. */
export function containsRun(whole: string[], part: string[]): boolean {
  if (!part.length || part.length > whole.length) return false;
  for (let i = 0; i + part.length <= whole.length; i++) if (part.every((w, j) => whole[i + j] === w)) return true;
  return false;
}

/**
 * Finds a site's own option (category, industry, occupation, ...) for a name the user or model wrote.
 * An exact name gives that option alone; otherwise every option that contains the words.
 */
export function matchOptions<T extends FilterOption>(query: string, options: readonly T[]): T[] {
  const key = normKey(query);
  if (!key) return [];
  const exact = options.filter((o) => [o.label, o.labelEn, o.value].some((n) => n && normKey(n) === key));
  if (exact.length) return exact.slice(0, 1);
  const q = canonicalWords(query);
  return options.filter((o) => containsRun(canonicalWords(o.label), q) || Boolean(o.labelEn && containsRun(canonicalWords(o.labelEn), q)));
}

/** Every option matched by any of the names, once each. */
export function matchAny<T extends FilterOption>(names: readonly string[], options: readonly T[]): T[] {
  return [...new Set(names.flatMap((n) => matchOptions(n, options)))];
}

/** The warning for a site that cannot apply a narrowing filter and is therefore left out of the search. */
export const leftOut = (site: string, why: string): string => `${site} از این جست‌وجو کنار گذاشته شد: ${why}`;
