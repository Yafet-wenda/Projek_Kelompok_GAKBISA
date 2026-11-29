import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.route('**/*', (route) => route.continue());
const page = await ctx.newPage();
for (const [name, path] of [['login', '/login'], ['register', '/register']]) {
  await page.goto('http://localhost:8080' + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `auth-${name}.png` });
}
await page.setViewportSize({ width: 390, height: 844 });
await page.goto('http://localhost:8080/login', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.screenshot({ path: 'auth-login-mobile.png', fullPage: true });
await browser.close();
console.log('done');