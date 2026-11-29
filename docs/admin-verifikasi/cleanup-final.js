const { chromium } = require('playwright-core');
const B = 'http://localhost:8080';
const catSel = n => 'article.list-item:has(.item-title:text-is("' + n + '"))';
(async () => {
  const br = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const p = await (await br.newContext()).newPage();
  p.on('dialog', d => d.accept());
  await p.goto(B + '/login');
  await p.fill('#email', 'wendayafet@gmail.com');
  await p.fill('#password', 'Gakbisa-Root-2026');
  await Promise.all([p.waitForURL('**/admin/dashboard'), p.click('button[type=submit]')]);

  await p.goto(B + '/admin/categories', { waitUntil: 'load' });
  const row = p.locator(catSel('Bahasa')).locator('.skill-row:has(.skill-row__name:text-is("Skill Verifikasi 45924"))');
  if (await row.count()) {
    await row.locator('.skill-row__actions button[type=submit]').click();
    await p.waitForLoadState('networkidle');
    console.log('hapus skill uji di Bahasa');
  } else console.log('skill uji tidak ada');

  for (const name of ['Debug Kategori 57029', 'Debug Kategori 60110', 'Kategori Verifikasi 84675']) {
    await p.goto(B + '/admin/categories', { waitUntil: 'load' });
    const art = p.locator(catSel(name));
    if (!(await art.count())) { console.log('tidak ada:', name); continue; }
    const del = art.locator('form[action*="/admin/categories/"][action$="/delete"] button');
    if (await del.count()) { await del.click(); await p.waitForLoadState('networkidle'); console.log('hapus kategori:', name); }
    else console.log('masih ada keahlian, lewati:', name);
  }

  await p.goto(B + '/admin/categories', { waitUntil: 'load' });
  const left = await p.evaluate(() => Array.from(document.querySelectorAll('article.list-item')).map(a => ({
    t: a.querySelector('.item-title')?.textContent.trim(),
    s: Array.from(a.querySelectorAll('.skill-row__name')).map(x => x.textContent.trim())
  })));
  console.log(JSON.stringify(left));
  await br.close();
})();
