# Contributing

[فارسی](#فارسی)

Bug reports, ideas and pull requests are welcome, in English or Persian.

## Set up

You need Node.js 22.13 or newer.

```bash
npm install
```

```bash
npm test
```

The tests run offline. `npm run build` makes `dist/`, and `npm run contract` checks the live sites with about 45 spaced requests. Run it only when you suspect a site has changed.

## Rules that do not change

- **The server never sends an application.** The user presses the button on the site.
- **No working around a site.** If a site refuses a request or shows a bot check, report the error. Keep requests to each site serial and spaced.
- **No invented experience.** A tailored resume may only use entries from the user's real profile.
- **No real data in the repository.** Test pages hold invented ads, companies and people. Do not commit a page saved from a site, a resume or a cookie.

## Pull requests

1. Write a test that fails first, then the change.
2. Run `npm run typecheck` and `npm test`.
3. If a tool, command or option changes, update both `docs/guide.en.md` and `docs/guide.fa.md`. A test checks that both name every tool.
4. Say what you tried, and on which site.

`scripts/readme-images.ts` makes the README pictures from invented data.

<div dir="rtl">

## فارسی

گزارش ایراد، پیشنهاد و pull request به فارسی یا انگلیسی پذیرفته می‌شود. دستورهای راه‌اندازی بالا را ببینید. تست‌ها بدون اینترنت اجرا می‌شوند.

چهار قانون عوض نمی‌شود:

- **سرور خودش رزومه نمی‌فرستد.** دکمه‌ی ارسال را کاربر روی سایت می‌زند.
- **هیچ سایتی دور زده نمی‌شود.** اگر سایتی درخواست را رد کرد، خطا را نشان دهید. درخواست‌ها به هر سایت پشت‌سرهم و با فاصله بمانند.
- **سابقه‌ی ساختگی نداریم.** رزومه‌ی تنظیم‌شده فقط از موارد واقعی پروفایل کاربر ساخته می‌شود.
- **داده‌ی واقعی وارد مخزن نمی‌شود.** آگهی، شرکت و شخص در تست‌ها ساختگی است. صفحه‌ی ذخیره‌شده از سایت، رزومه یا کوکی را commit نکنید.

برای pull request اول تستی بنویسید که شکست بخورد، بعد تغییر را بدهید. اگر ابزار یا دستوری عوض شد، هر دو راهنمای فارسی و انگلیسی را به‌روز کنید.

</div>
