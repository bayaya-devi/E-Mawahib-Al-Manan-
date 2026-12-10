import type { Metadata } from "next";
import { ProfessionalWorkspace } from "@/features/teacher/professional-workspace";
import { getTeacherProfessional } from "@/features/teacher/repository";
export const metadata: Metadata = { title: "المساحة المهنية" };
export const dynamic = "force-dynamic";
export default async function ProfessionalPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) { const tab = (await searchParams).tab; return <ProfessionalWorkspace data={await getTeacherProfessional()} initialTab={tab === "reports" ? "reports" : "planning"} />; }
