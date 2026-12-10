import { AdminPeopleWorkspace } from "@/features/admin/administration-workspaces";
import { getAdminDirectoryData } from "@/features/admin/repository";
export const dynamic = "force-dynamic";
export default async function Page() { return <AdminPeopleWorkspace kind="teacher" data={await getAdminDirectoryData()} />; }
