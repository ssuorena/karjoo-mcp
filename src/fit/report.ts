import { esc, faDigits, fonts, isolator } from '../resume/render.ts';
import type { AssessedRequirement, FitResult, FitStatus } from './types.ts';

const iso = isolator('fa');
const num = (n: number, digits = 0) => faDigits((Math.round(n * 10 ** digits) / 10 ** digits).toString()).replace('.', '٫');

const STATUS: Record<FitStatus, { word: string; cls: string }> = {
  met: { word: 'دارید', cls: 'met' },
  partial: { word: 'تا حدی', cls: 'partial' },
  missing: { word: 'ندارید', cls: 'missing' },
  unknown: { word: 'نامعلوم', cls: 'unknown' },
};
const ORDER: FitStatus[] = ['met', 'partial', 'missing', 'unknown'];
const CATEGORY_LABEL: Record<AssessedRequirement['category'], string> = {
  skill: 'مهارت', experience: 'سابقه', leadership: 'رهبری', education: 'تحصیلات', language: 'زبان', domain: 'حوزه', condition: 'شرط شخصی', soft: 'ویژگی فردی',
};
const CATEGORY_ORDER: AssessedRequirement['category'][] = ['skill', 'experience', 'leadership', 'education', 'language', 'domain', 'condition', 'soft'];

/** One row per dimension: name, a bar against 100 and the figure. */
function meters(r: FitResult): string {
  const W = 320;
  const rows = r.dimensions.map((d) => {
    const weight = d.score == null ? 'حساب نشد' : `وزن ${num(d.weight)}٪ · ${d.weightSource === 'employer' ? 'از معیار کارفرما' : 'پیش‌فرض'}`;
    if (d.score == null) {
      return `<div class="meter"><div class="mname">${esc(d.label)}<small>${weight}</small></div><div class="mbar none">از رزومه قابل سنجش نبود</div><div class="mval">–</div></div>`;
    }
    const w = Math.max(0, Math.min(W, (d.score / 100) * W));
    const label = `${d.label}: ${num(d.score)} از ۱۰۰`;
    return `<div class="meter"><div class="mname">${esc(d.label)}<small>${weight}</small></div>
<svg class="mbar" viewBox="0 0 ${W} 12" preserveAspectRatio="none" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>
<rect class="track" x="0" y="0" width="${W}" height="12" rx="6"/>${w > 0 ? `<rect class="fill" x="${W - w}" y="0" width="${w}" height="12" rx="6"/>` : ''}</svg>
<div class="mval">${num(d.score)}</div></div>`;
  });
  return `<div class="meters">${rows.join('')}</div>`;
}

/** One whole (all requirements) split by status: a tall segmented bar with the count printed on each block. */
function statusBar(r: FitResult): string {
  const counts = ORDER.map((s) => ({ s, n: r.requirements.filter((x) => x.status === s).length })).filter((c) => c.n > 0);
  const total = counts.reduce((a, c) => a + c.n, 0);
  if (!total) return '';
  const segs = counts.map((c) => {
    const st = STATUS[c.s];
    const share = c.n / total;
    return `<div class="seg ${st.cls}" title="${esc(`${st.word}: ${num(c.n)} نیازمندی`)}" style="flex:${c.n}">${share >= 0.1 ? num(c.n) : ''}</div>`;
  });
  const aria = counts.map((c) => `${STATUS[c.s].word} ${num(c.n)}`).join('، ');
  const legend = counts.map((c) => `<span class="key"><i class="sw ${STATUS[c.s].cls}"></i>${STATUS[c.s].word} ${num(c.n)}</span>`).join('');
  return `<div class="statusbar" role="img" aria-label="${esc(`وضعیت ${num(total)} نیازمندی: ${aria}`)}">${segs.join('')}</div><div class="legend">${legend}</div>`;
}

function evidenceCell(x: AssessedRequirement): string {
  const parts: string[] = [];
  if (x.minYears != null && x.years != null) parts.push(`<strong>${num(x.years, 1)} سال</strong> از ${num(x.minYears)} سال لازم`);
  const items = x.evidence.map((e) => (e.type === 'experience' || e.type === 'education' ? esc(faDigits(e.text)) : iso(e.text)));
  if (items.length > 3) parts.push(`<details><summary>${num(items.length)} سابقه</summary>${items.join('<br>')}</details>`);
  else parts.push(...items);
  if (x.note) parts.push(`<span class="note">${iso(x.note)}</span>`);
  return parts.join('<br>') || '<span class="muted">–</span>';
}

function table(r: FitResult): string {
  const rows = [...r.requirements]
    .sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || Number(a.importance === 'nice') - Number(b.importance === 'nice'))
    .map((x) => {
      const st = STATUS[x.status];
      const changed = x.statusGiven && x.statusGiven !== x.status ? `<small>ارزیاب گفته بود: ${STATUS[x.statusGiven].word}</small>` : '';
      return `<tr class="req ${st.cls}"><td>${iso(x.label)}<small>${CATEGORY_LABEL[x.category]}</small></td><td>${x.importance === 'must' ? 'ضروری' : 'امتیازی'}</td><td class="st"><i class="sw ${st.cls}"></i>${st.word}${changed}</td><td>${evidenceCell(x)}</td><td class="quote">${iso(x.quote)}</td></tr>`;
    });
  return `<div class="scroll"><table><thead><tr><th>نیازمندی</th><th>اهمیت</th><th>وضعیت</th><th>از رزومه‌ی شما</th><th>متن آگهی</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

/** Must-haves the resume only partly shows: what the employer is likely to ask about. */
function interview(r: FitResult): string {
  const items = r.requirements.filter((x) => x.scored && x.importance === 'must' && x.status === 'partial');
  if (!items.length) return '';
  return `<div class="card"><h2>برای مصاحبه آماده شوید</h2><p class="muted">این ضروری‌ها در رزومه‌تان فقط تا حدی دیده می‌شوند؛ احتمالاً درباره‌شان می‌پرسند.</p><ul>${items.map((x) => `<li><strong>${iso(x.label)}</strong>${x.note ? `: ${iso(x.note)}` : ''}</li>`).join('')}</ul></div>`;
}

const list = (items: string[]) => (items.length ? `<ul>${items.map((i) => `<li>${iso(i)}</li>`).join('')}</ul>` : '');

/** A self-contained Persian report (no scripts, no network): score, dimensions, status split and the full requirement table. */
export function renderFitReport(r: FitResult): string {
  const capLine = r.cap
    ? `<p class="cap">سقف امتیاز: ${num(r.cap.value)}، چون ${esc(r.cap.reason)}.${r.rawScore > r.cap.value ? ` میانگین وزنی بدون سقف ${num(r.rawScore)} بود.` : ''}</p>`
    : '';
  const ew = r.employerWeights;
  const weightsNote = ew
    ? `<p class="muted">وزن‌ها: ${num(ew.used)} واحد از ${num(ew.total)} واحد وزنِ معیارهای کارفرما در جاب‌ویژن به‌کار رفت و بقیه‌ی بخش‌ها وزن پیش‌فرض گرفتند.${ew.unscoredCriteria.length ? ` این معیارهای کارفرما سنجیده نشدند: ${ew.unscoredCriteria.map(esc).join('، ')}.` : ''}</p>`
    : '<p class="muted">این سایت وزن معیارها را نمی‌دهد؛ وزن‌ها پیش‌فرض‌اند.</p>';
  const questions = r.questions.length
    ? `<section><h2>چیزهایی که باید خودتان بگویید یا بررسی کنید</h2><ul>${r.questions.map((q) => `<li><strong>${iso(q.label)}</strong>: ${esc(q.ask)}</li>`).join('')}</ul></section>`
    : '';
  const flags = r.flags.length
    ? `<section><h2>یادداشت‌های بررسی</h2><ul class="muted">${r.flags.map((f) => `<li>${iso(f.label)}: ${iso(f.message)}</li>`).join('')}</ul></section>`
    : '';
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(`تناسب با ${r.job.title}`)}</title>
<style>
${fonts()}
:root{color-scheme:light;--surface:#ffffff;--page:#f9f9f9;--ink:#191919;--ink2:#666666;--grid:#e7e7e7;--border:rgba(11,11,11,.10);
--track:#cce3fd;--fill:#257de0;--met:#0aac23;--partial:#fbb315;--missing:#dc3c3d;--unknown:#c2c2c2;--unknown-ink:#0b0b0b}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--surface:#191919;--page:#0b0b0b;--ink:#efefef;--ink2:#9c9c9c;--grid:#303030;--border:rgba(255,255,255,.10);
--track:#0e3d7e;--fill:#338ced;--unknown:#474747;--unknown-ink:#efefef}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font-family:Vazirmatn,system-ui,sans-serif;font-size:15px;line-height:1.7}
.viz-root{max-width:980px;margin:0 auto;padding:24px 16px 48px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px 24px;margin-bottom:16px}
h1{font-size:20px;margin:0}
h2{font-size:16px;margin:0 0 12px}
.sub{color:var(--ink2);margin:2px 0 0}
a{color:var(--fill)}
.hero{display:flex;gap:24px;align-items:center;flex-wrap:wrap}
.score{font-size:56px;font-weight:700;line-height:1}
.score small{font-size:16px;font-weight:400;color:var(--ink2);margin-inline-start:6px}
.cap{margin:4px 0 0}
.summary{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--grid)}
.muted,small{color:var(--ink2)}
small{display:block;font-size:12px}
.meters{display:grid;gap:12px}
.meter{display:grid;grid-template-columns:170px 1fr 44px;gap:12px;align-items:center}
.mbar{width:100%;height:12px;display:block}
.mbar.none{height:auto;font-size:13px;color:var(--ink2)}
.mval{font-weight:700;text-align:left}
.track{fill:var(--track)}.fill{fill:var(--fill)}
.statusbar{display:flex;gap:2px;height:28px}
.seg{border-radius:4px;min-width:4px;font-size:13px;font-weight:700;line-height:28px;padding:0 6px;color:#ffffff;white-space:nowrap}
.seg.met{background:var(--met)}.seg.partial{background:var(--partial);color:#0b0b0b}.seg.missing{background:var(--missing)}.seg.unknown{background:var(--unknown);color:var(--unknown-ink)}
.legend{display:flex;gap:16px;margin-top:8px;color:var(--ink2);font-size:13px;flex-wrap:wrap}
.key{display:inline-flex;align-items:center;gap:6px}
.sw{display:inline-block;width:10px;height:10px;border-radius:3px;flex:none}
.sw.met{background:var(--met)}.sw.partial{background:var(--partial)}.sw.missing{background:var(--missing)}.sw.unknown{background:var(--unknown)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
ul{margin:0;padding-inline-start:20px}
main,.card{min-width:0}
.scroll{overflow-x:auto}
section+section{margin-top:16px}.two section+section{margin-top:0}
details summary{cursor:pointer;color:var(--fill)}
table{width:100%;min-width:640px;border-collapse:collapse;font-size:14px}
th{text-align:start;font-weight:700;color:var(--ink2);font-size:13px;border-bottom:1px solid var(--grid);padding:6px 8px}
td{border-bottom:1px solid var(--grid);padding:8px;vertical-align:top}
td.st{white-space:nowrap}
td.st .sw{margin-inline-end:6px}
td.quote{color:var(--ink2);font-size:13px;max-width:280px}
.note{color:var(--ink2)}
@media (max-width:720px){.meter{grid-template-columns:1fr 40px}.meter .mbar{grid-column:1/-1;grid-row:2}.two{grid-template-columns:1fr}td.quote{display:none}table{min-width:0}.card{padding:16px}.score{font-size:44px}}
@media print{body{background:#fff}.card{break-inside:avoid;border-color:#ddd}}
</style></head>
<body><main class="viz-root">
<div class="card"><h1>${iso(r.job.title)}</h1><p class="sub">${iso(r.job.company)} · <a href="${esc(r.job.url)}">صفحه‌ی آگهی</a></p></div>
<div class="card"><div class="hero"><div class="score">${num(r.score)}<small>از ۱۰۰</small></div><div><p style="margin:0">${esc(r.meaning)}</p>${capLine}</div></div>${r.summary ? `<p class="summary">${iso(r.summary)}</p>` : ''}</div>
<div class="card"><h2>بخش‌ها</h2>${meters(r)}${weightsNote}</div>
<div class="card"><h2>وضعیت نیازمندی‌ها</h2>${statusBar(r)}</div>
<div class="card two"><section><h2>ضروری‌هایی که در رزومه نیست</h2>${list(r.gaps) || '<p class="muted">هیچ</p>'}</section><section><h2>نقاط قوت</h2>${list(r.strengths) || '<p class="muted">هیچ</p>'}</section></div>
${interview(r)}
${questions || flags ? `<div class="card">${questions}${flags}</div>` : ''}
<div class="card"><h2>همه‌ی نیازمندی‌ها</h2>${table(r)}</div>
</main></body></html>`;
}
