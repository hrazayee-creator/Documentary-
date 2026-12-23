// تست سرتاسری با مرورگر واقعی (Playwright).
// اجرا: یک سرور محلی در ریشهٔ پروژه بالا بیاور: python3 -m http.server 8080
// سپس: npm test   (یا BASE=http://localhost:8080 node tests/e2e.js)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:8080/';
let failures = 0;
const ok = (cond, label) => {
  console.log((cond ? 'PASS ' : 'FAIL ') + label);
  if (!cond) failures++;
};

const pad = (n) => String(n).padStart(2, '0');
const isoDaysFromNow = (d) => {
  const t = new Date(); t.setDate(t.getDate() + d);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
};

async function pressPin(page, target, digits) {
  for (const d of digits) await page.click(`.keypad[data-target="${target}"] button[data-k="${d}"]`);
}
async function visibleScreen(page) {
  return page.evaluate(() => [...document.querySelectorAll('.screen')].find((s) => !s.hidden)?.id || '');
}
const text = (page, sel) => page.textContent(sel).then((t) => (t || '').trim());

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 880 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  ctx.on('dialog', (d) => d.accept());
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  // ---- 1. راه‌اندازی تازه ----
  await page.goto(BASE); await page.waitForTimeout(500);
  ok((await visibleScreen(page)) === 'v-welcome', 'اولین اجرا: صفحهٔ خوش‌آمد');
  await page.click('#btn-new');
  await pressPin(page, 'newpin-input', '123456'); await page.click('#newpin-ok');
  await pressPin(page, 'newpin-input', '123456'); await page.click('#newpin-ok');
  await page.waitForTimeout(1500);
  ok((await visibleScreen(page)) === 'v-recovery', 'بعد از رمز: صفحهٔ کد بازیابی');
  const code = await text(page, '#rec-code-show');
  ok(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){7}$/.test(code), 'کد بازیابی شکل درست دارد: ' + code);
  await page.check('#rec-ack');
  await page.fill('#rec-verify', code.replace(/-/g, '').toLowerCase());
  await page.click('#rec-ok');
  await page.waitForTimeout(300);
  ok((await visibleScreen(page)) === 'v-main', 'تأیید کد بازیابی: ورود به برنامه');

  // ---- 2. افزودن مورد ----
  await page.click('#btn-add');
  await page.fill('#f-title', 'پاسپورت');
  await page.fill('#f-expiry', isoDaysFromNow(10));
  await page.fill('#f-note', 'شمارهٔ تست');
  await page.click('#dlg-item button[type=submit]');
  await page.waitForTimeout(400);
  ok((await page.locator('#list .item').count()) === 1, 'مورد جدید در لیست است');
  ok((await text(page, '#list .item .badge')).includes('روز مانده'), 'مورد نزدیک انقضا نشانگر دارد');
  ok(await page.isVisible('#banner'), 'بنر هشدار انقضا نمایش داده می‌شود');

  // ---- 3. قفل و ورود با رمز ----
  await page.click('#btn-lock');
  ok((await visibleScreen(page)) === 'v-unlock', 'قفل کردن: صفحهٔ ورود');
  await pressPin(page, 'unlock-input', '111111'); await page.click('#unlock-ok');
  await page.waitForTimeout(800);
  ok((await text(page, '#unlock-msg')) === 'رمز اشتباه است', 'رمز اشتباه: پیام خطا');
  await page.fill('#unlock-input', '');
  await pressPin(page, 'unlock-input', '123456'); await page.click('#unlock-ok');
  await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-main', 'رمز درست: ورود (بدون گیر کردن)');
  ok((await page.locator('#list .item').count()) === 1, 'بعد از ورود مورد هنوز هست');

  // ---- 4. جستجو و فیلتر ----
  await page.fill('#search', 'پاسپ');
  ok((await page.locator('#list .item').count()) === 1, 'جستجو: پیدا کردن مورد');
  await page.fill('#search', 'چیزی که نیست');
  ok((await page.locator('#list .item').count()) === 0, 'جستجو: نتیجهٔ خالی');
  await page.fill('#search', '');
  await page.click('.chip[data-f="expired"]');
  ok((await page.locator('#list .item').count()) === 0, 'فیلتر منقضی: مورد نزدیک را نشان نمی‌دهد');
  await page.click('.chip[data-f="all"]');

  // ---- 5. تغییر رمز از تنظیمات ----
  await page.click('#btn-settings'); await page.click('#st-pin');
  await page.waitForTimeout(300);
  await pressPin(page, 'newpin-input', '654321'); await page.click('#newpin-ok');
  await pressPin(page, 'newpin-input', '654321'); await page.click('#newpin-ok');
  await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-main', 'تغییر رمز: برگشت به برنامه');
  await page.click('#btn-lock');
  await pressPin(page, 'unlock-input', '123456'); await page.click('#unlock-ok');
  await page.waitForTimeout(800);
  ok((await visibleScreen(page)) === 'v-unlock', 'رمز قدیمی دیگر کار نمی‌کند');
  await page.fill('#unlock-input', '');
  await pressPin(page, 'unlock-input', '654321'); await page.click('#unlock-ok');
  await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-main', 'رمز جدید کار می‌کند');

  // ---- 6. بازیابی با کد (با خط تیره و بدون خط تیره) ----
  await page.click('#btn-lock');
  await page.click('#btn-forgot');
  await page.fill('#recover-input', 'کد اشتباه-1234-5678-9ABC-DEF0');
  await page.click('#recover-ok'); await page.waitForTimeout(800);
  ok((await text(page, '#recover-msg')) === 'کد بازیابی اشتباه است', 'کد اشتباه: پیام خطا');
  await page.fill('#recover-input', code); // با خط تیره
  await page.click('#recover-ok'); await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-newpin', 'کد درست: ورود و درخواست رمز جدید');
  await pressPin(page, 'newpin-input', '111222'); await page.click('#newpin-ok');
  await pressPin(page, 'newpin-input', '111222'); await page.click('#newpin-ok');
  await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-main', 'رمز جدید بعد از بازیابی ثبت شد');
  await page.click('#btn-lock');
  await page.click('#btn-forgot');
  await page.fill('#recover-input', code.replace(/-/g, '').toLowerCase().replace(/(.{4})/g, '$1-').slice(0, -1));
  await page.click('#recover-ok'); await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-newpin', 'کد با فرمت دیگر هم قبول است (کد قدیمی هنوز معتبر است)');
  await page.click('#newpin-cancel'); await page.waitForTimeout(300);
  await page.click('#btn-lock');
  await pressPin(page, 'unlock-input', '111222'); await page.click('#unlock-ok');
  await page.waitForTimeout(1200);
  ok((await visibleScreen(page)) === 'v-main', 'بعد از بازیابی با رمز جدید وارد می‌شود');

  // ---- 7. پشتیبان ----
  await page.click('#btn-settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const backupPath = path.join(__dirname, 'backup-test.json');
  await download.saveAs(backupPath);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  ok(backup.app === 'ganjineh' && backup.items.length === 1, 'فایل پشتیبان ساخته شد و مورد را دارد');
  ok(!fs.readFileSync(backupPath, 'utf8').includes('پاسپورت'), 'پشتیبان متن ساده ندارد (رمزنگاری شده)');
  await page.click('#st-close');

  // ---- 8. بازیابی از پشتیبان در دستگاه تازه ----
  const ctx2 = await browser.newContext({ viewport: { width: 412, height: 880 }, isMobile: true, hasTouch: true });
  ctx2.on('dialog', (d) => d.accept());
  const p2 = await ctx2.newPage();
  const p2Errors = [];
  p2.on('pageerror', (e) => p2Errors.push(e.message));
  await p2.goto(BASE); await p2.waitForTimeout(500);
  await p2.setInputFiles('#file-welcome', backupPath);
  await p2.waitForTimeout(1200);
  ok((await visibleScreen(p2)) === 'v-unlock', 'پشتیبان وارد شد: صفحهٔ ورود');
  ok((await text(p2, '#unlock-msg')).includes('پشتیبان بازیابی شد'), 'پیام موفقیت پشتیبان نمایش داده شد');
  await pressPin(p2, 'unlock-input', '111222'); await p2.click('#unlock-ok');
  await p2.waitForTimeout(1200);
  ok((await visibleScreen(p2)) === 'v-main', 'با رمز پشتیبان وارد شد');
  ok((await p2.locator('#list .item').count()) === 1, 'مورد پشتیبان در دستگاه تازه هست');
  await ctx2.close();
  fs.unlinkSync(backupPath);

  // ---- 9. فایل پشتیبان نامعتبر ----
  const ctx3 = await browser.newContext(); ctx3.on('dialog', (d) => d.accept()); const p3 = await ctx3.newPage();
  await p3.goto(BASE); await p3.waitForTimeout(400);
  const bad = path.join(__dirname, 'bad.json'); fs.writeFileSync(bad, '{"x":1}');
  await p3.setInputFiles('#file-welcome', bad); await p3.waitForTimeout(800);
  ok((await text(p3, '#welcome-msg')).includes('معتبر نیست'), 'فایل نامعتبر: پیام خطا');
  fs.unlinkSync(bad);
  await ctx3.close();

  ok(pageErrors.length === 0 && p2Errors.length === 0, 'هیچ خطای JavaScript در صفحه نیست' + (pageErrors.length ? ': ' + pageErrors.join(' | ') : ''));

  await browser.close();
  console.log(failures ? `\n${failures} تست ناموفق` : '\nهمهٔ تست‌ها موفق بودند');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
