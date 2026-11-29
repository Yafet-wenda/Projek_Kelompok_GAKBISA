// Uji end-to-end chat E2EE (SSR) dengan dua akun.
// Prasyarat: server berjalan, Chrome terpasang, `npm i playwright-core`, akun uji
// yafet@gakbisa.test/faiz@gakbisa.test sudah ada (lihat docs/admin-verifikasi).
// Jalankan: node docs/chat/chat-e2e-ssr.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL || "http://localhost:8080";
const OUT = process.env.OUT_DIR || ".";
const PASS = "frasa-pemulihan-chat-2026";
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const failures = [];

function ok(name, value, detail = "") {
  if (!value) failures.push(name + (detail ? ` — ${detail}` : ""));
  console.log(value ? "OK  " : "FAIL", name, detail);
}

async function login(page, email, password) {
  await page.goto(BASE + "/login");
  await page.waitForSelector("#email", { timeout: 20000 });
  await page.fill("#email", email);
  await page.fill("#password", password);
  await Promise.all([
    page.waitForURL(/\/dashboard/, { timeout: 30000 }),
    page.click("button[type=submit]"),
  ]);
}

async function setupIdentity(page) {
  await page.goto(BASE + "/chat", { waitUntil: "load" });
  await page.waitForSelector("#chat-key-form, #chat-rooms", { timeout: 30000 });
  if (!(await page.$("#chat-rooms"))) {
    await page.fill("#chat-passphrase", PASS);
    if (await page.$("#chat-passphrase-confirm")) await page.fill("#chat-passphrase-confirm", PASS);
    await page.click("#chat-key-form button[type=submit]");
    await page.waitForSelector("#chat-rooms", { timeout: 60000 });
  }
  return page.evaluate(() => document.querySelector("#chat-app")?.dataset.token || "");
}

async function openRoomWith(page, nameFragment) {
  await page.waitForSelector("button[data-room]", { timeout: 30000 });
  for (const b of await page.$$("button[data-room]")) {
    if (((await b.textContent()) || "").includes(nameFragment)) {
      await b.click();
      await page.waitForSelector("#chat-send-form textarea", { timeout: 30000 });
      return true;
    }
  }
  return false;
}

async function sendMessage(page, text) {
  await page.fill("#chat-send-form textarea", text);
  await page.click("#chat-send-form button[type=submit]");
  await page.waitForSelector(`article.chat-msg:has-text("${text.replace(/"/g, '\\"')}")`, { timeout: 30000 });
}

const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const ctxA = await browser.newContext({ viewport: { width: 1360, height: 940 } });
  const ctxB = await browser.newContext({ viewport: { width: 1360, height: 940 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors = { a: [], b: [] };
  a.on("console", (m) => { if (m.type() === "error") errors.a.push(m.text()); });
  b.on("console", (m) => { if (m.type() === "error") errors.b.push(m.text()); });
  a.on("pageerror", (e) => errors.a.push("pageerror: " + e.message));
  b.on("pageerror", (e) => errors.b.push("pageerror: " + e.message));

  await login(a, "yafet@gakbisa.test", "yafet123");
  ok("login yafet via SSR", true);
  const yafetToken = await setupIdentity(a);
  ok("yafet punya identitas chat", Boolean(yafetToken));

  await login(b, "faiz@gakbisa.test", "faiz123");
  await setupIdentity(b);
  ok("faiz punya identitas chat", true);

  const candidates = await (await fetch(BASE + "/api/matching/candidates?limit=50", {
    headers: { Authorization: "Bearer " + yafetToken },
  })).json();
  const faiz = candidates.find((c) => /faiz/i.test(c.fullName));
  ok("faiz ada di kandidat matching", Boolean(faiz), "kandidat=" + candidates.length);
  if (!faiz) throw new Error("kandidat faiz tidak ditemukan");

  await a.goto(BASE + "/chat?userId=" + encodeURIComponent(faiz.userId), { waitUntil: "load" });
  await a.waitForSelector("#chat-send-form textarea", { timeout: 60000 });
  ok("tombol Kirim pesan profil membuka room", true);

  const msgA = "Halo Faiz, ini pesan terenkripsi dari shell SSR. Rahasia: kode 7319.";
  await sendMessage(a, msgA);
  ok("yafet kirim pesan terenkripsi", true);

  const rooms = await (await fetch(BASE + "/api/chat/rooms", {
    headers: { Authorization: "Bearer " + yafetToken },
  })).json();
  const priv = rooms.find((r) => r.type === "PRIVATE");
  ok("room privat tersimpan", Boolean(priv));
  const history = await (await fetch(BASE + `/api/chat/rooms/${priv.id}/messages?limit=50`, {
    headers: { Authorization: "Bearer " + yafetToken },
  })).json();
  const raw = JSON.stringify(history);
  ok("server hanya menyimpan ciphertext", !raw.includes("kode 7319"), "panjang riwayat=" + history.length);
  const last = history[0];
  ok("ciphertext berbentuk base64", /^[A-Za-z0-9+/=]+$/.test(last.ciphertext) && last.ciphertext.length > 40);

  await b.goto(BASE + "/chat", { waitUntil: "load" });
  await b.waitForSelector("#chat-rooms", { timeout: 30000 });
  ok("faiz melihat room di sidebar", await openRoomWith(b, "Yafet"));
  await b.waitForSelector('article.chat-msg:has-text("kode 7319")', { timeout: 30000 });
  ok("faiz mendekripsi pesan", true);
  await b.screenshot({ path: OUT + "/chat-ssr-faiz.png" });

  await sendMessage(b, "Halo Yafet, pesanmu sudah kubaca dan berhasil didekripsi di web SSR ini.");
  await a.waitForSelector('article.chat-msg:has-text("berhasil didekripsi di web SSR")', { timeout: 30000 });
  ok("yafet menerima balasan lewat polling", true);
  await a.screenshot({ path: OUT + "/chat-ssr-yafet.png" });

  // Perangkat baru: pulihkan kunci dari frasa pemulihan.
  const ctxC = await browser.newContext({ viewport: { width: 1360, height: 940 } });
  const c = await ctxC.newPage();
  await login(c, "faiz@gakbisa.test", "faiz123");
  await c.goto(BASE + "/chat", { waitUntil: "load" });
  await c.waitForSelector("#chat-key-form, #chat-rooms", { timeout: 30000 });
  if (await c.$("#chat-key-form")) {
    ok("perangkat baru melihat panel pemulihan", /Pulihkan kunci/.test((await c.textContent("#chat-key-form")).trim()));
    await c.fill("#chat-passphrase", PASS);
    await c.click("#chat-key-form button[type=submit]");
  }
  await c.waitForSelector("#chat-rooms", { timeout: 60000 });
  ok("perangkat baru membuka room", await openRoomWith(c, "Yafet"));
  await c.waitForSelector('article.chat-msg:has-text("kode 7319")', { timeout: 30000 });
  ok("perangkat baru mendekripsi riwayat", true);
  await c.screenshot({ path: OUT + "/chat-ssr-restored.png" });
  await ctxC.close();

  // Frasa salah harus ditolak.
  const ctxD = await browser.newContext();
  const d = await ctxD.newPage();
  await login(d, "faiz@gakbisa.test", "faiz123");
  await d.goto(BASE + "/chat", { waitUntil: "load" });
  await d.waitForSelector("#chat-key-form", { timeout: 30000 });
  await d.fill("#chat-passphrase", "frasa-yang-salah-sekali");
  await d.click("#chat-key-form button[type=submit]");
  await d.waitForTimeout(1500);
  ok("frasa salah ditolak", (await d.$("#chat-rooms")) === null);
  await ctxD.close();

  await a.goto(BASE + "/profile/" + faiz.userId, { waitUntil: "load" });
  ok("profil menampilkan tombol Kirim pesan", (await a.locator('a[href^="/chat?userId="]').count()) >= 1);

  // Tampilan mobile.
  await ctxB.close();
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const m = await ctxM.newPage();
  await login(m, "faiz@gakbisa.test", "faiz123");
  await m.goto(BASE + "/chat", { waitUntil: "load" });
  await m.waitForSelector("#chat-key-form, #chat-rooms", { timeout: 30000 });
  if (await m.$("#chat-key-form")) {
    await m.fill("#chat-passphrase", PASS);
    await m.click("#chat-key-form button[type=submit]");
  }
  await m.waitForSelector("#chat-rooms", { timeout: 60000 });
  await openRoomWith(m, "Yafet").catch(() => false);
  await m.screenshot({ path: OUT + "/chat-ssr-mobile.png" });
  ok("mobile tanpa scroll horizontal",
    !(await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await ctxM.close();

  ok("tanpa error konsol (yafet)", errors.a.length === 0, errors.a.slice(0, 3).join(" | "));
  ok("tanpa error konsol (faiz)", errors.b.length === 0, errors.b.slice(0, 3).join(" | "));

  console.log(JSON.stringify({ failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
} finally {
  await browser.close();
}