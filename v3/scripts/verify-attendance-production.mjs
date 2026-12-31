import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { chromium } from "@playwright/test";

// Explicit operator-only smoke check. No password rotation, mail, account
// provisioning, attendance mutation, screenshot or private artifact is permitted.
const [consent, expectedSha] = process.argv.slice(2);
if (consent !== "--allow-production-readonly" || !/^[a-f0-9]{40}$/.test(expectedSha ?? "")) {
  throw new Error("Explicit read-only production authorization and expected SHA are required.");
}
const project = "mdgofogpghlwesaduxrq";
const site = "https://e-mawahib-al-manan.vercel.app";
const url = `https://${project}.supabase.co`;
const cli = process.env.SUPABASE_CLI;
if (!cli) throw new Error("Authorized SUPABASE_CLI path is required.");
const output = execFileSync(cli, ["projects", "api-keys", "--project-ref", project, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const keys = JSON.parse(output.slice(output.indexOf("[")));
const anon = keys.find(entry => entry.name === "anon")?.api_key;
const privileged = keys.find(entry => entry.name === "service_role")?.api_key;
if (!anon || !privileged) throw new Error("Authorized project keys unavailable.");
const service = createClient(url, privileged, { auth: { persistSession: false, autoRefreshToken: false } });
const version = await fetch(`${site}/api/version`, { cache: "no-store" }).then(response => response.json());
if (version.buildSha !== expectedSha) throw new Error("Production does not serve the expected commit.");

function checked(result, operation) {
  if (result.error) throw new Error(`${operation} failed; no private response was logged.`);
  return result.data;
}
async function activeId(candidates) {
  if (!candidates.length) throw new Error("No authorized active account available.");
  const profiles = checked(await service.from("profiles").select("id").in("id", candidates).eq("status", "active").is("deleted_at", null).limit(1), "Active account lookup");
  if (!profiles[0]) throw new Error("No active account in the permitted scope.");
  return profiles[0].id;
}
const assignments = checked(await service.from("class_teacher_assignments").select("teacher_id").eq("status", "active"), "Teacher assignment lookup");
const enrollments = checked(await service.from("class_enrollments").select("student_id").eq("status", "active"), "Student enrollment lookup");
const directions = checked(await service.from("user_roles").select("user_id").eq("role", "direction"), "Direction role lookup");
const actors = {
  teacher: await activeId(assignments.map(row => row.teacher_id)),
  student: await activeId(enrollments.map(row => row.student_id)),
  direction: await activeId(directions.map(row => row.user_id)),
};
const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome", headless: true });
const results = [];
try {
  for (const [role, id] of Object.entries(actors)) {
    const context = await browser.newContext({ baseURL: site, serviceWorkers: "block" });
    let client;
    try {
      const user = checked(await service.auth.admin.getUserById(id), "Existing account lookup").user;
      if (!user?.email) throw new Error("Existing account has no authentication address.");
      const link = checked(await service.auth.admin.generateLink({ type: "magiclink", email: user.email }), "Authorized session link generation");
      if (link.user.id !== id) throw new Error("Unexpected authentication identity.");
      const cookies = [];
      client = createServerClient(url, anon, { auth: { autoRefreshToken: false }, cookies: { getAll: () => [], setAll: values => cookies.push(...values) } });
      const authenticated = checked(await client.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" }), "Ephemeral authentication");
      if (authenticated.user?.id !== id) throw new Error("Authenticated identity mismatch.");
      await context.addCookies(cookies.map(cookie => ({ name: cookie.name, value: cookie.value, domain: new URL(site).hostname, path: cookie.options?.path ?? "/", secure: true, httpOnly: cookie.options?.httpOnly ?? false, sameSite: "Lax" })));
      const page = await context.newPage();
      const errors = []; page.on("pageerror", () => errors.push(true));
      const route = role === "teacher" ? "/teacher/attendance" : role === "student" ? "/student/absences" : "/admin/students";
      const started = performance.now();
      const response = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 60000 });
      if (response?.status() !== 200 || !page.url().endsWith(route)) throw new Error(`${role}: protected route unavailable.`);
      if (role === "teacher") {
        await page.getByRole("heading", { name: "الحضور والغياب", exact: true }).waitFor();
        await page.getByLabel("بداية الحصة").waitFor();
        const register = checked(await client.rpc("get_attendance_register"), "Authenticated register read");
        if (!Array.isArray(register.classes)) throw new Error("Invalid register contract.");
      } else if (role === "student") {
        await page.getByRole("heading", { name: "غياباتي", exact: true }).waitFor();
        const history = checked(await client.rpc("get_student_absences", { page_number: 1 }), "Authenticated own history read");
        if (!Array.isArray(history.rows)) throw new Error("Invalid absence contract.");
      } else {
        await page.waitForLoadState("networkidle");
        await page.getByRole("button", { name: "فتح الملف", exact: true }).first().click();
        await page.getByRole("button", { name: "Voir les absences", exact: true }).click();
        await page.getByRole("dialog").getByRole("heading", { name: "Absences", exact: true }).waitFor();
        await page.getByRole("button", { name: "Fermer", exact: true }).click();
      }
      if (errors.length) throw new Error(`${role}: browser runtime error detected.`);
      results.push({ role, route, authenticatedRead: "PASS", elapsedMs: Math.round(performance.now() - started), method: "authorized ephemeral Supabase session; not a password-form test" });
    } finally {
      if (client) await client.auth.signOut({ scope: "local" });
      await context.close();
    }
  }
} finally { await browser.close(); }
console.log(JSON.stringify({ buildSha: version.buildSha, deploymentId: version.deploymentId, businessDataWrites: false, ephemeralAuthSessionsRevoked: true, results }));
