import type { ReactNode } from "react";
import { AppShell } from "@/components/shell";

export default function StudentLayout({ children }: { children: ReactNode }) {
  return <AppShell kind="student">{children}</AppShell>;
}
