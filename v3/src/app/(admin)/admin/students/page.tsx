import { AppShell } from "@/components/shell";
import { AdminPeopleWorkspace } from "@/features/admin/administration-workspaces";
import { getAdminCommandData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const [{ status }, data] = await Promise.all([searchParams, getAdminCommandData()]);

  return (
    <AppShell kind="admin">
      <AdminPeopleWorkspace
        kind="student"
        data={data}
        initialStatus={status === "archived" ? "archived" : "active"}
      />
    </AppShell>
  );
}
