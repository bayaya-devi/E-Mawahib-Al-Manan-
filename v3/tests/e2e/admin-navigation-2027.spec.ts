import { expect, test } from "@playwright/test";

test.setTimeout(120_000);

test("administration uses the five-section floating navigation", async ({ page }, testInfo) => {
  await page.goto("/admin/students", { waitUntil: "domcontentloaded" });

  const shell = page.locator(".app-shell--admin-admin2027");
  const navigation = page.locator(".admin-float-nav");
  await expect(shell).toBeVisible();
  await expect(navigation).toBeVisible();
  await expect(navigation.locator("a")).toHaveCount(5);
  await expect(navigation.getByLabel("Élèves")).toHaveAttribute("href", "/admin/students");
  await expect(navigation.getByLabel("Professeurs")).toHaveAttribute("href", "/admin/teachers");
  await expect(navigation.getByLabel("Classes")).toHaveAttribute("href", "/admin/classes");
  await expect(navigation.getByLabel("Comptabilité")).toHaveAttribute("href", "/admin/finance");
  await expect(navigation.getByLabel("Paramètres")).toHaveAttribute("href", "/admin/settings");
  await expect(navigation.getByLabel("Déconnexion")).toBeVisible();
  await expect(page.locator(".app-rail")).toHaveCount(0);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("admin-students-desktop.png"), fullPage: true });
});

test("administration navigation moves to the bottom on a phone", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/students", { waitUntil: "domcontentloaded" });

  const navigation = page.locator(".admin-float-nav");
  await expect(navigation).toBeVisible();
  expect(await navigation.boundingBox()).not.toBeNull();
  const bounds = await navigation.boundingBox();
  expect(bounds?.y ?? 0).toBeGreaterThan(650);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("admin-students-mobile.png"), fullPage: true });
});
