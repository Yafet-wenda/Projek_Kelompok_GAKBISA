import { chromium } from "playwright-core";
import fs from "node:fs";

const BASE = "http://localhost:5500";
const API = "http://localhost:8080";
const PASS = "frasa-pemulihan-chat-2026";
const OUT = "C:/Users/HP/AppData/Local/Temp/gk-shots";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const log = (...a) => console.log("[e2e]", ...a);

async function login(page, email, password) {
  await page.goto(BASE + "/#/login");
  await page.waitForSelector("#email", { timeout: 15000 });
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click(".gk-auth__submit");
  await page.waitForFunction(() => location.hash.startsWith("#/dashboard"), null, { timeout: 20000 });
}

async function token(page) {
  return page.evaluate(() => localStorage.getItem("gk-token"));
}

async function setupIdentity(page) {
  await page.goto(BASE + "/#/chat");
  await page.waitForSelector("#chat-key-form", { timeout: 20000 });
  const panel = (await page.textContent("h1")).trim();
  await page.fill("#chat-passphrase", PASS);
  if (await page.$("#chat-passphrase-confirm")) await page.fill("#chat-passphrase-confirm", PASS);
  await page.click("#chat-key-form button[type=submit]");
  await page.waitForSelector("#chat-rooms", { timeout: 30000 });
  return panel;
}

async function openRoomWith(page, nameFragment) {
  await page.waitForSelector("button[data-room]", { timeout: 20000 });
  const buttons = await page.$$("button[data-room]");
  for (const b of buttons) {
    const text = (await b.textContent()) || "";
    if (text.includes(nameFragment)) {
      await b.click();
      await page.waitForSelector("#chat-send-form textarea", { timeout: 20000 });
      return true;
    }
  }
  return false;
}

async function sendMessage(page, text) {
  await page.fill("#chat-send-form textarea", text);
  await page.click("#chat-send-form button[type=submit]");
  await page.waitForSelector(`article:has-text("${text.replace(/"/g, '\\"')}")`, { timeout: 20000 });
}

const browser = await chromium.launch({ executablePath: chrome, headless: true });
const results = {};

try {
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();

  await login(a, "yafet@gakbisa.test", "yafet123");
  results.createPanel = await setupIdentity(a);
  log("yafet identity created");

  await login(b, "faiz@gakbisa.test", "faiz123");
  results.secondPanel = await setupIdentity(b);
  log("faiz identity created");

  const yafetToken = await token(a);
  const candidates = await (await fetch(API + "/api/matching/candidates?limit=50", {
    headers: { Authorization: "Bearer " + yafetToken },
  })).json();
  const faiz = candidates.find((c) => c.email === "faiz@gakbisa.test" || /faiz/i.test(c.fullName));
  if (!faiz) throw new Error("faiz tidak ada di kandidat; jumlah=" + candidates.length);
  log("faiz id", faiz.userId);

  await a.goto(BASE + "/#/chat?userId=" + encodeURIComponent(faiz.userId));
  await a.waitForSelector("#chat-send-form textarea", { timeout: 30000 });
  results.roomOpened = true;

  const msgA = "Halo Faiz, ini pesan terenkripsi pertama dari Yafet. Rahasia: kode 4821.";
  await sendMessage(a, msgA);
  log("yafet message sent");

  const rooms = await (await fetch(API + "/api/chat/rooms", { headers: { Authorization: "Bearer " + yafetToken } })).json();
  const priv = rooms.find((r) => r.type === "PRIVATE");
  const history = await (await fetch(API + `/api/chat/rooms/${priv.id}/messages?limit=50`, {
    headers: { Authorization: "Bearer " + yafetToken },
  })).json();
  const raw = JSON.stringify(history);
  results.serverStoresCiphertextOnly = !raw.includes("Rahasia: kode 4821") && history.length === 1;
  results.ciphertextIsBase64 = /^[A-Za-z0-9+/=]+$/.test(history[0].ciphertext) && history[0].ciphertext.length > 40;
  log("server check", results.serverStoresCiphertextOnly, results.ciphertextIsBase64);

  // Faiz membuka chat: harus melihat pesan terdekripsi (polling <= 5 dtk atau buka manual).
  await b.goto(BASE + "/#/chat");
  await b.waitForSelector("#chat-rooms", { timeout: 20000 });
  results.bSeesRoom = await openRoomWith(b, "Yafet");
  await b.waitForSelector(`article:has-text("Rahasia: kode 4821")`, { timeout: 20000 });
  results.bDecrypts = true;
  await b.screenshot({ path: OUT + "/chat-faiz.png", fullPage: false });
  log("faiz decrypted yafet message");

  const reply = "Halo Yafet, pesanmu sudah kubaca dan berhasil didekripsi di perangkatku.";
  await sendMessage(b, reply);
  await a.waitForSelector(`article:has-text("sudah kubaca dan berhasil didekripsi")`, { timeout: 15000 });
  results.aGetsReplyViaPoll = true;
  await a.screenshot({ path: OUT + "/chat-yafet.png", fullPage: false });
  log("yafet received reply via polling");

  // Perangkat baru: pulihkan identitas faiz dari cadangan.
  const ctxC = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const c = await ctxC.newPage();
  await login(c, "faiz@gakbisa.test", "faiz123");
  await c.goto(BASE + "/#/chat");
  await c.waitForSelector("#chat-key-form", { timeout: 20000 });
  const restoreTitle = await c.textContent("h1");
  results.restorePanelShown = /Pulihkan kunci chat/.test(restoreTitle);
  await c.fill("#chat-passphrase", PASS);
  await c.click("#chat-key-form button[type=submit]");
  await c.waitForSelector("#chat-rooms", { timeout: 30000 });
  results.newDeviceOpensRoom = await openRoomWith(c, "Yafet");
  await c.waitForSelector(`article:has-text("Rahasia: kode 4821")`, { timeout: 20000 });
  results.newDeviceDecryptsHistory = true;
  await c.screenshot({ path: OUT + "/chat-restored.png", fullPage: false });
  log("restored device reads history");
  await ctxC.close();

  // Salah frasa harus ditolak.
  const ctxD = await browser.newContext();
  const d = await ctxD.newPage();
  await login(d, "faiz@gakbisa.test", "faiz123");
  await d.goto(BASE + "/#/chat");
  await d.waitForSelector("#chat-key-form", { timeout: 20000 });
  await d.fill("#chat-passphrase", "frasa-yang-salah-sekali");
  await d.click("#chat-key-form button[type=submit]");
  await d.waitForSelector("#chat-key-error .alert, #chat-key-error", { timeout: 20000 });
  await d.waitForTimeout(800);
  results.wrongPassphraseRejected = (await d.$("#chat-rooms")) === null;
  log("wrong passphrase rejected", results.wrongPassphraseRejected);
  await ctxD.close();

  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}