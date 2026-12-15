const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toLatinDigits(s: string): string {
  return s.replace(/[۰-۹٠-٩]/g, (ch) => {
    const p = PERSIAN_DIGITS.indexOf(ch);
    return String(p >= 0 ? p : ARABIC_DIGITS.indexOf(ch));
  });
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '‌', zwj: '‍',
  laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', rlm: '‏', lrm: '‎',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Decode entities, collapse whitespace, trim. Keeps ZWNJ, which is part of correct Persian spelling. */
export function cleanText(s: string): string {
  return decodeEntities(s).replace(/[ \t\r\n ]+/g, ' ').trim();
}

function unifyLetters(s: string): string {
  return s.replace(/ي|ى/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه').replace(/[أإآ]/g, 'ا').replace(/[ً-ٟـ]/g, '');
}

/** A comparison key: same text gives the same key regardless of spacing, ZWNJ, case, digits or Arabic/Persian letter forms. */
export function normKey(s: string): string {
  return unifyLetters(toLatinDigits(decodeEntities(s))).toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '');
}

/** Lower-cased words of a text, for matching skills and roles. */
export function tokens(s: string): string[] {
  return unifyLetters(toLatinDigits(decodeEntities(s)))
    .toLowerCase()
    .replace(/‌/g, ' ')
    .split(/[^\p{L}\p{N}+#.]+/u)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);
}

export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr|section)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(withBreaks)
    .split('\n')
    .map((line) => line.replace(/[ \t\r ]+/g, ' ').trim())
    .filter((line) => line !== '' && line !== '-')
    .join('\n');
}

/** First amount in a text such as "از ۳۰,۰۰۰,۰۰۰ تومان", as a number. */
export function parseTomanAmount(s: string): number | null {
  const m = toLatinDigits(s).match(/\d[\d,٬.]*/);
  if (!m) return null;
  const n = Number(m[0].replace(/[,٬.]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * Jobvision stamps times either with a false "Z" or with no zone at all; both are Tehran wall-clock times.
 * Iran has used a fixed +03:30 offset since 2022.
 */
export function tehranTime(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  if (/[+-]\d\d:\d\d$/.test(value)) return value;
  return value.replace(/Z$/, '') + '+03:30';
}
