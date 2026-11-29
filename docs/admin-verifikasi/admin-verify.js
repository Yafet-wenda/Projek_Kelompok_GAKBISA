const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = 'http://localhost:8080';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = 'C:/Users/HP/AppData/Local/Temp/gk-shots/admin-v2';
const ADMIN_EMAIL = 'wendayafet@gmail.com';
const ADMIN_PASS = 'Gakbisa-Root-2026';

fs.mkdirSync(OUT, { recursive: true });

const fails = [];
const issues = [];
let cur = 'start';
const stamp = Date.now();
const testEmail = `verif.${stamp}@gakbisa.test`;
const testName = `Verifikasi ${stamp % 100000}`;
const catName = `Kategori Verifikasi ${stamp % 100000}`;
const skillName = `Skill Verifikasi ${stamp % 100000}`;

function ok(name, cond, extra = '') {
  if (cond) console.log('PASS  ' + name);
  else { console.log('FAIL  ' + name + (extra ? ' :: ' + extra : '')); fails.push(name); }
}

async function settle(page, ms = 350) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForTimeout(ms);
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'id-ID' });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept().catch(() => {}));
  page.on('console', (m) => { if (m.type() === 'error') issues.push({ page: cur, type: 'console', text: m.text() }); });
  page.on('pageerror', (e) => issues.push({ page: cur, type: 'pageerror', text: String(e) }));
  page.on('response', (r) => { if (r.status() >= 400) issues.push({ page: cur, type: 'http', status: r.status(), url: r.url() }); });

  try {
    // ---------- login sebagai root admin ----------
    cur = 'login';
    await page.goto(BASE + '/login', { waitUntil: 'load' });
    await page.fill('#email', ADMIN_EMAIL);
    await page.fill('#password', ADMIN_PASS);
    await Promise.all([
      page.waitForURL('**/admin/dashboard', { timeout: 25000 }),
      page.click('button[type=submit]'),
    ]);
    ok('login admin mendarat di /admin/dashboard', page.url().includes('/admin/dashboard'), page.url());
    await settle(page);
    await shot(page, 'dashboard');

    // ---------- /admin/users : daftar, cari, filter ----------
    cur = 'users';
    await page.goto(BASE + '/admin/users', { waitUntil: 'load' });
    await settle(page);
    let rows = await page.locator('table.table tbody tr').count();
    ok('users: tabel berisi baris', rows > 0, 'rows=' + rows);
    ok('users: toolbar pencarian ada', await page.locator('.admin-toolbar input[name=q]').count() === 1);
    const totalTag = (await page.locator('.page-head__aside .tag').first().textContent()) || '';
    ok('users: hitungan total tampil', /pengguna/.test(totalTag), totalTag.trim());
    if (rows >= 10) ok('users: pager tampil saat >10 baris', await page.locator('.pager').count() >= 1);
    await shot(page, 'users');

    await page.goto(BASE + '/admin/users?q=wendayafet', { waitUntil: 'load' });
    await settle(page);
    rows = await page.locator('table.table tbody tr').count();
    ok('users: cari nama/email mengembalikan hasil', rows >= 1, 'rows=' + rows);
    ok('users: input q terisi nilai', (await page.inputValue('input[name=q]')) === 'wendayafet');

    await page.goto(BASE + '/admin/users?role=ADMIN&status=ACTIVE', { waitUntil: 'load' });
    await settle(page);
    rows = await page.locator('table.table tbody tr').count();
    const roleTags = await page.locator('table.table tbody tr td:nth-child(4) .tag').allTextContents();
    ok('users: filter role=ADMIN -> ada baris', rows >= 1, 'rows=' + rows);
    ok('users: semua baris ber-role Admin', roleTags.length > 0 && roleTags.every((t) => t.trim() === 'Admin'), roleTags.join(','));
    ok('users: select role tersimpan', (await page.inputValue('select[name=role]')) === 'ADMIN');
    await shot(page, 'users-filter-admin');

    // ---------- CRUD: buat pengguna ----------
    cur = 'users-create';
    await page.goto(BASE + '/admin/users/new', { waitUntil: 'load' });
    await settle(page);
    ok('users: form tambah tampil', (await page.locator('#fullName').count()) === 1);
    await shot(page, 'users-new');
    await page.fill('#fullName', testName);
    await page.fill('#email', testEmail);
    await page.fill('#password', 'Verifikasi123');
    await page.fill('#campus', 'Kampus Uji');
    await page.selectOption('#role', 'STUDENT');
    await page.selectOption('#status', 'ACTIVE');
    await Promise.all([
      page.waitForURL('**/admin/users', { timeout: 20000 }),
      page.click('.form-actions button[type=submit]'),
    ]);
    await settle(page);
    let flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('users: flash pembuatan akun', /Akun baru berhasil dibuat/.test(flash), flash.trim());

    await page.goto(BASE + '/admin/users?q=' + encodeURIComponent(testEmail), { waitUntil: 'load' });
    await settle(page);
    rows = await page.locator('table.table tbody tr').count();
    ok('users: akun baru muncul di pencarian', rows === 1, 'rows=' + rows);
    const editHref = await page.locator('table.table tbody tr a.cell-main').first().getAttribute('href').catch(() => null);
    ok('users: link edit ada', !!editHref, String(editHref));

    // ---------- CRUD: ubah pengguna ----------
    cur = 'users-edit';
    await page.goto(BASE + editHref, { waitUntil: 'load' });
    await settle(page);
    ok('users: mode ubah aktif', (await page.locator('#campus').inputValue()) === 'Kampus Uji');
    ok('users: zona hapus tampil untuk akun lain', await page.locator('.danger-zone').count() === 1);
    await page.fill('#campus', 'Kampus Uji Edit');
    await Promise.all([
      page.waitForURL('**/admin/users', { timeout: 20000 }),
      page.click('.form-actions button[type=submit]'),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('users: flash ubah akun', /Data pengguna diperbarui/.test(flash), flash.trim());
    await page.goto(BASE + editHref, { waitUntil: 'load' });
    ok('users: perubahan kampus tersimpan', (await page.locator('#campus').inputValue()) === 'Kampus Uji Edit');
    await shot(page, 'users-edit');

    // ---------- aksi massal: suspend lalu aktifkan ----------
    cur = 'users-bulk';
    await page.goto(BASE + '/admin/users?q=' + encodeURIComponent(testEmail), { waitUntil: 'load' });
    await settle(page);
    await page.check('input[data-check-all="bulkUsers"]');
    const checked = await page.locator('input[name=ids]:checked').count();
    ok('users: centang semua menandai baris', checked === 1, 'checked=' + checked);
    await Promise.all([
      page.waitForURL('**/admin/users**', { timeout: 20000 }),
      page.click('#bulkUsers button[value=suspend]'),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('users: flash suspend massal', /1 akun diperbarui/.test(flash), flash.trim());
    await page.goto(BASE + '/admin/users?q=' + encodeURIComponent(testEmail), { waitUntil: 'load' });
    let statusText = (await page.locator('table.table tbody tr td:nth-child(5) .tag').first().textContent()) || '';
    ok('users: status jadi Ditangguhkan', statusText.trim() === 'Ditangguhkan', statusText.trim());
    await page.check('input[data-check-all="bulkUsers"]');
    await Promise.all([
      page.waitForURL('**/admin/users**', { timeout: 20000 }),
      page.click('#bulkUsers button[value=activate]'),
    ]);
    await settle(page);
    await page.goto(BASE + '/admin/users?q=' + encodeURIComponent(testEmail), { waitUntil: 'load' });
    statusText = (await page.locator('table.table tbody tr td:nth-child(5) .tag').first().textContent()) || '';
    ok('users: aktifkan massal mengembalikan status', statusText.trim() === 'Aktif', statusText.trim());
    await shot(page, 'users-bulk');

    // ---------- proteksi akun sendiri ----------
    cur = 'users-self';
    await page.goto(BASE + '/admin/users?q=wendayafet', { waitUntil: 'load' });
    await settle(page);
    const selfDisabled = await page.locator('table.table tbody tr input[name=ids]').first().isDisabled();
    ok('users: checkbox akun sendiri dinonaktifkan', selfDisabled);
    const selfLink = await page.locator('table.table tbody tr a.cell-main').first().getAttribute('href');
    await page.goto(BASE + selfLink, { waitUntil: 'load' });
    ok('users: zona hapus disembunyikan untuk akun sendiri', (await page.locator('.danger-zone').count()) === 0);

    // ---------- CRUD: hapus pengguna uji ----------
    cur = 'users-delete';
    await page.goto(BASE + editHref, { waitUntil: 'load' });
    await Promise.all([
      page.waitForURL('**/admin/users', { timeout: 20000 }),
      page.click('.danger-zone button[type=submit]'),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('users: flash hapus akun', /Akun dihapus permanen/.test(flash), flash.trim());
    await page.goto(BASE + '/admin/users?q=' + encodeURIComponent(testEmail), { waitUntil: 'load' });
    await settle(page);
    rows = await page.locator('table.table tbody tr').count();
    ok('users: akun uji hilang dari daftar', rows === 0, 'rows=' + rows);

    // ---------- kategori & keahlian ----------
    cur = 'categories';
    await page.goto(BASE + '/admin/categories', { waitUntil: 'load' });
    await settle(page);
    ok('categories: daftar kategori tampil', await page.locator('article.list-item').count() > 0);
    await shot(page, 'categories');

    await page.fill('#catName', catName);
    await page.fill('#catDesc', 'Dibuat oleh skrip verifikasi.');
    await Promise.all([
      page.waitForURL('**/admin/categories**', { timeout: 20000 }),
      page.click('form:has(#catName) button[type=submit]'),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('categories: flash simpan kategori', /Kategori tersimpan/.test(flash), flash.trim());

    let article = page.locator('article.list-item:has(.item-title:text-is("' + catName + '"))').first();
    ok('categories: kategori baru muncul', await article.count() === 1);
    await article.locator('form[action$="/skills"] input[name=name]').fill(skillName);
    await Promise.all([
      page.waitForURL('**/admin/categories**', { timeout: 20000 }),
      article.locator('form[action$="/skills"] button[type=submit]').click(),
    ]);
    await settle(page);
    article = page.locator('article.list-item:has(.item-title:text-is("' + catName + '"))').first();
    ok('categories: keahlian baru masuk', (await article.textContent()).includes(skillName));
    ok('categories: hitungan pemakai tampil 0', (await article.textContent()).includes('0 pengguna'));

    let skillRow = article.locator('.skill-row', { hasText: skillName }).first();
    await skillRow.locator('summary').click();
    await skillRow.locator('form[action*="/admin/skills/"] input[name=name]').fill(skillName + ' Edit');
    await Promise.all([
      page.waitForURL('**/admin/categories**', { timeout: 20000 }),
      skillRow.locator('.inline-edit__actions button[type=submit]').click(),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('categories: flash ubah keahlian', /Keahlian diperbarui/.test(flash), flash.trim());
    article = page.locator('article.list-item:has(.item-title:text-is("' + catName + '"))').first();
    ok('categories: nama keahlian berubah', (await article.textContent()).includes(skillName + ' Edit'));
    await shot(page, 'categories-edited');

    skillRow = article.locator('.skill-row', { hasText: skillName + ' Edit' }).first();
    await Promise.all([
      page.waitForURL('**/admin/categories**', { timeout: 20000 }),
      skillRow.locator('.skill-row__actions button[type=submit]').click(),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('categories: flash hapus keahlian', /Keahlian dihapus/.test(flash), flash.trim());

    article = page.locator('article.list-item:has(.item-title:text-is("' + catName + '"))').first();
    const catDelete = article.locator('form[action*="/admin/categories/"][action$="/delete"]');
    const catDeleteShown = await catDelete.waitFor({ state: 'attached', timeout: 10000 })
      .then(() => true).catch(() => false);
    ok('categories: tombol hapus kategori muncul saat kosong', catDeleteShown);
    await Promise.all([
      page.waitForURL('**/admin/categories**', { timeout: 20000 }),
      catDelete.locator('button[type=submit]').click(),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('categories: flash hapus kategori', /Kategori dihapus/.test(flash), flash.trim());
    ok('categories: kategori uji hilang', await page.locator('article.list-item:has(.item-title:text-is("' + catName + '"))').count() === 0);

    await page.goto(BASE + '/admin/categories?q=Java', { waitUntil: 'load' });
    await settle(page);
    ok('categories: pencarian mengisi q', (await page.inputValue('input[name=q]')) === 'Java');

    // ---------- laporan ----------
    // buat satu laporan tertunda agar tabel review & aksi massal benar-benar teruji
    await page.goto(BASE + '/admin/users?role=STUDENT', { waitUntil: 'load' });
    await settle(page);
    const targetHref = await page.locator('table.table tbody tr a[href^="/admin/users/"]').first().getAttribute('href');
    const targetId = targetHref.split('/').pop();
    const csrf = await page.locator('input[name="_csrf"]').first().inputValue();
    await page.request.post(BASE + '/reports', {
      form: { targetType: 'USER', targetId, reason: 'Laporan uji verifikasi otomatis, abaikan.', _csrf: csrf },
    });
    cur = 'reports';
    await page.goto(BASE + '/admin/reports', { waitUntil: 'load' });
    await settle(page);
    ok('reports: toolbar ada', await page.locator('.admin-toolbar').count() === 1);
    ok('reports: 5 chip status', await page.locator('.chip-row .chip').count() === 5);
    await shot(page, 'reports');

    await page.click('.chip-row .chip:has-text("Baru")');
    await page.waitForLoadState('networkidle').catch(() => {});
    ok('reports: chip Baru memfilter status', page.url().includes('status=OPEN'), page.url());
    ok('reports: chip aktif ditandai', await page.locator('.chip-row .chip.active').count() === 1);

    await page.goto(BASE + '/admin/reports?q=zzz-tidak-ada', { waitUntil: 'load' });
    await settle(page);
    ok('reports: pencarian kosong menampilkan empty state', await page.locator('.empty').count() === 1);

    await page.goto(BASE + '/admin/reports?days=7', { waitUntil: 'load' });
    await settle(page);
    ok('reports: filter 7 hari terpilih', (await page.inputValue('select[name=days]')) === '7');

    await page.goto(BASE + '/admin/reports', { waitUntil: 'load' });
    await settle(page);
    const pendingBoxes = await page.locator('input[name=ids]').count();
    const reviewForms = await page.locator('form[action$="/review"]').count();
    ok('reports: jumlah checkbox = form review terbuka', pendingBoxes === reviewForms, `boxes=${pendingBoxes} forms=${reviewForms}`);
    ok('reports: ada laporan tertunda untuk diuji', pendingBoxes >= 1, `boxes=${pendingBoxes}`);
    const labels = await page.locator('.checkline').allTextContents();
    ok('reports: label tindakan sesuai sasaran', labels.every((t) => /Batasi akun|Sembunyikan karya/.test(t)), labels.join('|'));
    if (pendingBoxes > 0) {
      await page.check('input[data-check-all="bulkReports"]');
      const checked = await page.locator('input[name=ids]:checked').count();
      ok('reports: centang semua menandai laporan', checked === pendingBoxes, `checked=${checked}`);
      await page.uncheck('input[data-check-all="bulkReports"]');
    }
    ok('reports: form aksi massal ada', await page.locator('#bulkReports').count() === 1);
    await Promise.all([
      page.waitForURL('**/admin/reports**', { timeout: 20000 }),
      page.click('#bulkReports button[value=RESOLVED]'),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--danger').first().textContent().catch(() => '')) || '';
    ok('reports: aksi massal tanpa pilihan ditolak', /Pilih minimal satu laporan/.test(flash), flash.trim());
    await shot(page, 'reports-final');

    await page.locator('input[name=ids]').first().check();
    await Promise.all([
      page.waitForURL('**/admin/reports**', { timeout: 20000 }),
      page.click('#bulkReports button[value=RESOLVED]'),
    ]);
    await settle(page);
    flash = (await page.locator('.notice--success').first().textContent().catch(() => '')) || '';
    ok('reports: aksi massal menutup laporan', /laporan ditutup/.test(flash), flash.trim());

    // ---------- mobile ----------
    cur = 'mobile';
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'id-ID' });
    const mp = await mctx.newPage();
    mp.on('dialog', (d) => d.accept().catch(() => {}));
    mp.on('console', (m) => { if (m.type() === 'error') issues.push({ page: cur, type: 'console', text: m.text() }); });
    mp.on('pageerror', (e) => issues.push({ page: cur, type: 'pageerror', text: String(e) }));
    mp.on('response', (r) => { if (r.status() >= 400) issues.push({ page: cur, type: 'http', status: r.status(), url: r.url() }); });
    await mp.goto(BASE + '/login', { waitUntil: 'load' });
    await mp.fill('#email', ADMIN_EMAIL);
    await mp.fill('#password', ADMIN_PASS);
    await Promise.all([mp.waitForURL('**/admin/dashboard', { timeout: 25000 }), mp.click('button[type=submit]')]);
    for (const [name, url] of [['users', '/admin/users'], ['reports', '/admin/reports'], ['categories', '/admin/categories']]) {
      cur = 'mobile-' + name;
      await mp.goto(BASE + url, { waitUntil: 'load' });
      await settle(mp);
      const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      ok(`mobile ${name}: tanpa overflow horizontal`, overflow <= 2, 'overflow=' + overflow);
      await mp.screenshot({ path: `${OUT}/m-${name}.png`, fullPage: true });
    }
  } catch (e) {
    fails.push('EXCEPTION di ' + cur + ': ' + e.message);
    console.log('EXCEPTION di ' + cur + ': ' + e.message);
    await shot(page, 'exception-' + cur).catch(() => {});
  }

  console.log('\nFAILS:', fails.length);
  fails.forEach((f) => console.log(' - ' + f));
  console.log('ISSUES:', issues.length);
  issues.slice(0, 40).forEach((i) => console.log(' - ' + JSON.stringify(i)));
  await browser.close();
  process.exit(fails.length ? 1 : 0);
}

main();