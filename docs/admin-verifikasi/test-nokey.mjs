import { chromium } from "playwright-core";
const login = await (await fetch("http://localhost:8080/api/auth/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "yafet@gakbisa.test", password: "yafet123" }),
})).json();
const h = { Authorization: "Bearer " + login.accessToken };
const cands = await (await fetch("http://localhost:8080/api/matching/candidates?limit=50", { headers: h })).json();
const noKey = [];
for (const c of cands) {
  const r = await fetch(`http://localhost:8080/api/chat/keys/users/${c.userId}`, { headers: h });
  if (r.status === 404) noKey.push(c);
}
if (!noKey.length) { console.log("semua kandidat punya kunci; lewati"); process.exit(0); }
const target = noKey[0];
console.log("uji dengan:", target.fullName);
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const page = await browser.newPage();
await page.goto("http://localhost:5500/#/login");
await page.waitForSelector("#email");
await page.fill("#email", "yafet@gakbisa.test");
await page.fill("#password", "yafet123");
await page.click(".gk-auth__submit");
await page.waitForFunction(() => location.hash.startsWith("#/dashboard"));
await page.goto("http://localhost:5500/#/chat");
await page.waitForSelector("#chat-key-form");
await page.fill("#chat-passphrase", "frasa-pemulihan-chat-2026");
await page.click("#chat-key-form button[type=submit]");
await page.waitForSelector("#chat-rooms", { timeout: 30000 });
await page.goto("http://localhost:5500/#/chat?userId=" + target.userId);
await page.waitForTimeout(5000);
const notice = ((await page.textContent("#chat-notice").catch(() => "")) || "").replace(/\s+/g, " ").trim();
console.log("notice:", notice.slice(0, 200));
await browser.close();
