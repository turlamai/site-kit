// Exercise the real template and distribution with no external requests.
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const template = await readFile(new URL("../template/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../dist/family.js", import.meta.url), "utf8");
const css = await readFile(new URL("../dist/family.css", import.meta.url), "utf8");
const browser = await chromium.launch();
try {
  for (const width of [320, 1440]) {
    for (const locale of ["en-US", "zh-CN"]) {
      for (const colorScheme of ["light", "dark"]) {
        const context = await browser.newContext({ viewport: { width, height: 800 }, locale, colorScheme });
        try {
          await context.route("**/*", route => {
            const url = new URL(route.request().url());
            if (url.origin !== "https://site-kit.test") return route.abort();
            const files = {
              "/": ["text/html", template],
              "/family.js": ["application/javascript", script],
              "/family.css": ["text/css", css],
            };
            const asset = files[url.pathname];
            return asset ? route.fulfill({ contentType: asset[0], body: asset[1] })
                         : route.fulfill({ status: 404, body: "" });
          });
          const page = await context.newPage();
          await page.goto("https://site-kit.test/");
          await page.locator('html[data-kit-ready="true"]').waitFor();
          const trigger = page.locator(".kit-lang-btn");
          const menu = page.locator(".kit-lang-menu");
          const theme = page.locator(".kit-theme-toggle");
          const state = async open => {
            assert.equal(await trigger.getAttribute("aria-expanded"), String(open));
            assert.equal(await menu.isVisible(), open);
          };
          // Reach the actual language trigger by tabbing from the brand.
          await page.locator(".kit-brand").first().focus();
          for (let i = 0; i < 12 && !(await trigger.evaluate(e => e === document.activeElement)); i++) {
            await page.keyboard.press("Tab");
          }
          assert.ok(await trigger.evaluate(e => e === document.activeElement), "language trigger is keyboard reachable");
          await state(false);
          await page.keyboard.press("Enter");
          await state(true);
          await page.keyboard.press("Tab");
          assert.ok(await menu.locator("button").first().evaluate(e => e === document.activeElement));
          await page.keyboard.press("Escape");
          await state(false);
          assert.ok(await trigger.evaluate(e => e === document.activeElement), "Escape restores focus");

          // Select a different language using only the keyboard.
          await page.keyboard.press("Space");
          await state(true);
          await page.keyboard.press("Tab");
          const next = locale === "zh-CN" ? "en" : "zh";
          if (next === "en") await page.keyboard.press("Tab");
          await page.keyboard.press("Enter");
          await state(false);
          assert.equal(await page.locator("html").getAttribute("lang"), next === "zh" ? "zh-CN" : "en");
          assert.ok(await trigger.evaluate(e => e === document.activeElement), "selection restores focus");
          await page.keyboard.press("Tab");
          assert.ok(await theme.evaluate(e => e === document.activeElement), "hidden menu items not in tab order");
          await page.keyboard.press("Enter");
          assert.equal(await page.locator("html").getAttribute("data-theme"), colorScheme === "light" ? "dark" : "light");

          // Focus leaving the open disclosure and outside click both close it.
          await trigger.click();
          await state(true);
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          await state(false);
          assert.ok(await theme.evaluate(e => e === document.activeElement));
          await trigger.click();
          await state(true);
          await page.locator("h1").click();
          await state(false);

          await page.reload();
          assert.equal(await page.locator("html").getAttribute("lang"), next === "zh" ? "zh-CN" : "en");
          await state(false);
          console.log("PASS", width, locale, colorScheme);
        } finally {
          await context.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
