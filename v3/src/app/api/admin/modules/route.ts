import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdministrationMutation } from "@/lib/api/administration-guard";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({ key: z.enum(["admin_communications", "admin_parent_feedback", "admin_monitoring", "admin_public_site", "admin_governance", "admin_operations", "admin_resources", "admin_workforce"]), enabled: z.boolean() });

export async function PATCH(request: Request) {
  const guard = await requireAdministrationMutation(request);
  if (!guard.ok) return guard.response;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ ok: false, message: "Les paramètres du module sont invalides." }, { status: 400 });
  const client = await createClient();
  const { error } = await client.rpc("admin_set_module_enabled" as never, { target_key: body.data.key, target_enabled: body.data.enabled } as never) as { error: { message: string } | null };
  if (error) return NextResponse.json({ ok: false, message: error.message === "direction_required" ? "Seule la direction peut modifier les modules." : "Impossible d’enregistrer le module." }, { status: 403 });
  return NextResponse.json({ ok: true });
}
