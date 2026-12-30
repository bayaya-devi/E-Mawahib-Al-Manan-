import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";

it("versions PWA assets with the hosted Git commit instead of an old manual override",async()=>{
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA","a".repeat(40));vi.stubEnv("BUILD_SHA","old-manual-override");
  vi.resetModules();
  try{
    const {default:config}=await import("../../../next.config");
    expect(config.env?.NEXT_PUBLIC_BUILD_SHA).toBe("a".repeat(40));
  }finally{vi.unstubAllEnvs();vi.resetModules();}
});

it("does not send ranged Quran audio through CacheStorage", async () => {
  const source = await readFile(new URL("../../../public/sw.js", import.meta.url), "utf8");
  expect(source).toContain('request.headers.has("range") ? fetch(request)');
  expect(source).toContain("response.status === 200");
  expect(source.indexOf('/api/quran/audio/')).toBeLessThan(source.indexOf('url.pathname.includes("/student/quran")'));
});

it("keeps a discovered update waiting for a safe, explicit activation", async () => {
  const source = await readFile(new URL("../../../public/sw.js", import.meta.url), "utf8");
  expect(source).not.toContain(".then(() => self.skipWaiting())");
  expect(source).toContain('event.data?.type === "SKIP_WAITING"');
});
