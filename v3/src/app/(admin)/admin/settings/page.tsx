import { AdminSettings } from "@/features/admin/admin-settings";
import { getAdminSettingsData } from "@/features/admin/repository";

export const dynamic = "force-dynamic";

export default async function Page() {
  const data = await getAdminSettingsData();
  return (
    <div className="command-page">
        <AdminSettings
          schoolId={data.schoolId}
          initialThreshold={data.financeThreshold}
          initialClassRankingNamesVisible={data.classRankingNamesVisible}
          canManageModules={data.canManageModules}
          initialModules={data.modules}
        />
    </div>
  );
}
