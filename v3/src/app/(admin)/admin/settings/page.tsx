import { AppShell } from "@/components/shell";
import { AdminSettings } from "@/features/admin/admin-settings";
import { getAdminSettingsData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getAdminSettingsData();
  return (
    <AppShell kind="admin">
      <div className="command-page">
        <AdminSettings
          schoolId={data.schoolId}
          initialThreshold={data.financeThreshold}
          initialClassRankingNamesVisible={data.classRankingNamesVisible}
          canManageModules={data.canManageModules}
          initialModules={data.modules}
        />
      </div>
    </AppShell>
  );
}
