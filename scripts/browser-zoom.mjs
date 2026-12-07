// Actual Chromium tab zoom, not device emulation or CSS zoom.
// Run with the bundled Chromium and a temporary, local-only extension.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, writeFile, stat, rm } from "node:fs/promises";
import { resolve, extname, sep, join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const [site, out] = process.argv.slice(2);
if (!site || !out) throw new Error("Usage: node scripts/browser-zoom.mjs SITE OUTPUT");
const root = resolve(site), output = resolve(out);
await mkdir(output, { recursive: true });
const scratch = await mkdtemp(join(tmpdir(), "kit-zoom-"));
const extension = join(scratch, "extension");
await mkdir(extension);
await writeFile(join(extension, "manifest.json"), JSON.stringify({
  manifest_version: 3, name: "Local site-kit zoom test", version: "1.0",
  permissions: ["tabs"], background: { service_worker: "worker.js" }
}));
await writeFile(join(extension, "worker.js"), "chrome.runtime.onInstalled.addListener(() => {});");
const mime = { ".html":"text/html; charset=utf-8", ".css":"text/css",
  ".js":"application/javascript", ".json":"application/json", ".svg":"image/svg+xml",
  ".woff2":"font/woff2", ".png":"image/png", ".jpg":"image/jpeg",
  ".jpeg":"image/jpeg", ".webp":"image/webp", ".ico":"image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    let file = resolve(root, "." + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    res.writeHead(200, { "Content-Type":mime[extname(file)] ?? "application/octet-stream" });
    res.end(await readFile(file));
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
const base = "http://127.0.0.1:" + server.address().port;
const results = [];
const metrics = page => page.evaluate(() => ({
  width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
  scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
}));
// Capture the compositor surface rather than a Playwright viewport clip.
// On zoomed Chromium the latter can silently capture only the top-left quarter.
// Wait for the native window and compositor to agree. Chromium can report
// a transient innerHeight during startup; a stale measurement must not
// invalidate a complete capture or let a clipped image pass.
async function capture(ctx, page, file) {
  const session = await ctx.newCDPSession(page);
  const observations = [];
  try {
    for (let attempt = 0; attempt < 10; attempt++) {
      const before = await metrics(page);
      const shot = await session.send("Page.captureScreenshot", {
        format: "png", fromSurface: true, captureBeyondViewport: false
      });
      const after = await metrics(page);
      const bytes = Buffer.from(shot.data, "base64");
      assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
      const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
      const stable = before.width === after.width && before.height === after.height &&
                     before.dpr === after.dpr;
      const complete = Math.abs(width - after.width * after.dpr) <= 4 &&
                       Math.abs(height - after.height * after.dpr) <= 4;
      observations.push({ before, after, width, height, stable, complete });
      if (stable && complete) {
        await writeFile(file, bytes);
        return { width, height, view: after, attempts: attempt + 1 };
      }
      await page.waitForTimeout(100);
    }
    throw new Error("Full physical viewport capture did not stabilize: " +
                    JSON.stringify(observations));
  } finally { await session.detach(); }
}
try {
  for (const locale of ["zh-CN", "en-US"]) {
    for (const colorScheme of ["light", "dark"]) {
      const id = locale + "-" + colorScheme;
      const row = { id, errors: [], missingLocalAssets: [] };
      let ctx;
      try {
        ctx = await chromium.launchPersistentContext(join(scratch, id), {
          channel: "chromium", headless: true, viewport: null,
          locale, colorScheme, reducedMotion: "reduce",
          args: ["--window-size=1440,900", "--disable-extensions-except=" + extension, "--load-extension=" + extension]
        });
        await ctx.route("**/*", route => {
          const url = route.request().url();
          return url.startsWith(base + "/") || url.startsWith("data:") || url.startsWith("blob:")
            ? route.continue() : route.abort("blockedbyclient");
        });
        const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker", { timeout: 10000 });
        const page = ctx.pages()[0] ?? await ctx.newPage();
        page.on("pageerror", e => row.errors.push(String(e)));
        page.on("response", res => {
          if (res.url().startsWith(base + "/") && res.status() >= 400 &&
              !res.url().endsWith("/favicon.ico")) row.missingLocalAssets.push(res.url());
        });
        await page.goto(base + "/", { waitUntil:"load", timeout:15000 });
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.locator("html").getAttribute("lang"), locale === "zh-CN" ? "zh-CN" : "en");
        assert.equal(await page.locator("html").getAttribute("data-theme"), colorScheme);
        row.capture100 = await capture(ctx, page, resolve(output, id + "-100.png"));
        row.before = row.capture100.view;
        assert.ok(row.before.width >= 1000, "desktop window too small for zoom test");
        row.zoom = await worker.evaluate(async url => {
          const tabs = await chrome.tabs.query({});
          const tab = tabs.find(t => t.url === url);
          if (!tab) throw new Error("Local test tab not found");
          await chrome.tabs.setZoom(tab.id, 2);
          return await chrome.tabs.getZoom(tab.id);
        }, page.url());
        assert.equal(row.zoom, 2, "browser must report actual 200% tab zoom");
        await page.waitForFunction(before => Math.abs(devicePixelRatio / before.dpr - 2) < 0.05 &&
          Math.abs(innerWidth * 2 - before.width) <= 4, row.before, { timeout: 10000 });
        row.capture200 = await capture(ctx, page, resolve(output, id + "-200.png"));
        row.after = row.capture200.view;
        assert.ok(Math.abs(row.after.dpr / row.before.dpr - 2) < 0.05 &&
                  Math.abs(row.after.width * 2 - row.before.width) <= 4,
                  "captured viewport must still reflect actual 200% tab zoom");
        assert.ok(Math.abs(row.capture200.width - row.capture100.width) <= 4 &&
                  Math.abs(row.capture200.height - row.capture100.height) <= 4,
                  "100% and 200% captures must cover the same physical window");
        assert.ok(row.after.scrollWidth <= row.after.width + 2, "horizontal page overflow at 200%");
        assert.ok(await page.locator("h1").isVisible(), "heading visible at 200%");
        assert.ok(await page.locator("main").isVisible(), "main visible at 200%");
        const menu = page.locator(".kit-lang-btn");
        const theme = page.locator(".kit-theme-toggle");
        assert.ok(await menu.isVisible() && await theme.isVisible(), "both shared controls visible at 200%");
        await menu.focus();
        await page.keyboard.press("Enter");
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Tab");
        assert.ok(await page.locator(".kit-lang-menu").evaluate(el => el.contains(document.activeElement)));
        await page.keyboard.press("Escape");
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        assert.ok(await menu.evaluate(el => el === document.activeElement));
        await theme.focus();
        await page.keyboard.press("Enter");
        assert.equal(await page.locator("html").getAttribute("data-theme"), colorScheme === "light" ? "dark" : "light");
        assert.deepEqual(row.errors, [], "uncaught JS errors");
        assert.deepEqual(row.missingLocalAssets, [], "missing local assets");
        row.ok = true;
      } catch (error) {
        row.ok = false; row.failure = String(error);
      } finally {
        if (ctx) await ctx.close();
        results.push(row); console.log(JSON.stringify(row));
        await writeFile(resolve(output, "report.json"), JSON.stringify(results, null, 2) + "\n");
      }
    }
  }
} finally {
  await new Promise(done => server.close(done));
  await rm(scratch, { recursive:true, force:true });
}
if (results.length !== 4 || results.some(row => !row.ok)) process.exitCode = 1;
