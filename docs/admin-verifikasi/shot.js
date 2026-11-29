const { chromium } = require('playwright-core');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8080';

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForTimeout(400);
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const guest = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'id-ID' });
  const gpage = await guest.newPage();

  await gpage.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await settle(gpage);
  await gpage.screenshot({ path: 'landing.png', fullPage: true });

  await gpage.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await settle(gpage);
  await gpage.screenshot({ path: 'login.png', fullPage: true });

  await gpage.goto(BASE + '/register', { waitUntil: 'domcontentloaded' });
  await settle(gpage);
  await gpage.screenshot({ path: 'register.png', fullPage: true });

  const guestMobile = await guest.newPage();
  await guestMobile.setViewportSize({ width: 390, height: 844 });
  await guestMobile.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await settle(guestMobile);
  await guestMobile.screenshot({ path: 'landing-mobile.png', fullPage: true });

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.fill('#email', 'yafet@gakbisa.test');
  await page.fill('#password', 'yafet123');
  await Promise.all([
    page.waitForURL('**/dashboard', { timeout: 15000 }),
    page.click('button[type=submit]'),
  ]);
  await settle(page);
  await page.screenshot({ path: 'dashboard.png', fullPage: true });

  await page.goto(BASE + '/matching', { waitUntil: 'domcontentloaded' });
  await settle(page);
  await page.screenshot({ path: 'matching.png', fullPage: true });

  await page.goto(BASE + '/profile', { waitUntil: 'domcontentloaded' });
  await settle(page);
  await page.screenshot({ path: 'profile.png', fullPage: true });

  const mobile = await ctx.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
  await settle(mobile);
  await mobile.screenshot({ path: 'dashboard-mobile.png', fullPage: true });

  await browser.close();
  console.log('done');
})();
