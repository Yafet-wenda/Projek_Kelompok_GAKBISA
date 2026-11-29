import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const page = await browser.newPage();
page.on("requestfailed", (r) => console.log("reqfail:", r.url(), r.failure()?.errorText));
page.on("response", (r) => { if (r.url().includes("8080")) console.log("resp:", r.status(), r.url()); });
await page.goto("http://localhost:5173/");
const out = await page.evaluate(async () => {
  try {
    const r = await fetch("http://localhost:8080/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "yafet@gakbisa.test", password: "yafet123" }),
    });
    return { status: r.status, text: (await r.text()).slice(0, 120) };
  } catch (e) { return { error: String(e) }; }
});
console.log(JSON.stringify(out));
await browser.close();
