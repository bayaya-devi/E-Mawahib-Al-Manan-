"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Pencil, Plus, Send, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button, Drawer, EmptyState, useToast } from "@/components/ui";
import type { Json } from "@/types/database";
import type { AdminCommandData, CommandClass } from "./models";

type ScheduleRow = { dayOfWeek: number; startsAt: string; endsAt: string; room: string };
type ClassForm = { id: string; name: string; level: string; capacity: string; teacherId: string; studentIds: string[]; scheduleText: string; schedule: ScheduleRow[]; status: "active" | "archived" };
const dayNames = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

export function AdminClassWorkspace({ data }: { data: AdminCommandData }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [form, setForm] = useState<ClassForm>(blankForm());
  const teachers = useMemo(() => data.people.filter((row) => row.role === "teacher" && row.status === "active"), [data.people]);
  const students = useMemo(() => data.people.filter((row) => row.role === "student" && row.status === "active"), [data.people]);
  const classes = data.classes.filter((row) => row.status !== "archived");

  function edit(row?: CommandClass) {
    setForm(row ? {
      id: row.id,
      name: row.name,
      level: row.level ?? "",
      capacity: row.capacity ? String(row.capacity) : "",
      teacherId: row.teacherId ?? "",
      studentIds: row.studentIds,
      scheduleText: row.scheduleText ?? "",
      schedule: row.schedule.map((slot) => ({ dayOfWeek: slot.dayOfWeek, startsAt: slot.startsAt.slice(0, 5), endsAt: slot.endsAt.slice(0, 5), room: slot.room ?? "" })),
      status: "active",
    } : blankForm());
    setOpen(true);
  }

  async function save(nextStatus: "active" | "archived" = form.status) {
    if (busy || !form.name.trim()) return;
    setBusy(true);
    const payload: Json = {
      id: form.id || null,
      name: form.name.trim(),
      level: form.level.trim(),
      capacity: form.capacity || null,
      teacher_id: form.teacherId || null,
      student_ids: form.studentIds,
      status: nextStatus,
      schedule_text: form.scheduleText.trim(),
      schedule: form.schedule.map((row) => ({ day_of_week: row.dayOfWeek, starts_at: row.startsAt, ends_at: row.endsAt, room: row.room.trim() || null })),
    };
    const response = await fetch("/api/admin/classes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "save", payload }),
    });
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    setBusy(false);
    if (!response.ok) {
      showToast({ title: "Impossible d’enregistrer la classe", description: result?.message ?? "Vérifiez les informations puis réessayez.", tone: "info" });
      return;
    }
    setOpen(false);
    showToast({ title: nextStatus === "archived" ? "Classe archivée" : "Classe enregistrée", tone: "success" });
    router.refresh();
  }

  async function sendSchedule(classId: string) {
    if (sendingId) return;
    setSendingId(classId);
    const response = await fetch("/api/admin/classes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "send_schedule", classId }),
    });
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    setSendingId(null);
    if (!response.ok) {
      showToast({ title: "Impossible d’envoyer les horaires", description: result?.message ?? "Réessayez dans un instant.", tone: "info" });
      return;
    }
    showToast({ title: "Horaires envoyés", tone: "success" });
  }

  return <div className="command-page">
    <header className="admin-page-head"><div><h1>Classes</h1><p>Professeurs, élèves et horaires depuis une seule source officielle.</p></div><Button onClick={() => edit()}><Plus size={18}/>Nouvelle classe</Button></header>
    {classes.length ? <div className="admin-class-grid">{classes.map((row) => <article key={row.id}>
      <div className="admin-class-title"><span><UsersRound size={20}/></span><div><strong>{row.name}</strong><small>{row.level || "Niveau non renseigné"}</small></div></div>
      <dl><div><dt>Professeur</dt><dd>{data.people.find((person) => person.id === row.teacherId)?.name ?? "Non attribué"}</dd></div><div><dt>Élèves</dt><dd>{row.students}</dd></div></dl>
      <div className="admin-class-schedule">{row.scheduleText ? <p><CalendarClock size={16}/><span>{row.scheduleText}</span></p> : row.schedule.length ? row.schedule.map((slot) => <p key={slot.id}><CalendarClock size={16}/><span>{dayNames[slot.dayOfWeek]} · {slot.startsAt.slice(0,5)}–{slot.endsAt.slice(0,5)}</span></p>) : <small>Aucun horaire renseigné.</small>}</div>
      <div className="admin-class-actions"><Button size="sm" variant="secondary" onClick={() => edit(row)}><Pencil size={16}/>Modifier</Button><Button size="sm" variant="quiet" loading={sendingId === row.id} disabled={(!row.schedule.length && !row.scheduleText) || Boolean(sendingId)} onClick={() => void sendSchedule(row.id)}><Send size={16}/>Envoyer les horaires</Button></div>
    </article>)}</div> : <EmptyState title="Aucune classe" description="Créez une première classe puis attribuez le professeur, les élèves et les horaires."/>}
    <Drawer open={open} onOpenChange={setOpen} title={form.id ? "Modifier la classe" : "Nouvelle classe"}>
      <div className="command-form admin-class-form">
        <div className="form-pair"><label>Nom de la classe<input value={form.name} onChange={(event) => setForm({...form,name:event.target.value})}/></label><label>Niveau<input value={form.level} onChange={(event) => setForm({...form,level:event.target.value})}/></label></div>
        <div className="form-pair"><label>Professeur<select value={form.teacherId} onChange={(event) => setForm({...form,teacherId:event.target.value})}><option value="">Choisir un professeur</option>{teachers.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Capacité<input type="number" min="1" value={form.capacity} onChange={(event) => setForm({...form,capacity:event.target.value})}/></label></div>
        <label>Horaires<textarea rows={3} value={form.scheduleText} placeholder="Exemple : mardi et jeudi, 18:00–20:00" onChange={(event) => setForm({...form,scheduleText:event.target.value})}/></label>
        <fieldset className="admin-checks"><legend>Élèves de la classe</legend>{students.map((student) => <label key={student.id}><input type="checkbox" checked={form.studentIds.includes(student.id)} onChange={(event) => setForm({...form,studentIds:event.target.checked?[...form.studentIds,student.id]:form.studentIds.filter((id)=>id!==student.id)})}/>{student.name}</label>)}</fieldset>
        <div className="admin-schedule-editor"><div className="command-heading"><h2>Créneaux</h2><Button size="sm" variant="secondary" onClick={() => setForm({...form,schedule:[...form.schedule,{dayOfWeek:2,startsAt:"18:00",endsAt:"20:00",room:""}]})}><Plus size={16}/>Créneau</Button></div>{form.schedule.map((slot,index) => <div className="admin-schedule-row" key={`${index}-${slot.dayOfWeek}`}><select aria-label="Jour" value={slot.dayOfWeek} onChange={(event) => replaceSchedule(index,{...slot,dayOfWeek:Number(event.target.value)})}>{dayNames.map((name,day) => <option key={name} value={day}>{name}</option>)}</select><input aria-label="Début" type="time" value={slot.startsAt} onChange={(event)=>replaceSchedule(index,{...slot,startsAt:event.target.value})}/><input aria-label="Fin" type="time" value={slot.endsAt} onChange={(event)=>replaceSchedule(index,{...slot,endsAt:event.target.value})}/><input aria-label="Salle" placeholder="Salle" value={slot.room} onChange={(event)=>replaceSchedule(index,{...slot,room:event.target.value})}/><Button size="sm" variant="quiet" onClick={()=>setForm({...form,schedule:form.schedule.filter((_,position)=>position!==index)})}>Supprimer</Button></div>)}</div>
        <div className="admin-class-save"><Button loading={busy} disabled={!form.name.trim() || !form.teacherId || busy} onClick={() => void save()}>Enregistrer</Button>{form.id ? <Button variant="danger" loading={busy} disabled={busy} onClick={() => { if (window.confirm("Archiver cette classe tout en conservant son historique ?")) void save("archived"); }}>Archiver</Button> : null}</div>
      </div>
    </Drawer>
  </div>;

  function replaceSchedule(index: number, value: ScheduleRow) {
    setForm((current) => ({ ...current, schedule: current.schedule.map((row, position) => position === index ? value : row) }));
  }
}

function blankForm(): ClassForm { return { id: "", name: "", level: "", capacity: "30", teacherId: "", studentIds: [], scheduleText: "", schedule: [], status: "active" }; }
