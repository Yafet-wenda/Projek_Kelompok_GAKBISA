const { chromium } = require('playwright-core');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8080';

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForTimeout(400);
}

async function login(ctx, email, password) {
  const page = await ctx.newPage();
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.fill('#email', email);
  await page.fill('#password', password);
  await Promise.all([
    page.waitForURL('**/dashboard', { timeout: 15000 }),
    page.click('button[type=submit]'),
  ]);
  return page;
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'id-ID' });
  const page = await login(ctx, 'yafet@gakbisa.test', 'yafet123');

  const pages = [
    ['barter', '/barter'],
    ['sessions', '/sessions'],
    ['catalog', '/catalog'],
    ['profile-edit', '/profile/edit'],
    ['profile-skills', '/profile/skills'],
    ['portfolio', '/portfolio'],
    ['notifications', '/notifications'],
    ['matching-java', '/matching?keyword=java'],
  ];
  for (const [name, path] of pages) {
    await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    await settle(page);
    await page.screenshot({ path: name + '.png', fullPage: true });
    console.log(name, page.url());
  }

  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'id-ID' });
  const ap = await login(adminCtx, 'admin@gakbisa.test', 'admin123');
  const adminPages = [
    ['admin', '/admin'],
    ['admin-users', '/admin/users'],
    ['admin-reports', '/admin/reports'],
    ['admin-categories', '/admin/categories'],
  ];
  for (const [name, path] of adminPages) {
    await ap.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    await settle(ap);
    await ap.screenshot({ path: name + '.png', fullPage: true });
    console.log(name, ap.url());
  }

  const m = await ctx.newPage();
  await m.setViewportSize({ width: 390, height: 844 });
  await m.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await settle(m);
  await m.screenshot({ path: 'login-mobile.png', fullPage: true });

  await browser.close();
  console.log('done');
})();
