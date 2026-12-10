import type { Metadata } from "next";
import { getTeacherHome } from "@/features/teacher/repository";
import { TeacherHome } from "@/features/teacher/teacher-home";

export const metadata: Metadata = { title: "مساحة المعلّم" };
export const dynamic = "force-dynamic";
export default async function TeacherPage() { const data = await getTeacherHome(); return <TeacherHome data={data} />; }
