import { chromium } from 'playwright-core';

const BASE = 'http://localhost:8080';
const OUT = 'C:/Users/HP/AppData/Local/Temp/gk-shots/audit';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

const issues = [];
let current = 'login';
page.on('console', (m) => {
  if (m.type() === 'error') issues.push({ page: current, type: 'console', text: m.text() });
});
page.on('pageerror', (e) => issues.push({ page: current, type: 'pageerror', text: String(e) }));
page.on('response', (r) => {
  if (r.status() >= 400) issues.push({ page: current, type: 'http', status: r.status(), url: r.url() });
});
page.on('requestfailed', (r) => issues.push({ page: current, type: 'reqfail', url: r.url(), err: r.failure()?.errorText }));

await page.goto(BASE + '/login', { waitUntil: 'load' });
await page.fill('#email', 'yafet@gakbisa.test');
await page.fill('#password', 'yafet123');
await Promise.all([page.waitForURL('**/dashboard', { timeout: 15000 }), page.click('button[type=submit]')]);
console.log('login OK ->', page.url());

const pages = [
  ['dashboard', '/dashboard'],
  ['catalog', '/catalog'],
  ['matching', '/matching'],
  ['matching-search', '/matching?keyword=faiz'],
  ['barter', '/barter'],
  ['sessions', '/sessions'],
  ['portfolio', '/portfolio'],
  ['portfolio-upload', '/portfolio/upload'],
  ['notifications', '/notifications'],
  ['profile', '/profile'],
  ['profile-skills', '/profile/skills'],
  ['profile-edit', '/profile/edit'],
];

for (const [name, path] of pages) {
  current = name;
  await page.goto(BASE + path, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  const title = await page.title();
  const h1 = await page.locator('h1').first().textContent().catch(() => '');
  console.log(`${name}: ${page.url()} | "${(h1 || '').trim()}"`);
}

// mobile pass on key pages
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mp = await mctx.newPage();
await mp.goto(BASE + '/login', { waitUntil: 'load' });
await mp.fill('#email', 'yafet@gakbisa.test');
await mp.fill('#password', 'yafet123');
await Promise.all([mp.waitForURL('**/dashboard', { timeout: 15000 }), mp.click('button[type=submit]')]);
for (const [name, path] of [['dashboard', '/dashboard'], ['matching', '/matching'], ['sessions', '/sessions'], ['barter', '/barter']]) {
  await mp.goto(BASE + path, { waitUntil: 'load' });
  await mp.waitForTimeout(500);
  await mp.screenshot({ path: `${OUT}/m-${name}.png`, fullPage: true });
}

console.log('ISSUES', JSON.stringify(issues, null, 2));
await browser.close();