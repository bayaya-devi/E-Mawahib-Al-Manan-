import { AdminDomainWorkspace } from "@/features/admin/domain-workspace"; import { getAdminCommandData } from "@/features/admin/repository";
export const dynamic = "force-dynamic"; export default async function Page() { return <AdminDomainWorkspace domain="governance" data={await getAdminCommandData()} />; }
