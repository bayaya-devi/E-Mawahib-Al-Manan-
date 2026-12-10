import type { Metadata } from "next";

import { PublicSiteAdminWorkspace } from "@/features/public-site/admin-workspace";

export const metadata: Metadata = { title: "إدارة الموقع العام" };
export default function AdminSitePage() { return <PublicSiteAdminWorkspace />; }
