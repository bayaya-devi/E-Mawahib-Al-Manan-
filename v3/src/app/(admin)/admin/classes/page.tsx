import { AdminClassWorkspace } from "@/features/admin/class-workspace";
import { getAdminDirectoryData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function AdminClassesPage() {
  return <AdminClassWorkspace data={await getAdminDirectoryData()}/>;
}
