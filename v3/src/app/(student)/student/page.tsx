import type { Metadata } from "next";
import { getStudentDashboard } from "@/features/learning/repository";
import { StudentDashboard } from "@/features/learning/student-dashboard";

export const metadata: Metadata = { title: "مساحة الطالب" };
export const dynamic = "force-dynamic";
export default async function StudentPage() {
  const data = await getStudentDashboard();
  return <StudentDashboard data={data} />;
}
