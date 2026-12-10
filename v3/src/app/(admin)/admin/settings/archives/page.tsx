import { AdminArchives } from "@/features/admin/admin-archives";
import { getAdminDirectoryData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function AdminArchivesPage() {
  return <AdminArchives data={await getAdminDirectoryData({ archives: true })} />;
}
