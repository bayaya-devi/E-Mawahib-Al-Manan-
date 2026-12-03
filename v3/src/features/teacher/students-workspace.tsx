"use client";

import { BookOpenText, CheckSquare2, ClipboardPlus, MessageSquareWarning, UserRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Drawer, EmptyState, Skeleton, useToast } from "@/components/ui";
import { getAllSurahs, getSurah } from "@/features/quran/canonical";
import { createClient } from "@/lib/supabase/client";
import type { TeacherStudentListItem } from "./models";

type StudentDetail = {
  latestAssignment: { id: string; content: string; dueAt: string | null } | null;
  memorizedSurahs: Array<{ id: string; surahNumber: number; recordedAt: string }>;
};

export function TeacherStudentsWorkspace({ students }: { students: TeacherStudentListItem[] }) {
  const ordered = useMemo(() => [...students].sort((a, b) => new Intl.Collator("ar", { sensitivity: "base" }).compare(a.name, b.name)), [students]);
  const [active, setActive] = useState<TeacherStudentListItem | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [assigning, setAssigning] = useState(false);
  const [reportingMissing, setReportingMissing] = useState(false);
  const pressTimer = useRef<number | null>(null);
  function toggle(id: string) { setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]); }
  function beginPress(id: string) { pressTimer.current = window.setTimeout(() => toggle(id), 480); }
  function endPress() { if (pressTimer.current) window.clearTimeout(pressTimer.current); pressTimer.current = null; }
  return <div className="teacher-workspace teacher-students">
    <header className="teacher-page-head"><span>المتابعة</span><h1>الطلاب</h1><Button size="sm" variant="secondary" onClick={() => setReportingMissing(true)}><MessageSquareWarning size={17} />الإبلاغ عن طالب غير موجود</Button></header>
    {selected.length ? <div className="student-selection-bar"><strong>{selected.length} محدد</strong><Button size="sm" variant="secondary" onClick={() => setSelected(ordered.map(({ id }) => id))}><CheckSquare2 size={17} />كل الطلاب</Button><Button size="sm" onClick={() => setAssigning(true)}><ClipboardPlus size={17} />إعطاء واجب</Button><Button size="sm" variant="quiet" onClick={() => setSelected([])}>إلغاء</Button></div> : null}
    {ordered.length ? <div className="teacher-student-list">{ordered.map((student) => <article className={selected.includes(student.id) ? "is-selected" : undefined} key={student.id} onPointerDown={() => beginPress(student.id)} onPointerUp={endPress} onPointerCancel={endPress} onContextMenu={(event) => { event.preventDefault(); toggle(student.id); }}>
      <button className="student-select" type="button" aria-label={`تحديد ${student.name}`} aria-pressed={selected.includes(student.id)} onClick={() => toggle(student.id)}><span /></button>
      <button className="student-open" type="button" onClick={() => selected.length ? toggle(student.id) : setActive(student)}><span className="teacher-avatar">{student.name.slice(0, 1)}</span><span><strong>{student.name}</strong><small>{student.className} · {student.lastSurahNumber ? getSurah(student.lastSurahNumber)?.nameArabic : "لا يوجد تقدم"}</small></span><Badge tone="success">متابعة</Badge></button>
    </article>)}</div> : <EmptyState title="لا يوجد طلاب" description="لا يوجد طلاب نشطون مرتبطون بأقسامك." />}
    <Drawer open={Boolean(active)} onOpenChange={(open) => !open && setActive(null)} title="متابعة الطالب">{active ? <StudentSheet student={active} onAssign={() => { setSelected([active.id]); setActive(null); setAssigning(true); }} /> : null}</Drawer>
    <Drawer open={assigning} onOpenChange={setAssigning} title="إعطاء واجب"><AssignmentForm studentIds={selected} onDone={() => { setAssigning(false); setSelected([]); }} /></Drawer>
    <Drawer open={reportingMissing} onOpenChange={setReportingMissing} title="الإبلاغ عن طالب غير موجود"><MissingStudentForm students={students} onDone={() => setReportingMissing(false)} /></Drawer>
  </div>;
}

function StudentSheet({ student, onAssign }: { student: TeacherStudentListItem; onAssign: () => void }) {
  const { showToast } = useToast();
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [followUp, setFollowUp] = useState(false);
  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      const client = createClient();
      const [assignments, recitations] = await Promise.all([
        client.from("assignments").select("id,title,instructions,due_at,created_at").eq("student_id", student.id).order("created_at", { ascending: false }).limit(1),
        client.from("teacher_recitations").select("id,surah_number,recorded_at").eq("student_id", student.id).eq("follow_up_type", "memorization").order("recorded_at", { ascending: false }).limit(3),
      ]);
      if (!alive) return;
      if (assignments.error || recitations.error) showToast({ title: "تعذر تحميل متابعة الطالب", description: "تحقق من الاتصال ثم حاول مجددا.", tone: "info" });
      const assignment = assignments.data?.[0];
      setDetail({ latestAssignment: assignment ? { id: assignment.id, content: assignment.instructions || assignment.title, dueAt: assignment.due_at } : null, memorizedSurahs: (recitations.data ?? []).map((row) => ({ id: row.id, surahNumber: row.surah_number, recordedAt: row.recorded_at })) });
      setLoading(false);
    }
    void load();
    return () => { alive = false; };
  }, [student.id, showToast]);
  return <div className="student-sheet student-sheet--compact">
    <div className="student-sheet__summary"><span className="teacher-avatar is-large">{student.name.slice(0, 1)}</span><strong>{student.name}</strong></div>
    {loading ? <div className="teacher-sheet-loading"><Skeleton /><Skeleton /><Skeleton /></div> : <>
      <section className="student-sheet__section"><h2>آخر واجب</h2>{detail?.latestAssignment ? <div className="student-sheet__entry"><p>{detail.latestAssignment.content}</p><small>{detail.latestAssignment.dueAt ? `تاريخ التسليم: ${formatDate(detail.latestAssignment.dueAt)}` : "لم يحدد تاريخ التسليم"}</small></div> : <p className="student-sheet__empty">لا يوجد واجب مسجل حاليا.</p>}</section>
      <section className="student-sheet__section"><h2>آخر السور المحفوظة</h2>{detail?.memorizedSurahs.length ? <ul className="student-sheet__surahs">{detail.memorizedSurahs.map((item) => <li key={item.id}>{getSurah(item.surahNumber)?.nameArabic ?? `السورة ${item.surahNumber}`}<small>{formatDate(item.recordedAt)}</small></li>)}</ul> : <p className="student-sheet__empty">لا توجد سور محفوظة مسجلة.</p>}</section>
    </>}
    <div className="student-sheet__actions"><Button onClick={onAssign}><ClipboardPlus size={18} />إعطاء واجب</Button><Button variant="secondary" onClick={() => setFollowUp(true)}><BookOpenText size={18} />إضافة متابعة</Button></div>
    <Drawer open={followUp} onOpenChange={setFollowUp} title="إضافة متابعة"><FollowUpForm studentId={student.id} onDone={(entry) => { if (entry.type === "memorization") setDetail((current) => current ? { ...current, memorizedSurahs: [{ id: entry.id, surahNumber: entry.surahNumber, recordedAt: entry.recordedAt }, ...current.memorizedSurahs].slice(0, 3) } : current); setFollowUp(false); }} /></Drawer>
  </div>;
}

function AssignmentForm({ studentIds, onDone }: { studentIds: string[]; onDone: () => void }) {
  const { showToast } = useToast(); const [content, setContent] = useState(""); const [due, setDue] = useState(""); const [busy, setBusy] = useState(false);
  async function submit() {
    if (busy || !studentIds.length || content.trim().length < 2 || !due) return;
    setBusy(true);
    const { error } = await createClient().rpc("teacher_assign_freeform_work", { target_student_ids: studentIds, target_content: content.trim(), target_due_at: due });
    setBusy(false);
    if (error) return showToast({ title: "تعذر إرسال الواجب", description: "تحقق من الطلاب والاتصال ثم حاول مجددا.", tone: "info" });
    showToast({ title: `تم إرسال الواجب إلى ${studentIds.length} طالب`, tone: "success" }); onDone();
  }
  return <div className="teacher-form assignment-form"><p><UserRound size={17} />{studentIds.length} طالب</p><label>الواجب<textarea autoFocus required maxLength={2000} value={content} onChange={(event) => setContent(event.target.value)} /></label><label>تاريخ التسليم<input required type="date" value={due} onChange={(event) => setDue(event.target.value)} /></label><Button loading={busy} disabled={!due || content.trim().length < 2 || !studentIds.length} onClick={() => void submit()}><BookOpenText size={18} />إرسال الواجب</Button></div>;
}

function FollowUpForm({ studentId, onDone }: { studentId: string; onDone: (entry: { id: string; type: string; surahNumber: number; recordedAt: string }) => void }) {
  const { showToast } = useToast(); const surahs = getAllSurahs(); const [type, setType] = useState("reading"); const [surah, setSurah] = useState(1); const [from, setFrom] = useState(1); const [to, setTo] = useState(7); const [score, setScore] = useState(""); const [appreciation, setAppreciation] = useState("good"); const [comment, setComment] = useState(""); const [busy, setBusy] = useState(false);
  const maxVerse = getSurah(surah)?.verseCount ?? 1;
  function changeSurah(value: number) { setSurah(value); setFrom(1); setTo(getSurah(value)?.verseCount ?? 1); }
  async function submit() {
    const numericScore = Number(score);
    if (busy || !Number.isFinite(numericScore) || numericScore < 0 || numericScore > 20 || from < 1 || to < from || to > maxVerse) return;
    setBusy(true);
    const { data, error } = await createClient().rpc("teacher_record_compact_follow_up", { target_student_id: studentId, target_follow_up_type: type, target_surah_number: surah, target_verse_from: from, target_verse_to: to, target_score: numericScore, target_appreciation: appreciation as "excellent" | "very_good" | "good" | "acceptable" | "needs_review", target_comment: comment.trim() || null });
    setBusy(false);
    if (error || !data) return showToast({ title: "تعذر حفظ المتابعة", description: "تحقق من البيانات والاتصال ثم حاول مجددا.", tone: "info" });
    showToast({ title: "تم حفظ المتابعة", tone: "success" }); onDone({ id: data, type, surahNumber: surah, recordedAt: new Date().toISOString() });
  }
  return <div className="teacher-form follow-up-form"><label>نوع المتابعة<select value={type} onChange={(event) => setType(event.target.value)}><option value="reading">قراءة</option><option value="memorization">حفظ</option><option value="review">مراجعة</option></select></label><label>السورة<select value={surah} onChange={(event) => changeSurah(Number(event.target.value))}>{surahs.map((item) => <option key={item.number} value={item.number}>{item.number} · {item.nameArabic}</option>)}</select></label><div className="form-pair"><label>من الآية<input type="number" min="1" max={maxVerse} value={from} onChange={(event) => setFrom(Number(event.target.value))} /></label><label>إلى الآية<input type="number" min="1" max={maxVerse} value={to} onChange={(event) => setTo(Number(event.target.value))} /></label></div><label>النقطة<input required type="number" min="0" max="20" step="0.25" value={score} onChange={(event) => setScore(event.target.value)} /></label><label>التقدير<select value={appreciation} onChange={(event) => setAppreciation(event.target.value)}><option value="excellent">ممتاز</option><option value="very_good">جيد جدا</option><option value="good">جيد</option><option value="acceptable">متوسط</option><option value="needs_review">يحتاج إلى مراجعة</option></select></label><label>ملاحظة<textarea maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} /></label><Button loading={busy} disabled={!score || Number(score) < 0 || Number(score) > 20 || from < 1 || to < from || to > maxVerse} onClick={() => void submit()}>حفظ المتابعة</Button></div>;
}

function MissingStudentForm({ students, onDone }: { students: TeacherStudentListItem[]; onDone: () => void }) {
  const { showToast } = useToast(); const classes = useMemo(() => Array.from(new Map(students.map((student) => [student.classId, student.className])).entries()), [students]); const [classId, setClassId] = useState(classes[0]?.[0] ?? ""); const [studentName, setStudentName] = useState(""); const [details, setDetails] = useState(""); const [busy, setBusy] = useState(false);
  async function submit() { const name = studentName.trim(); if (busy || !classId || name.length < 2) return; const className = classes.find(([id]) => id === classId)?.[1] ?? "—"; const title = `[طالب غير موجود] ${name}`; setBusy(true); const client = createClient(); const duplicate = await client.from("teacher_requests").select("id").eq("kind", "general").eq("title", title).in("status", ["submitted", "seen", "in_review"]).limit(1).maybeSingle(); if (duplicate.data) { setBusy(false); return showToast({ title: "سبق إرسال هذا البلاغ", description: "يمكنك متابعة حالته في ملفك.", tone: "info" }); } const result = await client.rpc("teacher_create_request", { target_kind: "general", target_title: title, target_details: `القسم: ${className}\nمعرف القسم: ${classId}${details.trim() ? `\nمعلومات إضافية: ${details.trim()}` : ""}`, target_starts_on: new Date().toISOString().slice(0, 10), target_ends_on: null }); setBusy(false); if (result.error) return showToast({ title: "تعذر إرسال البلاغ", description: "تحقق من الاتصال ثم حاول مجددا.", tone: "info" }); showToast({ title: "تم إرسال البلاغ إلى الإدارة", tone: "success" }); onDone(); }
  return <div className="teacher-form"><label>القسم<select value={classId} onChange={(event) => setClassId(event.target.value)}>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label><label>اسم الطالب<input autoComplete="off" maxLength={120} value={studentName} onChange={(event) => setStudentName(event.target.value)} /></label><label>معلومات إضافية اختيارية<textarea maxLength={600} value={details} onChange={(event) => setDetails(event.target.value)} /></label><Button loading={busy} disabled={!classId || studentName.trim().length < 2} onClick={() => void submit()}><MessageSquareWarning size={18} />إرسال إلى الإدارة</Button></div>;
}

function formatDate(value: string): string { return new Intl.DateTimeFormat("ar-MA", { dateStyle: "medium", timeZone: "Africa/Casablanca" }).format(new Date(value)); }
