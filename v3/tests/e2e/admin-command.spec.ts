import { expect, test } from "@playwright/test";

test("admin home is compact and uses the required limits", async ({ page }) => {
  await page.goto("/admin", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/admin\/students$/);
  await expect(page.getByRole("heading", { name: "Élèves" })).toBeVisible();
  await expect(page.locator(".admin-student-overview article")).toHaveCount(3);
  await expect(page.locator(".admin-float-nav a")).toHaveCount(5);
});

test("student and teacher directories expose real creation workflows", async ({
  page,
}) => {
  for (const [path, title, button] of [
    ["teachers", "Professeurs", "Ajouter un professeur"],
    ["students", "Élèves", "Ajouter un élève"],
  ] as const) {
    await page.goto(`/admin/${path}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const trigger = page.getByRole("button", { name: button });
    const dialog = page.getByRole("dialog");
    await trigger.click();
    // The page is server-rendered before React wires the dialog trigger.
    // A real second click must still open it after hydration completes.
    if (!await dialog.isVisible()) {
      await page.waitForTimeout(250);
      await trigger.click();
    }
    await expect(dialog).toBeVisible();
    await expect(page.getByLabel("Identifiant")).toBeVisible();
    await page.getByRole("button", { name: "إغلاق" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("the five administrative workspaces are reachable on mobile", async ({
  page,
}) => {
  test.setTimeout(90_000);
  for (const [path, heading] of [
    ["students", "Élèves"],
    ["teachers", "Professeurs"],
    ["classes", "Classes"],
    ["finance", "Comptabilité"],
    ["settings", "Paramètres"],
  ] as const) {
    await page.goto(`/admin/${path}`, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: heading, exact: true }).first(),
    ).toBeVisible();
  }
});

test("the floating navigation has no obsolete global search", async ({ page }) => {
  await page.goto("/admin/students", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Ouvrir la recherche globale" })).toHaveCount(0);
  await expect(page.locator(".app-rail")).toHaveCount(0);
  await expect(page.locator(".admin-float-nav")).toBeVisible();
});
