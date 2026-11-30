/* E2E browser test for the zero-build frontend. Run: npm --prefix tests/e2e test */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../..");
const frontendPort = process.env.GAKBISA_FRONTEND_PORT || "5500";
const baseUrl = process.env.GAKBISA_E2E_URL || `http://127.0.0.1:${frontendPort}`;
const backend = "http://localhost:8080";
const user = {
  id: "11111111-1111-4111-8111-111111111111", fullName: "Mahasiswa Uji",
  email: "uji@example.test", campus: "Kampus Uji", studyProgram: "Teknik Informatika",
  role: "STUDENT", verified: false, bio: "",
};
const adminUser = { ...user, id: "99999999-9999-4999-8999-999999999999", fullName: "Admin Uji", email: "admin@example.test", role: "ADMIN" };
const otherUser = { ...user, id: "33333333-3333-4333-8333-333333333333", fullName: "Mahasiswa Strike", email: "strike@example.test", strikeCount: 2 };
const sessionId = "22222222-2222-4222-8222-222222222222";
const reportId = "44444444-4444-4444-8444-444444444444";
const directRoomId = "55555555-5555-4555-8555-555555555555";
const barterRoomId = "66666666-6666-4666-8666-666666666666";

function exactFile(relative) {
  const parts = relative.replaceAll("\\", "/").split("/").filter(Boolean);
  let current = path.join(root, "frontend");
  for (const part of parts) {
    let entries;
    try { entries = fs.readdirSync(current); } catch { return false; }
    const exact = entries.find((name) => name === part);
    if (!exact) return false;
    current = path.join(current, exact);
  }
  return fs.statSync(current).isFile();
}

function auditAssetCase() {
  const failures = [];
  const check = (reference, base, source) => {
    const value = reference.split(/[?#]/, 1)[0];
    if (!value || /^(?:[a-z]+:|\/\/|#|data:)/i.test(value)) return;
    const absolute = value.startsWith("/") ? value.slice(1) : path.posix.join(base, value);
    if (!exactFile(absolute)) failures.push(`${source}: ${reference}`);
  };
  const html = fs.readFileSync(path.join(root, "frontend/index.html"), "utf8");
  for (const match of html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) check(match[1], "", "frontend/index.html");
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(?:js|css)$/i.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(root, "frontend"));
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const rel = path.relative(path.join(root, "frontend"), file).replaceAll("\\", "/");
    const base = path.posix.dirname(rel) === "." ? "" : path.posix.dirname(rel);
    if (file.endsWith(".js")) {
      for (const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*)["']([^"']+)["']/g)) {
        if (match[1].startsWith(".")) check(match[1], base, rel);
      }
    }
    if (file.endsWith(".css")) {
      for (const match of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) check(match[1], base, rel);
    }
    for (const match of text.matchAll(/(?:\.\.\/|\.\/|\/)?images\/[^\s"'`),;]+/g)) {
      check(match[0], base, rel);
    }
  }
  assert.deepEqual(failures, [], `Referensi aset tidak cocok huruf besar/kecil:\n${failures.join("\n")}`);
  return files.length;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(baseUrl)).ok) return; } catch { /* server belum siap */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Frontend tidak merespons di ${baseUrl}`);
}

async function main() {
  const assetCount = auditAssetCase();
  let server;
  let browser;
  const ownsServer = !process.env.GAKBISA_E2E_URL;
  try {
    if (ownsServer) {
      server = spawn(process.execPath, ["frontend/serve.js"], {
        cwd: root, stdio: "ignore", windowsHide: true,
        env: { ...process.env, GAKBISA_FRONTEND_PORT: frontendPort },
      });
    }
    await waitForServer();
    const launchOptions = { headless: true };
    if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
    browser = await chromium.launch(launchOptions);
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.setDefaultTimeout(5000);
    page.setDefaultNavigationTimeout(10000);
    const consoleErrors = [];
    const pageErrors = [];
    const localHttpErrors = [];
    const backendHttpErrors = [];
    const apiCalls = [];
    let reviewedReportStatus = "OPEN";
    let adjustedStrikeCount = 2;
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", (response) => {
      if (response.url().startsWith(baseUrl) && response.status() >= 400) localHttpErrors.push(`${response.status()} ${response.url()}`);
      if (response.url().startsWith(backend) && response.status() >= 400) backendHttpErrors.push(`${response.status()} ${response.url()}`);
    });
    page.on("requestfailed", (request) => {
      if (request.url().startsWith(baseUrl)) localHttpErrors.push(`FAILED ${request.url()}`);
    });

    // Isolasi E2E: CDN diganti respons sukses agar tes tidak bergantung internet.
    await page.route("https://cdn.jsdelivr.net/**", (route) => {
      const css = route.request().url().endsWith(".css");
      return route.fulfill({ status: 200, contentType: css ? "text/css" : "application/javascript", body: "" });
    });
    await page.addInitScript(() => {
      class TestWebSocket extends EventTarget {
        static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
        constructor(url) {
          window.__wsCount = (window.__wsCount || 0) + 1;
          super(); this.url = url; this.readyState = 0;
          setTimeout(() => { this.readyState = 1; const event = new Event("open"); this.dispatchEvent(event); this.onopen?.(event); }, 0);
        }
        send(value) {
          if (JSON.parse(value).type === "AUTH") {
            setTimeout(() => { const event = new MessageEvent("message", { data: JSON.stringify({ type: "AUTHENTICATED" }) }); this.dispatchEvent(event); this.onmessage?.(event); }, 0);
          }
        }
        close() { this.readyState = 3; const event = new Event("close"); this.dispatchEvent(event); this.onclose?.(event); }
      }
      window.WebSocket = TestWebSocket;
    });
    await page.route(`${backend}/api/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const pathname = url.pathname;
      apiCalls.push({ pathname, method: request.method(), status: url.searchParams.get("status") });
      let body = [];
      if (pathname === "/api/auth/login" && request.method() === "POST") {
        const loginBody = request.postDataJSON();
        body = { accessToken: "e2e-token", tokenType: "Bearer", expiresIn: 3600, user: loginBody.email === adminUser.email ? adminUser : user };
      }
      else if (pathname === "/api/me") body = user;
      else if (pathname === "/api/dashboard") body = { pendingBarters: 0, activeSessions: 0, unreadNotifications: 0, topMatches: [], recentNotifications: [] };
      else if (pathname === "/api/skills") body = { content: [], totalPages: 0, totalElements: 0, number: 0 };
      else if (pathname === "/api/categories") body = [];
      else if (pathname === "/api/me/campus-verification") body = { status: "NONE", verified: false, emailServiceReady: false };
      else if (pathname === "/api/admin/integrations/status") body = {
        supabaseStorage: { configured: false, status: "NEEDS_CONFIGURATION" }, campusEmail: { configured: false, status: "EMAIL_DISABLED" },
        jaas: { configured: false, status: "PUBLIC_JITSI_FALLBACK" }, cors: { configured: true, status: "CONFIGURED_1_ORIGINS" },
        multipartUpload: { configured: true, maxFileSizeBytes: 10485760, status: "ALIGNED" },
      };
      else if (pathname === "/api/notifications/unread-count" || pathname === "/api/chat/rooms/unread-count") body = { count: 0 };
      else if (pathname === "/api/chat/rooms" && request.method() === "GET") body = [
        { id: directRoomId, name: "Partner Sama", type: "PRIVATE", contextType: "DIRECT", currentKeyVersion: 1, lastMessageAt: "2026-11-30T01:00:00Z", lastMessage: { encrypted: true }, unreadCount: 0, muted: false },
        { id: barterRoomId, name: "Partner Sama", type: "PRIVATE", contextType: "BARTER", currentKeyVersion: 1, lastMessageAt: "2026-11-30T00:00:00Z", lastMessage: { encrypted: true }, unreadCount: 0, muted: false },
      ];
      else if (pathname === "/api/admin/summary") body = { users: 2, students: 1, portfolios: 0, barterRequests: 0, sessionsCompleted: 0, openReports: 1 };
      else if (pathname === "/api/admin/reports" && request.method() === "GET") {
        const status = url.searchParams.get("status");
        const report = { id: reportId, targetType: "USER", targetId: otherUser.id, reason: "Perlu ditinjau", status: reviewedReportStatus, createdAt: "2026-11-29T00:00:00Z" };
        body = !status || status === "PENDING" ? (["OPEN", "REVIEWING"].includes(reviewedReportStatus) ? [report] : []) : (reviewedReportStatus === status ? [report] : []);
      }
      else if (pathname === `/api/admin/reports/${reportId}/review` && request.method() === "POST") {
        reviewedReportStatus = request.postDataJSON().decision;
        body = { id: reportId, status: reviewedReportStatus };
      }
      else if (pathname === "/api/admin/users") body = [adminUser, { ...otherUser, strikeCount: adjustedStrikeCount }];
      else if (pathname === `/api/admin/users/${otherUser.id}/strikes` && request.method() === "PATCH") {
        adjustedStrikeCount = request.postDataJSON().strikeCount;
        body = { id: otherUser.id, strikeCount: adjustedStrikeCount };
      }
      else if (pathname === "/api/admin/categories") body = [];
      else if (pathname === `/api/sessions/${sessionId}`) body = {
        id: sessionId, requesterId: user.id, targetUserId: "33333333-3333-4333-8333-333333333333",
        status: "SCHEDULED", scheduledAt: "2026-12-01T10:00:00Z", durationMinutes: 60, barterRequestId: null,
      };
      else if (pathname.startsWith("/api/users/")) body = { ...user, averageRating: null, reviewCount: 0 };
      else if (pathname === "/api/portfolios/user" || pathname === `/api/portfolios/user/${user.id}`) body = [];
      else if (pathname.startsWith("/api/portfolios/") && request.method() === "DELETE") body = { deleted: true };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });

    await page.goto(`${baseUrl}/#/login`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Lanjut jadi lebih bisa." }).waitFor();
    const desktop = await page.evaluate(() => {
      const box = (selector) => {
        const element = document.querySelector(selector); const rect = element.getBoundingClientRect();
        return { top: rect.top, left: rect.left, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
      };
      return { paddingTop: getComputedStyle(document.body).paddingTop, viewport: [innerWidth, innerHeight], width: [document.documentElement.scrollWidth, document.documentElement.clientWidth], ga: box(".ga"), hero: box(".ga-hero"), side: box(".ga-side") };
    });
    assert.equal(desktop.paddingTop, "0px");
    assert.ok(desktop.ga.height >= 1080 && desktop.ga.top === 0, JSON.stringify(desktop));
    assert.ok(desktop.width[0] <= desktop.width[1], JSON.stringify(desktop.width));
    assert.ok(Math.abs(desktop.hero.top - desktop.side.top) <= 1 && Math.abs(desktop.hero.bottom - desktop.side.bottom) <= 1, JSON.stringify(desktop));

    // Guest access uses only public catalog/profile endpoints and never opens realtime or private APIs.
    await page.getByRole("link", { name: "Jelajahi katalog publik tanpa masuk" }).click();
    await page.getByRole("heading", { name: "Katalog Keahlian" }).waitFor();
    assert.equal(await page.locator(".gk-guest-shell").count(), 1);
    assert.equal(await page.locator(".gk-guest-nav a[href='#/catalog']").innerText(), "Katalog skill");
    const guestTheme = page.locator("#gk-theme-toggle");
    const guestThemeBefore = await page.locator("html").getAttribute("data-theme");
    await guestTheme.click();
    assert.notEqual(await page.locator("html").getAttribute("data-theme"), guestThemeBefore);
    await guestTheme.click();
    const publicProfileId = otherUser.id;
    await page.evaluate((id) => { location.hash = `#/profile/${id}`; }, publicProfileId);
    await page.locator("#gp-name").waitFor();
    assert.equal(await page.locator("#btn-report-user").count(), 0);
    assert.equal(await page.locator("a[href='#/login']").filter({ hasText: "Masuk untuk ajukan barter & chat" }).count(), 1);
    const guestCalls = apiCalls.map((call) => call.pathname);
    assert.equal(guestCalls.some((path) => path === "/api/me" || path.startsWith("/api/me/") || path.startsWith("/api/reviews/user/")), false, JSON.stringify(guestCalls));
    assert.equal(guestCalls.some((path) => path === "/api/notifications/unread-count" || path === "/api/chat/rooms/unread-count"), false, JSON.stringify(guestCalls));
    assert.equal(await page.evaluate(() => window.__wsCount || 0), 0);
    await page.locator("a[href='#/login']").filter({ hasText: "Masuk untuk ajukan barter & chat" }).click();
    await page.getByRole("heading", { name: "Lanjut jadi lebih bisa." }).waitFor();

    await page.getByRole("link", { name: "Daftar akun mahasiswa" }).click();
    await page.getByRole("heading", { name: "Daftar akun mahasiswa." }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await page.evaluate(() => ({ width: [document.documentElement.scrollWidth, document.documentElement.clientWidth], ga: document.querySelector(".ga").getBoundingClientRect().toJSON() }));
    assert.ok(mobile.width[0] <= mobile.width[1], JSON.stringify(mobile));
    await page.setViewportSize({ width: 1920, height: 1080 });

    // Modal test: teks ber-HTML tetap menjadi teks, validasi prompt menjaga dialog tetap terbuka.
    await page.evaluate(() => import("/js/ui.js").then(({ confirmDialog }) => {
      window.__confirmDone = false;
      confirmDialog({ title: "Konfirmasi <b>aman</b>", message: "Aksi <img src=x>", confirmText: "Lanjut" })
        .then((result) => { window.__confirmResult = result; window.__confirmDone = true; });
    }));
    const confirm = page.locator("dialog.gk-dialog");
    await confirm.waitFor();
    assert.equal(await confirm.locator("img").count(), 0);
    await confirm.getByRole("button", { name: "Lanjut" }).click();
    await page.waitForFunction(() => window.__confirmDone === true);
    assert.equal(await page.evaluate(() => window.__confirmResult), true);

    await page.evaluate(() => import("/js/ui.js").then(({ confirmDialog }) => {
      window.__escapeConfirm = confirmDialog({ title: "Batal dengan Escape", message: "Uji tombol Escape" })
        .then((result) => { window.__escapeResult = result; });
    }));
    const escapeDialog = page.locator("dialog.gk-dialog");
    await escapeDialog.waitFor();
    assert.equal(await escapeDialog.getByRole("button", { name: "Ya, lanjutkan" }).evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => window.__escapeResult === false);
    assert.equal(await page.locator("dialog.gk-dialog").count(), 0);

    await page.evaluate(() => import("/js/ui.js").then(({ promptDialog }) => {
      window.__promptDone = false;
      promptDialog({ title: "Alasan", label: "Alasan laporan", minLength: 5, maxLength: 20 })
        .then((result) => { window.__promptResult = result; window.__promptDone = true; });
    }));
    const prompt = page.locator("dialog.gk-dialog");
    await prompt.getByLabel("Alasan laporan").fill("abc");
    await prompt.getByRole("button", { name: "Kirim" }).click();
    assert.equal(await prompt.evaluate((element) => element.open), true);
    assert.match(await prompt.locator('[role="alert"]').innerText(), /Panjang teks/);
    await prompt.getByLabel("Alasan laporan").fill("alasan valid");
    await prompt.getByRole("button", { name: "Kirim" }).click();
    await page.waitForFunction(() => window.__promptDone === true);
    assert.equal(await page.evaluate(() => window.__promptResult), "alasan valid");
    assert.equal(await page.locator("dialog.gk-dialog").count(), 0);

    await page.evaluate(() => import("/js/ui.js").then(({ promptDialog }) => {
      window.__backdropPrompt = promptDialog({ title: "Tutup dari latar", label: "Alasan" })
        .then((result) => { window.__backdropResult = result; });
    }));
    const backdropDialog = page.locator("dialog.gk-dialog");
    await backdropDialog.waitFor();
    await backdropDialog.evaluate((element) => element.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await page.waitForFunction(() => window.__backdropResult === null);
    assert.equal(await page.locator("dialog.gk-dialog").count(), 0);

    await page.locator('a[href="#/login"]').click();
    await page.getByRole("heading", { name: "Lanjut jadi lebih bisa." }).waitFor();
    await page.locator('input[name="email"]').fill(user.email);
    await page.locator('input[name="password"]').fill("dummy-password");
    await page.getByRole("button", { name: /Masuk ke GAKBISA/ }).click();
    await page.getByRole("heading", { name: `Halo, ${user.fullName}` }).waitFor();
    await page.locator('.gs-side a[data-href="/chat"]').click();
    await page.getByRole("heading", { name: "Inbox Chat" }).waitFor();
    assert.equal(await page.locator(".cr-room-item").count(), 2);
    assert.equal(await page.locator(".cr-room-item").filter({ hasText: "Pribadi" }).count(), 1);
    assert.equal(await page.locator(".cr-room-item").filter({ hasText: "Barter" }).count(), 1);
    await page.locator('.gs-side a[data-href="/catalog"]').click();
    await page.getByRole("heading", { name: "Katalog Keahlian" }).waitFor();
    await page.locator('.gs-side a[data-href="/matching"]').click();
    await page.getByRole("heading", { name: /Cari partner/ }).waitFor();
    await page.locator('.gs-side a[data-href="/barter"]').click();
    await page.getByRole("heading", { name: /Barter/ }).waitFor();
    await page.locator('.gs-side a[data-href="/sessions"]').click();
    await page.getByRole("heading", { name: "Sesi belajar" }).waitFor();
    await page.evaluate((id) => { location.hash = `#/sessions/${id}`; }, sessionId);
    await page.getByRole("heading", { name: /Sesi dengan/ }).waitFor();
    await page.locator('.gs-side a[data-href="/profile"]').click();
    await page.locator("#gp-name").waitFor();
    assert.equal(await page.getByRole("heading", { name: "Kesiapan integrasi layanan" }).count(), 0);
    assert.equal(apiCalls.some((call) => call.pathname === "/api/me/integrations/status" || call.pathname === "/api/admin/integrations/status"), false);
    const themeButton = page.locator("#gk-theme-toggle");
    await themeButton.click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
    await themeButton.click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    const shell = await page.evaluate(() => ({
      viewport: [innerWidth, innerHeight],
      width: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
      side: document.querySelector(".gs-side").getBoundingClientRect().toJSON(),
      top: document.querySelector(".gs-top").getBoundingClientRect().toJSON(),
    }));
    assert.ok(shell.width[0] <= shell.width[1], JSON.stringify(shell.width));
    assert.ok(shell.side.right <= shell.viewport[0] && shell.top.right <= shell.viewport[0], JSON.stringify(shell));
    await page.locator("#gk-logout").click();
    await page.getByRole("heading", { name: "Lanjut jadi lebih bisa." }).waitFor();

    // Admin can move an OPEN report into REVIEWING and adjust repeated strikes.
    await page.locator('input[name="email"]').fill(adminUser.email);
    await page.locator('input[name="password"]').fill("dummy-password");
    await page.getByRole("button", { name: /Masuk ke GAKBISA/ }).click();
    await page.getByRole("heading", { name: `Halo, ${adminUser.fullName}` }).waitFor();
    await page.locator('.gs-side a[data-href="/admin"]').click();
    await page.getByRole("heading", { name: /Panel Administrasi/ }).waitFor();
    await page.getByRole("button", { name: "Kesiapan integrasi" }).click();
    await page.getByRole("heading", { name: "Kesiapan integrasi layanan" }).waitFor();
    assert.equal(await page.getByText("Supabase Storage", { exact: true }).count(), 1);
    assert.equal(apiCalls.some((call) => call.pathname === "/api/admin/integrations/status"), true);
    await page.getByRole("button", { name: /Moderasi Laporan/ }).click();
    await page.getByRole("button", { name: "Tinjau (REVIEWING)" }).click();
    await page.getByRole("table").getByText("REVIEWING", { exact: true }).waitFor();
    assert.equal(await page.getByText("Perlu ditinjau", { exact: true }).count(), 1);
    await page.getByRole("button", { name: "REVIEWING", exact: true }).click();
    await page.getByRole("table").getByText("REVIEWING", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Kelola Pengguna" }).click();
    await page.locator("#user-filter-repeated").check();
    assert.equal(await page.locator(`#user-table tr[data-user-email='${otherUser.email}']`).isVisible(), true);
    await page.getByRole("button", { name: "Tinjau strike" }).click();
    await page.getByLabel("Jumlah strike").fill("0");
    await page.getByLabel("Catatan peninjauan (5–500 karakter)").fill("Catatan diperiksa dan disesuaikan");
    await page.getByRole("button", { name: "Simpan penyesuaian" }).click();
    await page.getByRole("button", { name: "Simpan", exact: true }).click();
    await page.getByText("Catatan strike berhasil diperbarui.").waitFor();
    assert.equal(await page.locator(`#user-table tr[data-user-email='${otherUser.email}']`).getAttribute("data-strikes"), "0");

    assert.deepEqual(localHttpErrors, [], `Respons aset lokal bermasalah: ${localHttpErrors.join("\n")}`);
    assert.deepEqual(backendHttpErrors, [], `Respons API bermasalah: ${backendHttpErrors.join("\n")}`);
    assert.deepEqual(pageErrors, [], `pageerror: ${pageErrors.join("\n")}`);
    assert.deepEqual(consoleErrors, [], `console.error: ${consoleErrors.join("\n")}`);
    console.log(JSON.stringify({ status: "PASS", assetReferencesAudited: assetCount, desktop, mobileWidth: mobile.width, shellWidth: shell.width, consoleErrors: consoleErrors.length, pageErrors: pageErrors.length, localHttpErrors: localHttpErrors.length }));
  } finally {
    await browser?.close();
    if (server && !server.killed) server.kill();
  }
}

main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
