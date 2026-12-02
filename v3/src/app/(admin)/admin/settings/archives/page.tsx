import { AppShell } from "@/components/shell";
import { AdminArchives } from "@/features/admin/admin-archives";
import { getAdminCommandData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function AdminArchivesPage() {
  return <AppShell kind="admin"><AdminArchives data={await getAdminCommandData()} /></AppShell>;
}
