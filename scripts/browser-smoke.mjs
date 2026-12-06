// Local, read-only browser smoke test; no product or checkout actions.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import assert from "node:assert/strict";

const [siteArg, outArg = "browser-evidence", ...themePages] = process.argv.slice(2);
if (!siteArg) throw new Error("Usage: node scripts/browser-smoke.mjs SITE_DIR OUTPUT_DIR");
const root = resolve(siteArg), output = resolve(outArg);
await mkdir(output, { recursive: true });
const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css",
  ".js": "application/javascript", ".json": "application/json", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    let file = resolve(root, "." + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404).end("Not found"); }
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const base = "http://127.0.0.1:" + server.address().port;
async function checkTheme(page, scheme) {
  const button = page.locator(".kit-theme-toggle");
  assert.equal(await button.count(), 1, "one family theme button required");
  assert.ok(await button.isVisible(), "theme button missing or hidden");
  const style = await button.evaluate(el => {
    const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
    const icon = name => {
      const svg = el.querySelector(name);
      if (!svg) return null;
      const r = svg.getBoundingClientRect();
      return { visible: r.width > 0 && r.height > 0 && getComputedStyle(svg).visibility !== "hidden",
        width: Math.round(r.width), height: Math.round(r.height), viewBox: svg.getAttribute("viewBox") };
    };
    return { width: Math.round(rect.width), height: Math.round(rect.height),
      radius: css.borderTopLeftRadius, pressed: el.getAttribute("aria-pressed"),
      sun: icon(".kit-icon-sun"), moon: icon(".kit-icon-moon") };
  });
  assert.equal(style.width, 34, "family theme control width");
  assert.equal(style.height, 34, "family theme control height");
  assert.equal(style.radius, "9px", "family theme control corner radius");
  assert.equal(style.pressed, String(scheme === "dark"), "theme aria-pressed");
  assert.equal(style.sun?.visible, scheme === "light", "sun visibility");
  assert.equal(style.moon?.visible, scheme === "dark", "moon visibility");
  const visible = scheme === "light" ? style.sun : style.moon;
  assert.equal(visible.width, 17, "theme icon width");
  assert.equal(visible.height, 17, "theme icon height");
  assert.equal(visible.viewBox, "0 0 20 20", "family SVG viewBox");
  return style;
}

const reports = [];
let browser;
try {
  browser = await chromium.launch();
  for (const width of [320, 375, 768, 1440]) {
    for (const locale of ["zh-CN", "en-US"]) {
      for (const scheme of ["light", "dark"]) {
        const id = [width, locale, scheme].join("-");
        const result = { id, errors: [], missingLocalAssets: [], overflow: null };
        const ctx = await browser.newContext({
          viewport: { width, height: width >= 768 ? 900 : 800 },
          locale, colorScheme: scheme, reducedMotion: "reduce",
        });
        try {
          await ctx.route("**/*", route => {
            const url = route.request().url();
            return url.startsWith(base + "/") || url.startsWith("data:") || url.startsWith("blob:")
              ? route.continue() : route.abort("blockedbyclient");
          });
          const page = await ctx.newPage();
          page.on("pageerror", err => result.errors.push(String(err)));
          page.on("response", response => {
            if (response.url().startsWith(base + "/") && response.status() >= 400 &&
                !response.url().endsWith("/favicon.ico")) result.missingLocalAssets.push(response.url());
          });
          await page.goto(base + "/", { waitUntil: "load", timeout: 15000 });
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: resolve(output, id + ".png"), animations: "disabled" });
          result.overflow = await page.evaluate(() =>
            Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
          if (result.overflow > 2) {
            result.overflowElements = await page.evaluate(() =>
              [...document.querySelectorAll("body *")].filter(el => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && (r.right > innerWidth + 2 || r.left < -2);
              }).slice(0, 20).map(el => ({
                tag: el.tagName, id: el.id, cls: String(el.className).slice(0, 120),
                right: Math.round(el.getBoundingClientRect().right)
              })));
          }
          assert.ok(result.overflow <= 2, "horizontal overflow: " + result.overflow);
          assert.equal(await page.locator("h1").count(), 1, "expected one H1");
          assert.equal(await page.locator("main").count(), 1, "expected one main");
          assert.equal(await page.locator("html").getAttribute("lang"), locale.startsWith("zh") ? "zh-CN" : "en");
          assert.equal(await page.locator("html").getAttribute("data-theme"), scheme);
          // Use real controls, not injected state. Avoid any product/checkout CTA.
          const theme = page.locator(".kit-theme-toggle").first();
          result.themeBefore = await checkTheme(page, scheme);
          await theme.click({ timeout: 3000 });
          const nextTheme = scheme === "light" ? "dark" : "light";
          assert.equal(await page.locator("html").getAttribute("data-theme"), nextTheme);
          result.themeAfter = await checkTheme(page, nextTheme);
          const nextLang = locale.startsWith("zh") ? "en" : "zh";
          const menu = page.locator(".kit-lang-btn").first();
          assert.ok(await menu.isVisible(), "language menu missing or hidden");
          await menu.click({ timeout: 3000 });
          await page.locator('.kit-lang [data-kit-lang="' + nextLang + '"]').first().click({ timeout: 3000 });
          const expectedLang = nextLang === "zh" ? "zh-CN" : "en";
          assert.equal(await page.locator("html").getAttribute("lang"), expectedLang);
          await page.reload({ waitUntil: "load", timeout: 15000 });
          assert.equal(await page.locator("html").getAttribute("data-theme"), nextTheme);
          assert.equal(await page.locator("html").getAttribute("lang"), expectedLang);
          await checkTheme(page, nextTheme);
          // Verify keyboard and accessible disclosure state on each actual site.
          await menu.focus();
          await page.keyboard.press("Enter");
          assert.equal(await menu.getAttribute("aria-expanded"), "true", "keyboard opens language menu");
          await page.keyboard.press("Tab");
          assert.ok(await page.locator(".kit-lang-menu").evaluate(el => el.contains(document.activeElement)),
            "Tab reaches a visible language choice");
          await page.keyboard.press("Escape");
          assert.equal(await menu.getAttribute("aria-expanded"), "false", "Escape closes language menu");
          assert.ok(await menu.evaluate(el => el === document.activeElement), "Escape returns focus");
          await menu.click();
          await page.locator("h1").click();
          assert.equal(await menu.getAttribute("aria-expanded"), "false", "outside click resets expanded state");
          // Additional static pages share the homepage's stored theme. Exercise
          // keyboard activation and actual icon state without touching any CTA.
          result.themePages = [];
          let expectedTheme = nextTheme;
          for (const subpage of themePages) {
            assert.match(subpage, /^[a-z0-9-]+\.html$/);
            await page.goto(base + "/" + subpage, { waitUntil: "load", timeout: 15000 });
            assert.equal(await page.locator("html").getAttribute("data-theme"), expectedTheme, subpage + " stored theme");
            const before = await checkTheme(page, expectedTheme);
            const control = page.locator(".kit-theme-toggle");
            await control.focus();
            await page.keyboard.press("Enter");
            expectedTheme = expectedTheme === "light" ? "dark" : "light";
            assert.equal(await page.locator("html").getAttribute("data-theme"), expectedTheme, subpage + " keyboard toggle");
            const after = await checkTheme(page, expectedTheme);
            await page.screenshot({ path: resolve(output, id + "-" + subpage + ".png"), animations: "disabled" });
            result.themePages.push({ page: subpage, before, after });
          }
          assert.deepEqual(result.missingLocalAssets, [], "missing local resources");
          assert.deepEqual(result.errors, [], "uncaught JavaScript errors");
          result.ok = true;
        } catch (error) {
          result.ok = false;
          result.failure = String(error);
        } finally {
          reports.push(result);
          console.log(JSON.stringify(result));
          await ctx.close();
        }
      }
    }
  }
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(resolve(output, "report.json"), JSON.stringify(reports, null, 2) + "\n");
}
if (reports.length !== 16 || reports.some(r => !r.ok)) process.exitCode = 1;
