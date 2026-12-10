import type { ReactNode } from "react";
import { AppShell } from "@/components/shell";

export default function TeacherLayout({ children }: { children: ReactNode }) {
  return <AppShell kind="teacher">{children}</AppShell>;
}
