<p align="center">
  <img src="docs/images/banner.png" width="100%" alt="karjoo-mcp: a page of Persian job classifieds with one ad circled in blue pen">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/karjoo-mcp"><img src="https://img.shields.io/npm/v/karjoo-mcp?color=1f45b8" alt="npm version"></a>
  <a href="https://github.com/ssuorena/karjoo-mcp/actions/workflows/test.yml"><img src="https://github.com/ssuorena/karjoo-mcp/actions/workflows/test.yml/badge.svg" alt="Test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1c2624" alt="MIT license"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%3E%3D22.13-1c2624" alt="Node.js 22.13 or newer"></a>
</p>

<p align="center"><b>English</b> | <a href="#persian">فارسی</a></p>

# karjoo-mcp

*Karjoo* (کارجو) is Persian for "job seeker". This MCP server lets Claude and other AI assistants search **Jobvision, Jobinja and IranTalent** at the same time, check how well you fit an ad, find out what the job pays and prepare your application. You press the send button yourself.

```bash
claude mcp add --scope user karjoo -- npx -y karjoo-mcp
```

Open a new session and ask: *"What can I do with karjoo?"* Searching needs no account.

## Ask in your own words

> **You:** Find remote front-end jobs on all three sites and rank them for me.

| Score | Job | Site | Why |
|---|---|---|---|
| 86 | Senior front-end developer, Company A | Jobvision | React, TypeScript and 4 years match |
| 74 | Front-end developer, Company B | Jobinja | Skills match; asks for Vue as well |
| 61 | Full-stack developer, Company C | IranTalent | Front-end part matches; Node.js is missing |

> **You:** How well do I fit the first one?

<sub>An illustration with invented jobs. Your assistant writes the answer in your language.</sub>

## Know your fit before you apply

Every requirement in the ad is checked against evidence in your resume. The server counts years of experience from your dates and refuses claims your resume does not support. You get a report (in Persian) that shows what you have, what is missing and what to prepare for the interview.

<p align="center">
  <img src="docs/images/fit-report.png" width="680" alt="Fit report in Persian: 78 out of 100, a bar for each area, and the count of requirements met, partly met, missing and unknown">
</p>

## A resume for each ad, in Persian or English

The same real history, ordered for the job in front of you and saved as a PDF. Every job and degree must point to a real entry in your profile, so none can be made up. Your assistant writes the bullet points, so read them before you send.

<table>
  <tr>
    <td width="50%"><img src="docs/images/resume-en.png" alt="Sample resume in English"></td>
    <td width="50%"><img src="docs/images/resume-fa.png" alt="Sample resume in Persian, right to left"></td>
  </tr>
</table>

<sub>Made by karjoo's own code. The person, the companies and the ad are invented.</sub>

## What else you can ask

| | Try this |
|---|---|
| **New ads only** | "Save this search and tell me each day what is new." |
| **Salaries** | "What does a data science specialist earn? Name each source." |
| **Companies** | "What is it like to work and interview at Snapp?" |
| **Your applications** | "Any news on my applications? Any interview invitations?" |
| **The market** | "Which skills do open ads ask for most?" |
| **Public-sector hiring** | "What are the latest hiring notices from banks and ministries?" |
| **No resume yet** | "I have no resume. Interview me and build my profile." |

There are 33 tools and 5 ready-made prompts. The full list is in the [guide](docs/guide.en.md#tools).

## You stay in control

- **It never sends an application.** It opens the ad in your browser; you press send.
- **It never sees your password.** You log in yourself in a browser window. Only the login session is kept, encrypted, on your computer.
- **It keeps your profile on your computer.** The job sites only receive the search.
- **It does not edit your resume on the sites**, and it does not work around a site that refuses a request.

## Install

You need Node.js 22.13 or newer. To connect an account you also need Google Chrome or Microsoft Edge.

**Claude Code:** the command at the top of this page.

**Claude Desktop, Cursor, Antigravity:** add this to the app's MCP settings file:

```json
{
  "mcpServers": {
    "karjoo": {
      "command": "npx",
      "args": ["-y", "karjoo-mcp"]
    }
  }
}
```

**ChatGPT:** needs HTTP mode and a tunnel. See the [guide](docs/guide.en.md#chatgpt-http-mode).

Claude Code is tested. The other apps use the same standard but have not been tested yet. If an app cannot find `npx`, see [this fix](docs/guide.en.md#if-npx-is-not-found).

## Connect an account (optional)

Search, salaries and company information need no account. For your applications and resume, ask "connect my Jobvision account", or run:

```bash
npx -y karjoo-mcp login jobvision
```

A browser window opens and you log in there. Logging in with Google does not work in that window; the [guide](docs/guide.en.md#if-you-log-in-with-google) shows another way.

## Skills for Claude

Three skills come with the package: `karjoo-apply`, `karjoo-daily` and `karjoo-interview`. To install them in Claude Code:

```bash
npm install -g karjoo-mcp
```

```bash
cp -r "$(npm root -g)"/karjoo-mcp/skills/* ~/.claude/skills/
```

## Privacy

Your profile, drafts and logins stay on your computer. Your profile is never sent to the job sites; they only receive the search. What your AI assistant reads is handled by that assistant's own provider.

## Unofficial, for personal use

This project is not affiliated with or approved by Jobvision, Jobinja, IranTalent or Tajrobewiki. It uses the same undocumented APIs and pages their websites use, so it can break without notice. It is meant for one person, on their own computer, with their own account. Following each site's terms is your responsibility: [Jobvision's terms](https://jobvision.ir/terms) and IranTalent's terms both restrict republishing site data and storing it for more than one user without written permission. Do not use it to collect or republish data.

Up to version 0.6 this package was called `iran-jobs-mcp`. It is not related to the Python project of that name on PyPI, [sepehr071/iran-jobs-mcp](https://github.com/sepehr071/iran-jobs-mcp). Ideas for several 0.7 features came from that project; none of its code is used here.

## Help improve it

Did something break, or is something missing? [Open an issue](https://github.com/ssuorena/karjoo-mcp/issues/new/choose) in English or Persian. To change the code, read [CONTRIBUTING](CONTRIBUTING.md). If karjoo helps you, a star helps other job seekers find it.

License: [MIT](LICENSE). The bundled Vazirmatn font has its own licence (OFL).

---

<a id="persian"></a>

<div dir="rtl">

## کارجو، به فارسی

این سرور MCP به Claude و دستیارهای هوش مصنوعی دیگر امکان می‌دهد هم‌زمان در **جاب‌ویژن، جابینجا و ایران‌تلنت** جست‌وجو کنند، ببینند چقدر به یک آگهی می‌خورید، حقوق آن شغل را پیدا کنند و درخواستتان را آماده کنند. دکمه‌ی ارسال را خودتان می‌زنید.

</div>

```bash
claude mcp add --scope user karjoo -- npx -y karjoo-mcp
```

<div dir="rtl">

یک سشن تازه باز کنید و بپرسید: «با karjoo چه کارهایی می‌شود کرد؟» جست‌وجو حساب کاربری نمی‌خواهد.

### به زبان خودتان بپرسید

> **شما:** آگهی‌های دورکاری فرانت‌اند را در هر سه سایت پیدا کن و برایم رتبه‌بندی کن.

| امتیاز | شغل | سایت | چرا |
|---|---|---|---|
| ۸۶ | توسعه‌دهنده‌ی ارشد فرانت‌اند، شرکت الف | جاب‌ویژن | React و TypeScript و ۴ سال سابقه را دارید |
| ۷۴ | توسعه‌دهنده‌ی فرانت‌اند، شرکت ب | جابینجا | مهارت‌ها می‌خورد؛ Vue هم خواسته است |
| ۶۱ | توسعه‌دهنده‌ی فول‌استک، شرکت ج | ایران‌تلنت | بخش فرانت‌اند می‌خورد؛ Node.js را ندارید |

> **شما:** چقدر به اولی می‌خورم؟

<sub>نمونه‌ی نمایشی با آگهی‌های ساختگی.</sub>

### پیش از ارسال، تناسبتان را بدانید

هر نیازمندی آگهی با شاهدی از رزومه‌ی شما سنجیده می‌شود. سرور سال‌های سابقه را از روی تاریخ‌ها می‌شمارد و ادعایی را که در رزومه پشتوانه ندارد نمی‌پذیرد. گزارش می‌گوید چه دارید، چه کم دارید و برای مصاحبه روی چه چیزی آماده شوید.

<p align="center">
  <img src="docs/images/fit-report.png" width="680" alt="گزارش تناسب: ۷۸ از ۱۰۰، با نمودار هر بخش و شمار نیازمندی‌هایی که دارید، تا حدی دارید و ندارید">
</p>

### برای هر آگهی یک رزومه، فارسی یا انگلیسی

همان سابقه‌ی واقعی شما، مرتب‌شده برای همان شغل و ذخیره‌شده به‌صورت PDF. هر سابقه‌ی کاری و تحصیلی باید به یک مورد واقعی در پروفایلتان اشاره کند، پس سابقه‌ی ساختگی وارد آن نمی‌شود. متن زیر هر سابقه را دستیارتان می‌نویسد؛ پیش از ارسال آن را بخوانید.

<table>
  <tr>
    <td width="50%"><img src="docs/images/resume-fa.png" alt="نمونه‌ی رزومه‌ی فارسی"></td>
    <td width="50%"><img src="docs/images/resume-en.png" alt="نمونه‌ی رزومه‌ی انگلیسی"></td>
  </tr>
</table>

<sub>خروجی کد خود karjoo است. شخص، شرکت‌ها و آگهی ساختگی‌اند.</sub>

### چه چیزهای دیگری می‌شود پرسید

| | بنویسید |
|---|---|
| **فقط آگهی‌های تازه** | «این جست‌وجو را ذخیره کن و هر روز بگو چه چیزی تازه است.» |
| **حقوق** | «حقوق کارشناس علوم داده چقدر است؟ منبع هر عدد را بگو.» |
| **شرکت‌ها** | «کار و مصاحبه در اسنپ چطور است؟» |
| **درخواست‌های شما** | «از درخواست‌هایم چه خبر؟ دعوت به مصاحبه دارم؟» |
| **بازار کار** | «آگهی‌های باز بیشتر چه مهارت‌هایی می‌خواهند؟» |
| **استخدام دولتی** | «تازه‌ترین خبرهای استخدام بانک‌ها و وزارتخانه‌ها چیست؟» |
| **هنوز رزومه ندارید** | «رزومه ندارم. با من مصاحبه کن و پروفایلم را بساز.» |

در مجموع ۳۳ ابزار و ۵ prompt آماده دارد. فهرست کامل در [راهنما](docs/guide.fa.md#ابزارها) است.

### اختیار با شماست

- **هیچ‌وقت خودش رزومه نمی‌فرستد.** صفحه‌ی آگهی را در مرورگرتان باز می‌کند و ارسال با خودتان است.
- **رمزتان را نمی‌بیند.** خودتان در پنجره‌ی مرورگر وارد می‌شوید. فقط نشست ورود، رمزنگاری‌شده، روی سیستم شما می‌ماند.
- **پروفایلتان روی سیستم خودتان می‌ماند.** سایت‌های کاریابی فقط خود جست‌وجو را می‌گیرند.
- **رزومه‌ی روی سایت‌ها را ویرایش نمی‌کند** و اگر سایتی درخواستی را رد کند، دورش نمی‌زند.

### نصب

به Node.js نسخه‌ی ۲۲٫۱۳ یا بالاتر نیاز دارید. برای وصل کردن حساب، Google Chrome یا Microsoft Edge هم لازم است.

**Claude Code:** همان دستور بالای این بخش.

**Claude Desktop، Cursor و Antigravity:** این را به فایل تنظیمات MCP برنامه اضافه کنید:

</div>

```json
{
  "mcpServers": {
    "karjoo": {
      "command": "npx",
      "args": ["-y", "karjoo-mcp"]
    }
  }
}
```

<div dir="rtl">

**ChatGPT:** حالت HTTP و یک تونل می‌خواهد. [راهنما](docs/guide.fa.md#chatgpt-حالت-http) را ببینید.

Claude Code تست شده است. برنامه‌های دیگر از همین استاندارد استفاده می‌کنند ولی هنوز تست نشده‌اند. اگر برنامه‌ای `npx` را پیدا نکرد، [این راه](docs/guide.fa.md#claude-desktop-cursor-و-antigravity) را ببینید.

### وصل کردن حساب (اختیاری)

جست‌وجو، حقوق و اطلاعات شرکت‌ها حساب نمی‌خواهند. برای درخواست‌ها و رزومه‌تان بگویید «حساب جاب‌ویژن من را وصل کن»، یا این را اجرا کنید:

</div>

```bash
npx -y karjoo-mcp login jobvision
```

<div dir="rtl">

یک پنجره‌ی مرورگر باز می‌شود و همان‌جا وارد می‌شوید. ورود با گوگل در آن پنجره کار نمی‌کند؛ [راهنما](docs/guide.fa.md#اگر-با-گوگل-وارد-میشوید) راه دیگری را نشان می‌دهد.

### skillها برای Claude

سه skill همراه بسته است: `karjoo-apply`، `karjoo-daily` و `karjoo-interview`. برای نصب در Claude Code:

</div>

```bash
npm install -g karjoo-mcp
```

```bash
cp -r "$(npm root -g)"/karjoo-mcp/skills/* ~/.claude/skills/
```

<div dir="rtl">

### حریم خصوصی

پروفایل، پیش‌نویس‌ها و ورودهایتان روی سیستم خودتان می‌ماند. پروفایل شما هیچ‌وقت برای سایت‌های کاریابی فرستاده نمی‌شود و آن‌ها فقط خود جست‌وجو را می‌گیرند. چیزی که دستیار هوش مصنوعی‌تان می‌خواند تابع سیاست شرکت سازنده‌ی همان دستیار است.

### غیررسمی و برای استفاده‌ی شخصی

این پروژه به جاب‌ویژن، جابینجا، ایران‌تلنت یا ویکی‌تجربه وابسته نیست و از طرف آن‌ها تأیید نشده است. از همان API و صفحه‌های غیررسمی‌ای استفاده می‌کند که سایت‌ها در مرورگر به کار می‌برند، پس ممکن است بدون خبر از کار بیفتد. برای یک نفر، روی سیستم خودش و با حساب خودش ساخته شده است. رعایت قوانین هر سایت با شماست: [قوانین جاب‌ویژن](https://jobvision.ir/terms) و ایران‌تلنت بازنشر داده‌ی سایت و ذخیره‌ی آن برای بیش از یک کاربر را بدون اجازه‌ی کتبی محدود می‌کنند. از آن برای جمع‌آوری یا بازنشر داده استفاده نکنید.

این بسته تا نسخه‌ی ۰٫۶ نامش `iran-jobs-mcp` بود. به پروژه‌ی Python با همین نام روی PyPI ([sepehr071/iran-jobs-mcp](https://github.com/sepehr071/iran-jobs-mcp)) ربطی ندارد. ایده‌ی چند قابلیت نسخه‌ی ۰٫۷ از آن پروژه آمده، ولی کدی از آن اینجا نیست.

### کمک به بهتر شدنش

چیزی خراب بود یا کم داشت؟ به فارسی یا انگلیسی [یک issue باز کنید](https://github.com/ssuorena/karjoo-mcp/issues/new/choose). برای تغییر کد، [راهنمای مشارکت](CONTRIBUTING.md) را بخوانید. اگر karjoo به کارتان آمد، ستاره دادن کمک می‌کند کارجوهای دیگر هم پیدایش کنند.

مجوز: [MIT](LICENSE). فونت وزیرمتن داخل بسته مجوز خودش (OFL) را دارد.

</div>
