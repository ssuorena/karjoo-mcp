import type { AccountProfile } from '../account/types.ts';
import type { Profile } from '../types.ts';
import { normKey } from '../text.ts';
import { skillKey } from '../rank.ts';
import type { HonestyFlag, HonestyResult, ResolvedEducation, ResolvedExperience, TailoredResume } from './types.ts';

type Kind = HonestyFlag['kind'];

/**
 * Compares a tailored resume with the user's real profiles. Nothing in it may come from anywhere else.
 * Names are compared with the profile's own names in the resume's language (Jobvision keeps English ones too).
 * Where the profile has no name in that language, the model's translation is shown beside the original.
 * Bullets, summary and headline are free text and cannot be checked here.
 */
export function checkHonesty(resume: TailoredResume, sources: AccountProfile[], local?: Profile | null): HonestyResult {
  const lang = resume.language;
  const blocking: string[] = [];
  const flags: HonestyFlag[] = [];
  const exps = new Map(sources.flatMap((s) => s.experiences.map((e) => [e.ref, e] as const)));
  const edus = new Map(sources.flatMap((s) => s.educations.map((e) => [e.ref, e] as const)));
  const known = new Set([...sources.flatMap((s) => s.skills.map((k) => k.name)), ...(local?.skills ?? []).map((k) => k.name)].map(skillKey));

  /** The value to print, and a flag when the model changed it. */
  const pick = (given: string | undefined, original: string | null, english: string | null | undefined, kind: Kind, label: string): string | null => {
    const ref = lang === 'en' ? (english ?? null) : original;
    const g = given?.trim();
    if (!g) return ref ?? original;
    if (ref) {
      if (normKey(g) !== normKey(ref)) flags.push({ kind, detail: `${label}: «${ref}» به «${g}» تغییر کرده است.` });
    } else if (original && normKey(g) !== normKey(original)) {
      flags.push({ kind: 'translated', detail: `${label}: «${original}» به «${g}» ترجمه شده است؛ درستی ترجمه را ببینید.` });
    }
    return g;
  };

  const unlisted = resume.skills.filter((s) => !known.has(skillKey(s)));
  if (unlisted.length) flags.push({ kind: 'unlisted_skill', detail: `این مهارت‌ها در هیچ‌کدام از پروفایل‌های شما ثبت نشده‌اند: ${unlisted.join('، ')}` });

  const seen = new Set<string>();
  const experiences: ResolvedExperience[] = [];
  for (const x of resume.experiences) {
    const src = exps.get(x.ref);
    if (!src) {
      blocking.push(`سابقه‌ی کاری ${x.ref} در پروفایل شما نیست؛ فقط سابقه‌های واقعی رزومه را می‌شود آورد.`);
      continue;
    }
    if (seen.has(x.ref)) flags.push({ kind: 'duplicate_entry', detail: `${src.company} دو بار آمده است.` });
    seen.add(x.ref);
    const company = pick(x.company, src.company, src.en?.company, 'renamed_company', 'شرکت') ?? src.company;
    const role = pick(x.role, src.role, src.en?.role, 'renamed_role', 'عنوان شغلی') ?? src.role;
    experiences.push({ ref: x.ref, company, role, start: src.start, end: src.end, current: src.current, bullets: x.bullets ?? [], source: { company: src.company, role: src.role } });
  }

  const educations: ResolvedEducation[] = [];
  for (const x of resume.educations) {
    const src = edus.get(x.ref);
    if (!src) {
      blocking.push(`سابقه‌ی تحصیلی ${x.ref} در پروفایل شما نیست.`);
      continue;
    }
    educations.push({
      ref: x.ref,
      field: pick(x.field, src.field, src.en?.field, 'renamed_education', 'رشته') ?? src.field,
      institute: pick(x.institute, src.institute, src.en?.institute, 'renamed_education', 'دانشگاه'),
      level: pick(x.level, src.level, src.en?.level, 'renamed_education', 'مقطع'),
      start: src.start,
      end: src.end,
      ongoing: src.ongoing,
    });
  }

  const langs = sources.flatMap((s) => s.languages);
  for (const l of resume.languages ?? []) {
    const src = langs.find((s) => [s.name, s.en?.name].some((n) => n && normKey(n) === normKey(l.name)));
    if (!src) {
      flags.push({ kind: 'unlisted_language', detail: `زبان «${l.name}» در پروفایل‌های شما نیست.` });
      continue;
    }
    if (!l.level) continue;
    const ref = lang === 'en' ? (src.en?.level ?? null) : src.level;
    if (ref && normKey(ref) !== normKey(l.level)) flags.push({ kind: 'changed_language_level', detail: `سطح ${src.name} در پروفایل «${ref}» است، نه «${l.level}».` });
    else if (!ref && src.level && normKey(src.level) !== normKey(l.level)) flags.push({ kind: 'translated', detail: `سطح ${src.name}: «${src.level}» به «${l.level}» ترجمه شده است.` });
  }

  if (lang === 'en') {
    const persian = /[؀-ۿ]/;
    const left = [
      resume.headline,
      resume.summary ?? '',
      ...experiences.flatMap((e) => [e.company, e.role, ...e.bullets]),
      ...educations.flatMap((e) => [e.field, e.institute ?? '', e.level ?? '']),
      ...(resume.languages ?? []).flatMap((l) => [l.name, l.level ?? '']),
    ].filter((t) => persian.test(t));
    if (left.length) flags.push({ kind: 'untranslated', detail: `این بخش‌ها در رزومه‌ی انگلیسی هنوز فارسی‌اند: ${left.slice(0, 5).map((t) => `«${t.slice(0, 40)}»`).join('، ')}${left.length > 5 ? ` و ${left.length - 5} مورد دیگر` : ''}` });
  }
  return { blocking, flags, resolved: { experiences, educations } };
}
