import "server-only";

import { z } from "zod";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { AppRole } from "@/types";

type PermanentDeleteResult =
  | { ok: true; message: string }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "FAILED"; message: string };

/**
 * An account is never physically cascaded through accounting or pedagogical
 * records.  Supabase Auth is irreversibly soft-deleted and the profile's
 * personal data is redacted, leaving auditable historical facts intact.
 */
export async function permanentlyDeleteArchivedAccount(targetUserId: string): Promise<PermanentDeleteResult> {
  if (!z.string().uuid().safeParse(targetUserId).success) {
    return { ok: false, code: "INVALID", message: "Identifiant de compte invalide." };
  }
  const session = await createClient();
  const { data: auth } = await session.auth.getUser();
  if (!auth.user || auth.user.id === targetUserId) {
    return { ok: false, code: "FORBIDDEN", message: "Suppression définitive non autorisée." };
  }
  const [{ data: actorProfile }, { data: actorRoles }, { data: targetProfile }, { data: membership }] = await Promise.all([
    session.from("profiles").select("status").eq("id", auth.user.id).maybeSingle(),
    session.from("user_roles").select("role").eq("user_id", auth.user.id),
    session.from("profiles").select("status,deleted_at").eq("id", targetUserId).maybeSingle(),
    session.from("school_memberships").select("school_id").eq("user_id", targetUserId).limit(1).maybeSingle(),
  ]);
  const roles = (actorRoles ?? []).map((row) => row.role as AppRole);
  if (
    actorProfile?.status !== "active" ||
    !roles.includes("direction") ||
    !membership?.school_id
  ) {
    return { ok: false, code: "FORBIDDEN", message: "Cette action est réservée à la direction." };
  }
  if (targetProfile?.status !== "archived" || !targetProfile.deleted_at) {
    return { ok: false, code: "INVALID", message: "Archivez d’abord ce compte avant une suppression définitive." };
  }

  // The database procedure is idempotent and records the redaction before the
  // Auth identity is invalidated. A failed Auth call can safely be retried.
  const { error: redactionError } = await session.rpc("admin_permanently_anonymize_archived_account" as never, {
    target_user_id: targetUserId,
    target_school_id: membership.school_id,
  } as never);
  if (redactionError) {
    return { ok: false, code: "FAILED", message: "La suppression définitive n’a pas pu être préparée." };
  }

  const { error: authError } = await createAdminClient().auth.admin.deleteUser(targetUserId, true);
  if (authError) {
    return { ok: false, code: "FAILED", message: "Les données ont été anonymisées, mais la révocation Auth doit être réessayée." };
  }
  return { ok: true, message: "Compte révoqué et données personnelles anonymisées de façon irréversible." };
}
