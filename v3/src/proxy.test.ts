import { describe, expect, it } from "vitest";

import { requiresSessionRefresh } from "./proxy";

describe("workspace session refresh routing", () => {
  it("keeps server-side validation on every protected workspace and API", () => {
    expect(requiresSessionRefresh("/admin/students")).toBe(true);
    expect(requiresSessionRefresh("/teacher/students")).toBe(true);
    expect(requiresSessionRefresh("/student/follow-up")).toBe(true);
    expect(requiresSessionRefresh("/family/messages")).toBe(true);
    expect(requiresSessionRefresh("/messages")).toBe(true);
    expect(requiresSessionRefresh("/requests")).toBe(true);
    expect(requiresSessionRefresh("/api/admin/accounts")).toBe(true);
  });

  it("does not make public and PWA requests wait for Supabase Auth", () => {
    expect(requiresSessionRefresh("/")).toBe(false);
    expect(requiresSessionRefresh("/fr")).toBe(false);
    expect(requiresSessionRefresh("/login")).toBe(false);
    expect(requiresSessionRefresh("/sw.js")).toBe(false);
    expect(requiresSessionRefresh("/manifest.webmanifest")).toBe(false);
  });
});
