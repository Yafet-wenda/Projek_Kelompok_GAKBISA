import { chromium } from 'playwright-core';

const BASE = 'http://localhost:8080';
const OUT = 'C:/Users/HP/AppData/Local/Temp/gk-shots/audit';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BARTER = '340c11d2-0105-408e-881b-e2bfb90071c9';

const issues = [];
const browser = await chromium.launch({ executablePath: CHROME, headless: true });

async function login(email, pass) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') issues.push({ who: email, t: 'console', text: m.text() }); });
  p.on('pageerror', (e) => issues.push({ who: email, t: 'pageerror', text: String(e) }));
  p.on('response', (r) => { if (r.status() >= 400) issues.push({ who: email, t: 'http', s: r.status(), u: r.url() }); });
  p.on('dialog', (d) => d.accept());
  await p.goto(BASE + '/login', { waitUntil: 'load' });
  await p.fill('#email', email);
  await p.fill('#password', pass);
  await Promise.all([p.waitForURL('**/dashboard', { timeout: 15000 }), p.click('button[type=submit]')]);
  return p;
}

const ya = await login('yafet@gakbisa.test', 'yafet123');
const fa = await login('faiz@gakbisa.test', 'faiz123');

// accept
await fa.goto(BASE + '/barter/' + BARTER, { waitUntil: 'load' });
await fa.waitForSelector('main.app-main', { timeout: 10000 });
console.log('detail buttons:', await fa.locator('button').allTextContents());
const accept = fa.locator('button', { hasText: 'Terima' }).first();
if (await accept.count()) {
  await Promise.all([fa.waitForNavigation({ waitUntil: 'load' }), accept.click()]);
  console.log('after accept url:', fa.url());
  console.log('flash:', (await fa.locator('.notice').allTextContents()).map((s) => s.trim()));
}
console.log('status tag:', await fa.locator('main .page-head__aside .tag').first().textContent().catch(() => '?'));

// yafet schedule
await ya.goto(BASE + '/barter/' + BARTER, { waitUntil: 'load' });
await ya.waitForSelector('#scheduledAt', { timeout: 10000 });
const when = new Date(Date.now() + 10 * 60 * 1000);
const pad = (n) => String(n).padStart(2, '0');
const local = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
await ya.fill('#scheduledAt', local);
await ya.selectOption('#meetingProvider', 'JITSI');
await Promise.all([ya.waitForNavigation({ waitUntil: 'load' }), ya.click('button:has-text("Buat sesi belajar")')]);
console.log('after schedule url:', ya.url());
console.log('schedule flash:', (await ya.locator('.notice').allTextContents()).map((s) => s.trim()));
await ya.screenshot({ path: `${OUT}/e2e-sessions.png`, fullPage: true });

const sLink = await ya.locator('a[href^="/sessions/"]').evaluateAll((as) =>
  as.map((a) => a.getAttribute('href')).find((h) => /^\/sessions\/[0-9a-f-]{36}$/.test(h)));
const SESI = sLink.split('/').pop();
console.log('session:', SESI);

// detail + jitsi
await ya.goto(BASE + '/sessions/' + SESI, { waitUntil: 'load' });
await ya.waitForSelector('#gk-jitsi-start', { timeout: 10000 });
await ya.screenshot({ path: `${OUT}/e2e-session-detail.png`, fullPage: true });
for (const [who, p] of [['yafet', ya], ['faiz', fa]]) {
  if (who === 'faiz') { await p.goto(BASE + '/sessions/' + SESI, { waitUntil: 'load' }); await p.waitForSelector('#gk-jitsi-start'); }
  const data = await p.evaluate(async (id) => {
    const r = await fetch('/web/api/sessions/' + id + '/meeting', { headers: { Accept: 'application/json' } });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, SESI);
  console.log('meeting', who, ':', JSON.stringify(data));
  await p.click('#gk-jitsi-start');
  await p.waitForFunction(() => document.querySelector('#gk-jitsi-msg')?.textContent?.includes('Pertemuan siap'), null, { timeout: 15000 });
  console.log('join', who, '->', await p.locator('#gk-jitsi-msg a').getAttribute('href'));
}
await ya.screenshot({ path: `${OUT}/e2e-jitsi.png`, fullPage: true });

// start -> complete -> review
await ya.goto(BASE + '/sessions/' + SESI, { waitUntil: 'load' });
await Promise.all([ya.waitForLoadState('load'), ya.click('button:has-text("Mulai sesi")')]);
console.log('start flash:', (await ya.locator('.notice').allTextContents()).map((s) => s.trim()));
await ya.screenshot({ path: `${OUT}/e2e-ongoing.png`, fullPage: true });

await Promise.all([ya.waitForLoadState('load'), ya.click('button:has-text("Tandai selesai")')]);
console.log('complete flash:', (await ya.locator('.notice').allTextContents()).map((s) => s.trim()));
await ya.waitForSelector('form[action^="/reviews/session/"]', { timeout: 10000 });
await ya.check('#star5');
await ya.fill('#reviewComment', 'Sesi lancar, materi jelas, dan tepat waktu.');
await Promise.all([ya.waitForLoadState('load'), ya.click('button:has-text("Kirim ulasan")')]);
console.log('review flash:', (await ya.locator('.notice').allTextContents()).map((s) => s.trim()));
await ya.screenshot({ path: `${OUT}/e2e-reviewed.png`, fullPage: true });

// check profile of faiz shows rating/review
const faizLink = await ya.locator('a[href^="/profile/"]').first().getAttribute('href').catch(() => null);
await fa.goto(BASE + '/profile', { waitUntil: 'load' });
await fa.screenshot({ path: `${OUT}/e2e-faiz-profile.png`, fullPage: true });
console.log('faiz profile has ulasan:', (await fa.locator('main').innerText()).includes('ulasan') || (await fa.locator('main').innerText()).includes('Ulasan'));

// notifications
for (const [who, p] of [['yafet', ya], ['faiz', fa]]) {
  await p.goto(BASE + '/notifications', { waitUntil: 'load' });
  await p.screenshot({ path: `${OUT}/e2e-notif-${who}.png`, fullPage: true });
  console.log('notif', who, ':', (await p.locator('.list-item').count()));
}

console.log('ISSUES', JSON.stringify(issues, null, 2));
await browser.close();