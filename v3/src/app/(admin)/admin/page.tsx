import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Administration" };
export const dynamic = "force-dynamic";
export default function AdminPage() { redirect("/admin/students"); }
