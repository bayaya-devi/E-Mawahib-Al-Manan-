import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdministrationMutation } from "@/lib/api/administration-guard";
import { createClient } from "@/lib/supabase/server";

const slotSchema = z.object({
  day_of_week: z.number().int().min(0).max(6),
  starts_at: z.string().regex(/^\d{2}:\d{2}$/),
  ends_at: z.string().regex(/^\d{2}:\d{2}$/),
  room: z.string().max(120).nullable(),
});
const classPayloadSchema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(120),
  level: z.string().max(120),
  capacity: z.string().nullable(),
  teacher_id: z.string().uuid().nullable(),
  student_ids: z.array(z.string().uuid()).max(500),
  status: z.enum(["active", "archived"]),
  schedule_text: z.string().trim().max(2000),
  schedule: z.array(slotSchema).max(14),
});
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), payload: classPayloadSchema }),
  z.object({ action: z.literal("send_schedule"), classId: z.string().uuid() }),
  z.object({ action: z.literal("bulk_transfer"), studentIds: z.array(z.string().uuid()).min(1).max(500), destinationClassId: z.string().uuid() }),
  z.object({ action: z.literal("restore"), classId: z.string().uuid() }),
]);

function classErrorMessage(message: string) {
  return ({
    student_scope_denied: "Impossible de vérifier les élèves sélectionnés. Actualisez la page puis réessayez.",
    teacher_scope_denied: "Impossible de vérifier le professeur sélectionné.",
    primary_teacher_required: "Sélectionnez d’abord le professeur principal de la classe.",
    invalid_schedule_text: "Le texte des horaires est trop long.",
    class_capacity_exceeded: "La capacité de la classe de destination est atteinte.",
    class_has_active_students: "Transférez ou désinscrivez les élèves actifs avant d’archiver cette classe.",
  } as Record<string, string>)[message] ?? message;
}

export async function POST(request: Request) {
  const guard = await requireAdministrationMutation(request);
  if (!guard.ok) return guard.response;
  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return NextResponse.json({ ok: false, message: "Les informations de la classe sont invalides." }, { status: 400 });
  }
  const client = await createClient();
  if (input.data.action === "bulk_transfer") {
    const { data, error } = await client.rpc("admin_bulk_transfer_students" as never, {
      target_student_ids: input.data.studentIds,
      target_class_id: input.data.destinationClassId,
    } as never) as { data: number | null; error: { message: string } | null };
    if (error) return NextResponse.json({ ok: false, message: classErrorMessage(error.message) }, { status: 400 });
    return NextResponse.json({ ok: true, moved: data });
  }
  if (input.data.action === "restore") {
    const { error } = await client.rpc("admin_restore_class" as never, { target_class_id: input.data.classId } as never) as { error: { message: string } | null };
    if (error) return NextResponse.json({ ok: false, message: classErrorMessage(error.message) }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  if (input.data.action === "send_schedule") {
    const { data, error } = await client.rpc("admin_send_class_schedule", {
      target_class_id: input.data.classId,
    });
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 400 });
    return NextResponse.json({ ok: true, id: data });
  }
  const { data, error } = await client.rpc("admin_save_class", {
    payload: input.data.payload,
  });
  if (error) return NextResponse.json({ ok: false, message: classErrorMessage(error.message) }, { status: 400 });
  return NextResponse.json({ ok: true, id: data });
}
