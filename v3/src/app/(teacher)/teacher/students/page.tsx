import { AppShell } from "@/components/shell";
import { getTeacherStudents } from "@/features/teacher/repository";
import { TeacherStudentsWorkspace } from "@/features/teacher/students-workspace";

export const dynamic = "force-dynamic";
export default async function StudentsPage() { const students = await getTeacherStudents(); return <AppShell kind="teacher"><TeacherStudentsWorkspace students={students} /></AppShell>; }
