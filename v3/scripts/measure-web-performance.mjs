import { chromium } from "@playwright/test";

const baseUrl = process.env.PERF_BASE_URL ?? "https://e-mawahib-al-manan.vercel.app";
const routes = (process.env.PERF_ROUTES ?? "/,/login").split(",").map((route) => route.trim()).filter(Boolean);
const navigationPairs = (process.env.PERF_NAVIGATION_PAIRS ?? "").split(",").map((pair) => pair.trim()).filter(Boolean).map((pair) => {
  const [from, to] = pair.split(">").map((route) => route.trim());
  if (!from || !to) throw new Error(`Invalid PERF_NAVIGATION_PAIRS entry: ${pair}`);
  return { from, to };
});
const mobile = process.env.PERF_DEVICE === "mobile";
const slow4g = process.env.PERF_NETWORK === "slow-4g";
const warmupMs = Number(process.env.PERF_NAVIGATION_WARMUP_MS ?? "0");

const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome", headless: true });
const context = await browser.newContext(mobile
  ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
  : { viewport: { width: 1440, height: 960 } });

for (const route of routes) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (slow4g) {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 1.6 * 1024 * 1024 / 8,
      uploadThroughput: 750 * 1024 / 8,
      connectionType: "cellular4g",
    });
  }
  await page.addInitScript(() => {
    const state = { lcp: null, cls: 0 };
    Object.defineProperty(window, "__mawahibPerf", { value: state });
    new PerformanceObserver((entries) => {
      const last = entries.getEntries().at(-1);
      if (last) state.lcp = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) {
        const shift = entry;
        if (!shift.hadRecentInput) state.cls += shift.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const started = performance.now();
  const response = await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 90_000 });
  // Long-lived browser connections must not turn a successful navigation into a timeout.
  await page.waitForTimeout(1_500);
  const wallMs = Math.round(performance.now() - started);
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0]?.toJSON();
    return { navigation, ...window.__mawahibPerf };
  });
  console.log(JSON.stringify({ route, status: response?.status() ?? null, wallMs, ...metrics }));
  await page.close();
}

for (const { from, to } of navigationPairs) {
  const page = await context.newPage();
  await page.goto(new URL(from, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.waitForTimeout(1_500);
  if (warmupMs > 0) await page.waitForTimeout(warmupMs);
  const link = page.locator(`a[href="${to}"]`).first();
  if (!await link.isVisible()) throw new Error(`No visible navigation link from ${from} to ${to}`);
  const started = performance.now();
  await Promise.all([
    page.waitForURL(new URL(to, baseUrl).toString(), { timeout: 30_000 }),
    link.click(),
  ]);
  await page.locator("main").waitFor({ state: "visible", timeout: 30_000 });
  console.log(JSON.stringify({ from, to, warmupMs, internalNavigationMs: Math.round(performance.now() - started) }));
  await page.close();
}

await browser.close();
