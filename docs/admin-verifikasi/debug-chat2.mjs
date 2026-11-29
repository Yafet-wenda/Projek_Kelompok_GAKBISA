import { chromium } from "playwright-core";
const BASE = "http://localhost:5500";
const PASS = "frasa-pemulihan-chat-2026";
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const ctxA = await browser.newContext();
const a = await ctxA.newPage();
a.on("response", (r) => { if (r.url().includes("/api/chat")) console.log("resp:", r.status(), r.request().method(), r.url().replace("http://localhost:8080", "")); });
a.on("pageerror", (e) => console.log("pageerror:", e.message));

await a.goto(BASE + "/#/login");
await a.waitForSelector("#email");
await a.fill("#email", "yafet@gakbisa.test");
await a.fill("#password", "yafet123");
await a.click(".gk-auth__submit");
await a.waitForFunction(() => location.hash.startsWith("#/dashboard"));

await a.goto(BASE + "/#/chat");
await a.waitForSelector("#chat-key-form");
console.log("panel:", (await a.textContent("h1")).trim());
await a.fill("#chat-passphrase", PASS);
await a.fill("#chat-passphrase-confirm", PASS);
await a.click("#chat-key-form button[type=submit]");
await a.waitForSelector("#chat-rooms", { timeout: 30000 });
console.log("chat ready, local identity stored");

await a.goto(BASE + "/#/chat?userId=11b79298-a92e-4db7-829b-eca8060eedfc");
await a.waitForTimeout(6000);
console.log("hash:", await a.evaluate(() => location.hash));
console.log("notice:", ((await a.textContent("#chat-notice").catch(() => "")) || "").replace(/\s+/g, " ").slice(0, 400));
console.log("hasForm:", Boolean(await a.$("#chat-send-form")));
console.log("h1:", (await a.textContent("h1")).trim().slice(0, 120));
await a.screenshot({ path: "debug-chat2.png", fullPage: false });
await browser.close();
