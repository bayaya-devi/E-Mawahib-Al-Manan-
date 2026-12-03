import { AppShell } from "@/components/shell";
import { AdminPeopleWorkspace } from "@/features/admin/administration-workspaces";
import { getAdminDirectoryData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const [, data] = await Promise.all([searchParams, getAdminDirectoryData()]);

  return (
    <AppShell kind="admin">
      <AdminPeopleWorkspace
        kind="student"
        data={data}
        initialStatus="active"
      />
    </AppShell>
  );
}
