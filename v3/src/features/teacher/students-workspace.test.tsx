// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui";
import { TeacherStudentsWorkspace } from "./students-workspace";

const rpc = vi.fn(async (name: string) => ({ data: name === "teacher_record_compact_follow_up" ? "follow-up-1" : 1, error: null }));
function query(table: string) {
  const rows = table === "assignments"
    ? [{ id: "assignment-1", title: "واجب", instructions: "حفظ سورة النبأ", due_at: "2026-12-10T00:00:00.000Z", created_at: "2026-12-01T00:00:00.000Z" }]
    : [{ id: "recitation-1", surah_number: 78, recorded_at: "2026-12-01T00:00:00.000Z" }];
  const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: async () => ({ data: rows, error: null }) };
  return chain;
}
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ from: query, rpc }) }));

afterEach(() => { cleanup(); rpc.mockClear(); });

describe("teacher student workspace", () => {
  it("keeps the student popup focused and sends only free text homework with a due date", async () => {
    render(<ToastProvider><TeacherStudentsWorkspace students={[{ id: "student-1", name: "سليم أحمد", classId: "class-1", className: "القسم الأول", lastSurahNumber: 78 }]} /></ToastProvider>);
    fireEvent.click(screen.getByText("سليم أحمد").closest("button")!);
    expect(await screen.findByText("آخر واجب")).toBeTruthy();
    expect(screen.getByText("حفظ سورة النبأ")).toBeTruthy();
    expect(screen.queryByText("الغياب")).toBeNull();
    expect(screen.queryByText("التمارين الرقمية")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "إعطاء واجب" }));
    fireEvent.change(screen.getByLabelText("الواجب"), { target: { value: "مراجعة سورة الناس" } });
    fireEvent.change(screen.getByLabelText("تاريخ التسليم"), { target: { value: "2026-12-12" } });
    fireEvent.click(screen.getByRole("button", { name: "إرسال الواجب" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("teacher_assign_freeform_work", { target_student_ids: ["student-1"], target_content: "مراجعة سورة الناس", target_due_at: "2026-12-12" }));
  });

  it("records an in-class follow-up with type, range, score and appreciation", async () => {
    render(<ToastProvider><TeacherStudentsWorkspace students={[{ id: "student-1", name: "سليم أحمد", classId: "class-1", className: "القسم الأول", lastSurahNumber: 78 }]} /></ToastProvider>);
    fireEvent.click(screen.getByText("سليم أحمد").closest("button")!);
    await screen.findByText("آخر واجب");
    fireEvent.click(screen.getByRole("button", { name: "إضافة متابعة" }));
    fireEvent.change(screen.getByLabelText("نوع المتابعة"), { target: { value: "memorization" } });
    fireEvent.change(screen.getByLabelText("النقطة"), { target: { value: "19" } });
    fireEvent.change(screen.getByLabelText("التقدير"), { target: { value: "excellent" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ المتابعة" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("teacher_record_compact_follow_up", expect.objectContaining({ target_student_id: "student-1", target_follow_up_type: "memorization", target_score: 19, target_appreciation: "excellent" })));
  });
});
