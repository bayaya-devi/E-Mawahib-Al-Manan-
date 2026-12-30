"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CircleDollarSign,
  Download,
  FileText,
  Search,
  WalletCards,
} from "lucide-react";
import {
  Badge,
  Button,
  ButtonLink,
  Dialog,
  EmptyState,
  useToast,
} from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { ACCOUNT_PASSWORD_MIN_LENGTH } from "@/features/identity/domain/password-policy";
import type { AdminCommandData, CommandPerson } from "./models";
import { AccountDialog } from "./account-dialog";
import { AccountStatusControls } from "./account-status-controls";
import { filterAdminPeople } from "./people-filter";
import { AdminAbsenceDialog } from "@/features/teacher/absence-history";

export function AdminPeopleWorkspace({
  kind,
  data,
  initialStatus = "active",
}: {
  kind: "student" | "teacher";
  data: AdminCommandData;
  initialStatus?: string;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const rows = useMemo(
    () => filterAdminPeople(data.people, kind, query, filter, statusFilter),
    [data.people, kind, filter, query, statusFilter],
  );
  return (
    <div className="command-page">
      <PageHead
        title={kind === "teacher" ? "Professeurs" : "Élèves"}
        action={
          <AccountDialog
            schoolId={data.school?.id ?? null}
            defaultRole={kind}
            data={data}
          />
        }
      />
      {kind === "student" ? <StudentOverview data={data} /> : null}
      <div className="admin-local-tools">
        <label>
          <Search size={18} />
          <input
            aria-label="Recherche"
            placeholder="Rechercher par prénom ou nom"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="Filtrer"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">Tous</option>
          <option value="male">Garçons</option>
          <option value="female">Filles</option>
          {kind === "student" &&
            data.classes.map((c) => (
              <option key={c.id} value={`class:${c.id}`}>
                {c.name}
              </option>
            ))}
        </select>
        <select
          aria-label="Statut du compte"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="active">Comptes actifs</option>
          <option value="pending">En attente</option>
          <option value="suspended">Comptes suspendus</option>
          <option value="all">Tous les statuts</option>
        </select>
      </div>
      {kind === "student" ? (
        <div className="admin-bulk-actions">
          <span>{selectedStudentIds.length} élève{selectedStudentIds.length > 1 ? "s" : ""} sélectionné{selectedStudentIds.length > 1 ? "s" : ""}</span>
          <BulkTransferDialog
            classes={data.classes}
            people={data.people}
            selectedIds={selectedStudentIds}
            onComplete={() => setSelectedStudentIds([])}
          />
        </div>
      ) : null}
      {rows.length ? (
        <div className="admin-people-table" role="list">
          {rows.map((person) => (
            <PersonRow
              key={person.id}
              person={person}
              data={data}
              selected={selectedStudentIds.includes(person.id)}
              {...(kind === "student" ? { onSelectionChange: (checked: boolean) => setSelectedStudentIds((current) => checked ? [...new Set([...current, person.id])] : current.filter((id) => id !== person.id)) } : {})}
            />
          ))}
        </div>
      ) : (
        <EmptyState title="Aucun résultat" description="Modifiez la recherche ou les filtres." />
      )}
    </div>
  );
}

function StudentOverview({ data }: { data: AdminCommandData }) {
  const activeStudents = data.people.filter(
    (person) => person.role === "student" && person.status === "active" && !person.deletedAt,
  ).length;
  const activeTeachers = data.people.filter(
    (person) => person.role === "teacher" && person.status === "active" && !person.deletedAt,
  ).length;

  return (
    <section className="admin-student-overview" aria-label="Synthèse des inscriptions">
      <article>
        <span>Élèves actifs</span>
        <strong>{activeStudents}</strong>
      </article>
      <article>
        <span>Professeurs actifs</span>
        <strong>{activeTeachers}</strong>
      </article>
      <article className="admin-student-overview__classes">
        <span>Effectifs par classe</span>
        <div>
          {data.classes.filter((item) => item.status === "active").map((item) => (
            <small key={item.id}><b>{item.name}</b>{item.students} élève{item.students > 1 ? "s" : ""}</small>
          ))}
          {!data.classes.some((item) => item.status === "active") ? <small>Aucune classe active.</small> : null}
        </div>
      </article>
    </section>
  );
}

function PersonRow({
  person,
  data,
  selected = false,
  onSelectionChange,
}: {
  person: CommandPerson;
  data: AdminCommandData;
  selected?: boolean;
  onSelectionChange?: (checked: boolean) => void;
}) {
  return (
    <article role="listitem">
      {onSelectionChange ? <input className="admin-person-select" type="checkbox" checked={selected} aria-label={`Sélectionner ${person.name}`} onChange={(event) => onSelectionChange(event.target.checked)} /> : null}
      <span className="admin-person-avatar">{person.name.slice(0, 1)}</span>
      <div>
        <strong>{person.name}</strong>
        <small>
          {person.className ??
            (person.role === "teacher" ? "Aucune classe" : "Aucune classe attribuée")}
        </small>
      </div>
      {person.monthlyAmount === 0 ? (
        <Badge tone="success">Exonéré · 0 DH</Badge>
      ) : (
        <Badge tone="neutral">{person.monthlyAmount ?? 0} DH</Badge>
      )}
      {person.status !== "active" ? (
        <Badge tone="warning">
          {person.deletedAt
            ? "Archivé"
            : accountStatusLabelFr(person.status)}
        </Badge>
      ) : null}
      <PersonDialog person={person} data={data} />
    </article>
  );
}

function BulkTransferDialog({
  classes,
  people,
  selectedIds,
  onComplete,
}: {
  classes: AdminCommandData["classes"];
  people: AdminCommandData["people"];
  selectedIds: string[];
  onComplete: () => void;
}) {
  const [destinationClassId, setDestinationClassId] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  const destinations = classes.filter((item) => item.status === "active");
  const origins = Array.from(
    new Set(
      people
        .filter((person) => selectedIds.includes(person.id))
        .map((person) => person.className ?? "Sans classe active"),
    ),
  );

  async function transfer() {
    if (!destinationClassId || !selectedIds.length || busy) return;
    setBusy(true);
    const response = await fetch("/api/admin/classes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "bulk_transfer", studentIds: selectedIds, destinationClassId }),
    });
    const result = (await response.json().catch(() => null)) as { message?: string; moved?: number } | null;
    setBusy(false);
    if (!response.ok) {
      showToast({ title: "Transfert impossible", description: result?.message ?? "Vérifiez la classe de destination.", tone: "info" });
      return;
    }
    showToast({ title: "Transfert terminé", description: `${result?.moved ?? selectedIds.length} élève(s) transféré(s).`, tone: "success" });
    setDestinationClassId("");
    setOpen(false);
    onComplete();
    router.refresh();
  }

  return (
    <Dialog
      trigger={<Button variant="secondary" disabled={!selectedIds.length}>Transférer la sélection</Button>}
      title="Transfert groupé d’élèves"
      description={`${selectedIds.length} élève(s) seront transférés sans modifier leurs comptes, historiques, étoiles ou progression.`}
      open={open}
      onOpenChange={setOpen}
    >
      <div className="command-form">
        <p className="command-form__hint">
          Origine&nbsp;: {origins.join(", ") || "Aucune classe active"}.
        </p>
        <label>
          Classe de destination
          <select value={destinationClassId} onChange={(event) => setDestinationClassId(event.target.value)}>
            <option value="">Choisir une classe</option>
            {destinations.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.students} élève{item.students > 1 ? "s" : ""}</option>)}
          </select>
        </label>
        <p className="command-form__hint">La capacité de la destination est contrôlée avant le transfert. Une erreur annule l’opération entière.</p>
        <Button loading={busy} disabled={!destinationClassId || !selectedIds.length || busy} onClick={() => void transfer()}>Confirmer le transfert</Button>
      </div>
    </Dialog>
  );
}

function PersonDialog({
  person,
  data,
}: {
  person: CommandPerson;
  data: AdminCommandData;
}) {
  const [form, setForm] = useState({
    first_name: person.firstName ?? "",
    last_name: person.lastName ?? "",
    gender: person.gender ?? "unspecified",
    phone: person.phone ?? "",
    email: person.email ?? "",
    monthly_amount: String(person.monthlyAmount ?? 0),
    guardian_name: person.guardianName ?? "",
    guardian_phone: person.guardianPhone ?? "",
    guardian_secondary_phone: person.guardianSecondaryPhone ?? "",
    can_leave_alone: person.canLeaveAlone,
    date_of_birth: person.dateOfBirth ?? "",
    age_category: person.ageCategory ?? "",
    identity_document_received: person.identityDocumentReceived,
    birth_certificate_received: person.birthCertificateReceived,
    guardian_identity_received: person.guardianIdentityReceived,
    accessibility_notes: person.accessibilityNotes ?? "",
    class_id: person.classId ?? "",
    class_ids: person.classIds,
    teacher_ids: person.teacherIds,
  });
  const [busy, setBusy] = useState(false);
  const [siblingId, setSiblingId] = useState("");
  const [siblingBusy, setSiblingBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  async function save() {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/people/${person.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          firstName: form.first_name,
          lastName: form.last_name,
          gender: form.gender,
          phone: form.phone,
          email: form.email,
          monthlyAmount: form.monthly_amount,
          guardianName: form.guardian_name,
          guardianFirstName: form.guardian_name,
          guardianPhone: form.guardian_phone,
          guardianSecondaryPhone: form.guardian_secondary_phone,
          canLeaveAlone: form.can_leave_alone,
          dateOfBirth: form.date_of_birth || undefined,
          ageCategory: form.age_category || null,
          identityDocumentReceived: form.identity_document_received,
          birthCertificateReceived: form.birth_certificate_received,
          guardianIdentityReceived: form.guardian_identity_received,
          accessibilityNotes: form.accessibility_notes,
          classId: form.class_id || undefined,
          classIds: form.class_ids,
          teacherIds: form.teacher_ids,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!response.ok)
        return showToast({
          title: result?.message ?? "تعذر حفظ الملف",
          tone: "info",
        });
      showToast({ title: "تم حفظ الملف", tone: "success" });
      router.refresh();
    } catch {
      showToast({
        title: "تعذر الاتصال بالخدمة. حاول مرة أخرى.",
        tone: "info",
      });
    } finally {
      setBusy(false);
    }
  }
  async function setSiblingLink(active: boolean) {
    if (!siblingId || siblingBusy) return;
    setSiblingBusy(true);
    const { error } = await createClient().rpc(
      "admin_set_student_sibling_link",
      {
        source_student: person.id,
        target_student: siblingId,
        make_active: active,
      },
    );
    setSiblingBusy(false);
    if (error)
      return showToast({
        title: "تعذر تحديث رابط الإخوة",
        description: error.message,
        tone: "info",
      });
    showToast({
      title: active ? "تم ربط الحسابين" : "تم إلغاء الربط فوراً",
      tone: "success",
    });
    router.refresh();
  }
  const related =
    person.role === "student"
      ? data.payments
          .filter((x) => x.studentId === person.id)
          .map((x) => ({
            id: x.id,
            text: `${x.month} · ${x.received} DH · ${x.status}`,
          }))
      : data.salaries
          .filter((x) => x.teacherName === person.name)
          .map((x) => ({
            id: x.id,
            text: `${x.month} · ${x.net} DH · ${x.status}`,
          }));
  return (
    <Dialog
      trigger={
        <Button size="sm" variant="secondary">
          فتح الملف
        </Button>
      }
      title={person.name}
      description="المعلومات الأساسية ثم التفاصيل عند الحاجة."
    >
      <div className="command-form">
        <div className="person-inline-stats">
          <span>
            السور <b>{person.mastered}</b>
          </span>
          <span>
            الغياب <b>{person.absences}</b>
          </span>
          <span>
            التأخر <b>{person.late}</b>
          </span>
        </div>
        <div className="form-pair">
          <label>
            الاسم
            <input
              value={form.first_name}
              onChange={(e) => setForm({ ...form, first_name: e.target.value })}
            />
          </label>
          <label>
            النسب
            <input
              value={form.last_name}
              onChange={(e) => setForm({ ...form, last_name: e.target.value })}
            />
          </label>
        </div>
        <label>
          الجنس
          <select
            value={form.gender}
            onChange={(e) => setForm({ ...form, gender: e.target.value })}
          >
            <option value="unspecified">غير محدد</option>
            <option value="male">ذكر</option>
            <option value="female">أنثى</option>
          </select>
        </label>
        {person.role === "teacher" ? (
          <>
            <div className="form-pair">
              <label>
                الهاتف
                <input
                  dir="ltr"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </label>
              <label>
                البريد
                <input
                  dir="ltr"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </label>
            </div>
            <label>
              الأجر الشهري
              <input
                type="number"
                min="0"
                value={form.monthly_amount}
                onChange={(e) =>
                  setForm({ ...form, monthly_amount: e.target.value })
                }
              />
            </label>
            <fieldset className="admin-checks">
              <legend>الأقسام المكلف بها</legend>
              {data.classes.map((classRow) => (
                <label key={classRow.id}>
                  <input
                    type="checkbox"
                    checked={form.class_ids.includes(classRow.id)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        class_ids: e.target.checked
                          ? [...form.class_ids, classRow.id]
                          : form.class_ids.filter((id) => id !== classRow.id),
                      })
                    }
                  />
                  {classRow.name}
                </label>
              ))}
            </fieldset>
          </>
        ) : (
          <>
            <label>
              تاريخ الميلاد
              <input
                type="date"
                value={form.date_of_birth}
                onChange={(e) =>
                  setForm({ ...form, date_of_birth: e.target.value })
                }
              />
            </label>
            <label>
              الفئة العمرية للواجهة
              <select
                value={form.age_category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    age_category: e.target.value as typeof form.age_category,
                  })
                }
              >
                <option value="">واجهة محايدة</option>
                <option value="CHILD_5_8">من 5 إلى 8 سنوات</option>
                <option value="TEEN_9_18">من 9 إلى 18 سنة</option>
                <option value="ADULT_19_PLUS">19 سنة فما فوق</option>
              </select>
            </label>
            <label>
              القسم
              <select
                value={form.class_id}
                onChange={(e) => {
                  const classId = e.target.value;
                  const selectedClass = data.classes.find(
                    (item) => item.id === classId,
                  );
                  setForm({
                    ...form,
                    class_id: classId,
                    teacher_ids: selectedClass?.teacherId
                      ? [selectedClass.teacherId]
                      : [],
                  });
                }}
              >
                <option value="">اختر</option>
                {data.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              الأستاذ المسؤول
              <select
                value={form.teacher_ids[0] ?? ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    teacher_ids: e.target.value ? [e.target.value] : [],
                  })
                }
              >
                <option value="">اختر الأستاذ</option>
                {data.people
                  .filter(
                    (item) =>
                      item.role === "teacher" && item.status === "active",
                  )
                  .map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {teacher.name}
                    </option>
                  ))}
              </select>
            </label>
            <fieldset className="admin-checks">
              <legend>التبديل الآمن بين حسابات الإخوة</legend>
              <select
                aria-label="حساب الأخ أو الأخت"
                value={siblingId}
                onChange={(event) => setSiblingId(event.target.value)}
              >
                <option value="">اختر حساباً</option>
                {data.people
                  .filter(
                    (item) =>
                      item.role === "student" &&
                      item.id !== person.id &&
                      item.status === "active",
                  )
                  .map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.name}
                      {student.className ? ` · ${student.className}` : ""}
                    </option>
                  ))}
              </select>
              <div className="form-pair">
                <Button
                  size="sm"
                  loading={siblingBusy}
                  disabled={!siblingId}
                  onClick={() => void setSiblingLink(true)}
                >
                  ربط الحسابين
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={siblingBusy}
                  disabled={!siblingId}
                  onClick={() => void setSiblingLink(false)}
                >
                  إلغاء الربط
                </Button>
              </div>
            </fieldset>
            <label>
              الولي
              <input
                value={form.guardian_name}
                onChange={(e) =>
                  setForm({ ...form, guardian_name: e.target.value })
                }
              />
            </label>
            <div className="form-pair">
              <label>
                هاتف الولي
                <input
                  dir="ltr"
                  value={form.guardian_phone}
                  onChange={(e) =>
                    setForm({ ...form, guardian_phone: e.target.value })
                  }
                />
              </label>
              <label>
                هاتف ثانٍ
                <input
                  dir="ltr"
                  value={form.guardian_secondary_phone}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      guardian_secondary_phone: e.target.value,
                    })
                  }
                />
              </label>
            </div>
            <label className="toggle-line">
              <input
                type="checkbox"
                checked={form.can_leave_alone}
                onChange={(e) =>
                  setForm({ ...form, can_leave_alone: e.target.checked })
                }
              />
              يسمح له بالعودة وحده بعد الحصة
            </label>
            <label>
              الواجب الشهري
              <input
                type="number"
                min="0"
                value={form.monthly_amount}
                onChange={(e) =>
                  setForm({ ...form, monthly_amount: e.target.value })
                }
              />
            </label>
            <fieldset className="admin-checks">
              <legend>وثائق التسجيل</legend>
              {(
                [
                  ["identity_document_received", "وثيقة الهوية"],
                  ["birth_certificate_received", "عقد الازدياد"],
                  ["guardian_identity_received", "بطاقة هوية الولي"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={form[key]}
                    onChange={(event) =>
                      setForm({ ...form, [key]: event.target.checked })
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <label>
              خصوصية أو تيسير مطلوب
              <textarea
                value={form.accessibility_notes}
                onChange={(e) =>
                  setForm({ ...form, accessibility_notes: e.target.value })
                }
              />
            </label>
          </>
        )}
        <Button loading={busy} onClick={() => void save()}>
          حفظ التعديلات
        </Button>
        <PaymentDialog person={person} classes={data.classes} />
        <CredentialsDialog person={person} />
        {person.role === "student" ? <AdminAbsenceDialog studentId={person.id} name={person.name} className={person.className}/> : null}
        <AccountStatusControls
          userId={person.id}
          schoolId={data.school?.id ?? null}
          status={person.status}
          deletedAt={person.deletedAt}
        />
        <details>
          <summary>سجل الأداءات</summary>
          {related.length ? (
            related.map((row) => <p key={row.id}>{row.text}</p>)
          ) : (
            <p>لا توجد عمليات.</p>
          )}
        </details>
        <ButtonLink variant="quiet" href={`/admin/people/${person.id}`}>
          السجل الكامل
        </ButtonLink>
      </div>
    </Dialog>
  );
}

function CredentialsDialog({ person }: { person: CommandPerson }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  async function save() {
    setBusy(true);
    const response = await fetch(
      `/api/admin/accounts/${person.id}/credentials`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          login: login || undefined,
          temporaryPassword: password || undefined,
        }),
      },
    );
    setBusy(false);
    if (!response.ok)
      return showToast({ title: "تعذر تحديث الدخول", tone: "info" });
    setLogin("");
    setPassword("");
    showToast({ title: "تم تحديث بيانات الدخول", tone: "success" });
  }
  return (
    <Dialog
      trigger={<Button variant="quiet">إدارة الدخول</Button>}
      title="إدارة بيانات الدخول"
      description="لا يمكن عرض كلمة المرور الحالية. يمكن فقط تعيين كلمة مؤقتة جديدة."
    >
      <div className="command-form">
        {person.role === "teacher" ? (
          <label>
            اسم دخول جديد
            <input
              dir="ltr"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
            />
          </label>
        ) : (
          <p className="command-form__hint">
            اسم دخول الطالب يُنشأ تلقائيا من الاسم والنسب عند حفظ الملف.
          </p>
        )}
        <label>
          كلمة مؤقتة جديدة
          <input
            dir="ltr"
            type="password"
            minLength={ACCOUNT_PASSWORD_MIN_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <Button
          loading={busy}
          disabled={
            (!login && !password) ||
            (password.length > 0 &&
              password.length < ACCOUNT_PASSWORD_MIN_LENGTH)
          }
          onClick={() => void save()}
        >
          تحديث آمن
        </Button>
      </div>
    </Dialog>
  );
}

function PaymentDialog({ person, classes }: { person: CommandPerson; classes: AdminCommandData["classes"] }) {
  const now = localDateInputValue();
  const [month, setMonth] = useState(now.slice(0, 7));
  const [amount, setAmount] = useState(String(person.monthlyAmount ?? 0));
  const [date, setDate] = useState(now);
  const [note, setNote] = useState("");
  const assignedClasses = person.role === "teacher" ? classes.filter((item) => person.classIds.includes(item.id)) : [];
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const allocationTotal = Object.values(allocations).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const allocationMismatch = person.role === "teacher" && assignedClasses.length > 1 && Math.abs(allocationTotal - Number(amount)) > 0.004;
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  async function submit() {
    setBusy(true);
    const response = await fetch("/api/admin/finance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: person.role === "student" ? "student_payment" : "teacher_salary",
        ...(person.role === "student"
          ? { studentId: person.id }
          : { teacherId: person.id }),
        month,
        amount: Number(amount),
        paidOn: date,
        note: note || null,
        allocations: person.role === "teacher" && assignedClasses.length > 1
          ? assignedClasses.map((item) => ({ classId: item.id, amount: Number(allocations[item.id] ?? 0) }))
          : null,
      }),
    });
    const result = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    setBusy(false);
    if (!response.ok)
      return showToast({
        title: result?.message ?? "تعذر تسجيل العملية",
        tone: "info",
      });
    showToast({ title: "تم التسجيل وربط المالية", tone: "success" });
    router.refresh();
  }
  return (
    <Dialog
      trigger={
        <Button variant="secondary">
          <CircleDollarSign size={17} />
          {person.role === "student" ? "تسجيل أداء" : "تسجيل أجر"}
        </Button>
      }
      title={
        person.role === "student" ? "تسجيل أداء الطالب" : "تسجيل أجر الأستاذ"
      }
      description="تُحدّث المالية آليا دون إعادة الإدخال."
    >
      <div className="command-form">
        <label>
          الشهر
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </label>
        {person.role === "teacher" && assignedClasses.length > 1 ? (
          <fieldset className="admin-checks">
            <legend>Répartition manuelle par classe</legend>
            {assignedClasses.map((item) => (
              <label key={item.id}>
                {item.name}
                <input type="number" min="0" step="0.01" value={allocations[item.id] ?? ""} onChange={(event) => setAllocations((current) => ({ ...current, [item.id]: event.target.value }))} />
              </label>
            ))}
            <small>Total : {allocationTotal.toFixed(2)} DH</small>
          </fieldset>
        ) : null}
        <label>
          المبلغ الفعلي
          <input
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          التاريخ
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          ملاحظة
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Button
          loading={busy}
          disabled={Number(amount) < 0 || allocationMismatch}
          onClick={() => void submit()}
        >
          تأكيد العملية
        </Button>
      </div>
    </Dialog>
  );
}

function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function AdminParentsWorkspace({ data }: { data: AdminCommandData }) {
  const [classFilter, setClassFilter] = useState("all");
  const [studentFilter, setStudentFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const items = data.parentFeedback.filter(
    (item) =>
      (classFilter === "all" || item.className === classFilter) &&
      (studentFilter === "all" || item.studentId === studentFilter) &&
      (!dateFilter || item.createdAt.slice(0, 10) === dateFilter),
  );
  const current = average(items.map((x) => x.average));
  const previous =
    items.length > 1 ? average(items.slice(1).map((x) => x.average)) : null;
  const trend = previous === null ? 0 : current - previous;
  return (
    <div className="command-page">
      <PageHead title="الوالدان" />
      <div className="admin-local-tools">
        <select
          aria-label="القسم"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
        >
          <option value="all">كل الأقسام</option>
          {[
            ...new Set(
              data.parentFeedback.map((item) => item.className).filter(Boolean),
            ),
          ].map((name) => (
            <option key={name} value={name!}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="الطالب"
          value={studentFilter}
          onChange={(e) => setStudentFilter(e.target.value)}
        >
          <option value="all">كل الطلاب</option>
          {[
            ...new Map(
              data.parentFeedback.map((item) => [
                item.studentId,
                item.studentName,
              ]),
            ).entries(),
          ].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <input
          aria-label="التاريخ"
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
        />
      </div>
      <section className="parent-score">
        <span>المعدل العام</span>
        <strong>{current.toFixed(1)} / 10</strong>
        {trend > 0.0001 ? (
          <ArrowUp className="up" />
        ) : trend < -0.0001 ? (
          <ArrowDown className="down" />
        ) : null}
      </section>
      {items.length ? (
        <div className="admin-feedback-table">
          <div className="feedback-head">
            <span>التاريخ</span>
            <span>الطالب</span>
            <span>القسم</span>
            <span>التنظيم</span>
            <span>التربية</span>
            <span>التعليم</span>
            <span>المنصة</span>
            <span>الأوقات</span>
            <span>المعدل</span>
          </div>
          {items.map((item) => (
            <details key={item.id}>
              <summary>
                <time>{formatDate(item.createdAt)}</time>
                <strong>{item.studentName}</strong>
                <span>{item.className ?? "—"}</span>
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i}>{item.scores[i] ?? "—"}</span>
                ))}
                <b>{item.average.toFixed(1)}</b>
              </summary>
              {item.comment ? <p>{item.comment}</p> : <p>لا توجد ملاحظة.</p>}
            </details>
          ))}
        </div>
      ) : (
        <EmptyState
          title="لا توجد استبيانات"
          description="ستظهر الإجابات المرسلة هنا دون حذف التاريخ السابق."
        />
      )}
    </div>
  );
}

export function AdminFinanceWorkspace({ data }: { data: AdminCommandData }) {
  const [directionFilter, setDirectionFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("");
  const scopedFinance = data.finance.filter(
    (row) => !monthFilter || row.occurredOn.startsWith(monthFilter),
  );
  const rows = scopedFinance.filter(
    (row) => directionFilter === "all" || row.direction === directionFilter,
  );
  const income = scopedFinance
    .filter((x) => x.direction === "income")
    .reduce((s, x) => s + x.amount, 0);
  const expense = scopedFinance
    .filter((x) => x.direction === "expense")
    .reduce((s, x) => s + x.amount, 0);
  const balance = income - expense;
  const monthly = groupFinance(data.finance);
  return (
    <div className="command-page">
      <PageHead title="Comptabilité" action={<ManualFinance data={data} />} />
      <div className="finance-export-actions" aria-label="Exports comptables">
        <Button variant="secondary" onClick={() => downloadFinanceSpreadsheet(rows, monthFilter)}>
          <Download size={17} /> Export Excel
        </Button>
        <Button variant="secondary" onClick={() => downloadFinancePdf(rows, monthFilter)}>
          <FileText size={17} /> Export PDF
        </Button>
      </div>
      <div className="admin-local-tools">
        <select
          aria-label="Type d’opération"
          value={directionFilter}
          onChange={(e) => setDirectionFilter(e.target.value)}
        >
          <option value="all">Toutes les opérations</option>
          <option value="income">Recettes</option>
          <option value="expense">Dépenses</option>
        </select>
        <input
          aria-label="Mois"
          type="month"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
        />
      </div>
      <section className="finance-kpis">
        <article>
          <span>Recettes</span>
          <strong>{money(income)}</strong>
        </article>
        <article>
          <span>Dépenses</span>
          <strong>{money(expense)}</strong>
        </article>
        <article
          className={balance < data.financeThreshold ? "is-warning" : ""}
        >
          <span>Solde</span>
          <strong>{money(balance)}</strong>
        </article>
      </section>
      {balance < data.financeThreshold ? (
        <p className="finance-alert">Le solde est inférieur au seuil d’alerte défini.</p>
      ) : null}
      <section className="finance-chart" aria-label="Évolution financière mensuelle">
        {monthly.map((row) => {
          const max = Math.max(
            1,
            ...monthly.flatMap((x) => [x.income, x.expense]),
          );
          return (
            <article key={row.month}>
              <div>
                <i
                  style={{
                    height: `${Math.max(4, (row.income / max) * 100)}%`,
                  }}
                />
                <i
                  style={{
                    height: `${Math.max(4, (row.expense / max) * 100)}%`,
                  }}
                />
              </div>
              <span>{row.month.slice(5)}</span>
            </article>
          );
        })}
      </section>
      <section className="command-panel">
        <div className="command-heading">
          <h2>Résultat analytique par classe</h2>
        </div>
        <div className="class-finance-grid">
          {data.classFinance.map((row) => (
            <article
              key={row.classId}
              className={
                row.result > 0
                  ? "is-positive"
                  : row.result < 0
                    ? "is-negative"
                    : "is-balanced"
              }
            >
              <div>
                <strong>{row.className}</strong>
                <small>
                  {row.teacherName ?? "Professeur non attribué"} · {row.students} élève{row.students > 1 ? "s" : ""}
                </small>
              </div>
              <b>{money(row.result)}</b>
              <small>
                Recettes {money(row.income)} · dépenses directes {money(row.directExpense)}
              </small>
            </article>
          ))}
        </div>
      </section>
      <RecurringCharges data={data} />
      <div className="finance-ledger">
        {rows.map((row) => (
          <article key={row.id}>
            <span className={row.direction}>
              {row.direction === "income" ? "+" : "−"}
            </span>
            <div>
              <strong>{category(row.category)}</strong>
              <small>
                {row.occurredOn} · {source(row.sourceType)}
                {row.classId
                  ? ` · ${data.classes.find((item) => item.id === row.classId)?.name ?? "Classe"}`
                  : ""}
              </small>
            </div>
            <b>{money(row.amount)}</b>
            {row.sourceType === "manual" &&
            row.transactionStatus === "posted" ? (
              <ReverseFinance transactionId={row.id} />
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}

function ManualFinance({ data }: { data: AdminCommandData }) {
  const [direction, setDirection] = useState("income");
  const [amount, setAmount] = useState("");
  const [categoryValue, setCategory] = useState("donation");
  const [description, setDescription] = useState("");
  const [occurredOn, setOccurredOn] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [allocationKind, setAllocationKind] = useState("unassigned");
  const [classId, setClassId] = useState("");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  async function save() {
    if (!data.school || (allocationKind === "direct" && !classId)) return;
    setBusy(true);
    const response = await fetch("/api/admin/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "manual",
        schoolId: data.school.id,
        direction,
        amount: Number(amount),
        category: categoryValue,
        description,
        occurredOn,
        paymentMethod,
        allocationKind,
        classId: classId || null,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    setBusy(false);
    if (!response.ok)
      return showToast({ title: "Impossible d’enregistrer l’opération", tone: "info" });
    showToast({ title: "Opération enregistrée", tone: "success" });
    router.refresh();
  }
  return (
    <Dialog
      trigger={
        <Button>
          <WalletCards size={18} />
          Nouvelle opération
        </Button>
      }
      title={direction === "income" ? "Nouvelle recette" : "Nouvelle dépense"}
    >
      <div className="command-form">
        <label>
          Type
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
          >
            <option value="income">Recette</option>
            <option value="expense">Dépense</option>
          </select>
        </label>
        <label>
          Catégorie
          <select
            value={categoryValue}
            onChange={(e) => setCategory(e.target.value)}
          >
            {direction === "income" ? (
              <>
                <option value="donation">Don</option>
                <option value="other_income">Autre recette</option>
              </>
            ) : (
              <>
                <option value="bill">Facture</option>
                <option value="purchase">Achat</option>
                <option value="maintenance">Maintenance</option>
                <option value="other_expense">Autre dépense</option>
              </>
            )}
          </select>
        </label>
        <label>
          Montant
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          Date
          <input
            type="date"
            value={occurredOn}
            onChange={(event) => setOccurredOn(event.target.value)}
          />
        </label>
        <label>
          Moyen de paiement
          <select
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value)}
          >
            <option value="cash">Espèces</option>
            <option value="bank">Virement bancaire</option>
            <option value="card">Carte</option>
            <option value="other">Autre</option>
          </select>
        </label>
        <label>
          Affectation analytique
          <select
            value={allocationKind}
            onChange={(event) => {
              setAllocationKind(event.target.value);
              if (event.target.value !== "direct") setClassId("");
            }}
          >
            <option value="unassigned">Non affectée</option>
            <option value="common">Charge commune</option>
            <option value="direct">Classe précise</option>
          </select>
        </label>
        {allocationKind === "direct" ? (
          <label>
            Classe
            <select
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
            >
              <option value="">Choisir une classe</option>
              {data.classes.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Libellé
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <Button
          loading={busy}
          disabled={
            Number(amount) <= 0 ||
            !occurredOn ||
            !data.school ||
            (allocationKind === "direct" && !classId)
          }
          onClick={() => void save()}
        >
          Enregistrer
        </Button>
      </div>
    </Dialog>
  );
}

function ReverseFinance({ transactionId }: { transactionId: string }) {
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  async function reverse() {
    const reason = window.prompt("Motif de l’annulation");
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    const response = await fetch("/api/admin/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "reverse",
        transactionId,
        reason,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    setBusy(false);
    if (!response.ok)
      return showToast({ title: "Impossible d’annuler l’opération", tone: "info" });
    showToast({ title: "Opération annulée avec une trace comptable", tone: "success" });
    router.refresh();
  }
  return (
    <Button variant="quiet" loading={busy} onClick={() => void reverse()}>
      Annuler
    </Button>
  );
}

function RecurringCharges({ data }: { data: AdminCommandData }) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDay, setDueDay] = useState("1");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  async function request(payload: object) {
    setBusy(true);
    const response = await fetch("/api/admin/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!response.ok) {
      showToast({ title: "Impossible d’enregistrer l’opération", tone: "info" });
      return false;
    }
    showToast({ title: "Charges récurrentes mises à jour", tone: "success" });
    router.refresh();
    return true;
  }
  async function save() {
    if (!data.school) return;
    const ok = await request({
      kind: "recurring_save",
      schoolId: data.school.id,
      id: null,
      title,
      category: "recurring_expense",
      amount: Number(amount),
      dueDay: Number(dueDay),
      classId: null,
      allocationKind: "common",
      startsOn: new Date().toISOString().slice(0, 10),
      endsOn: null,
      active: true,
    });
    if (ok) {
      setTitle("");
      setAmount("");
    }
  }
  async function pay(chargeId: string) {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    await request({
      kind: "recurring_pay",
      chargeId,
      month,
      paidOn: now.toISOString().slice(0, 10),
      idempotencyKey: crypto.randomUUID(),
    });
  }
  return (
    <section className="command-panel">
      <div className="command-heading">
        <h2>Charges récurrentes</h2>
      </div>
      <div className="recurring-charge-form">
        <input
          aria-label="Nom de la charge"
          placeholder="Ex. : loyer"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <input
          aria-label="Montant"
          type="number"
          min="0.01"
          placeholder="Montant"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <input
          aria-label="Jour d’échéance"
          type="number"
          min="1"
          max="28"
          value={dueDay}
          onChange={(event) => setDueDay(event.target.value)}
        />
        <Button
          loading={busy}
          disabled={title.trim().length < 2 || Number(amount) <= 0}
          onClick={() => void save()}
        >
          Ajouter
        </Button>
      </div>
      <div className="recurring-charge-list">
        {data.recurringCharges.map((charge) => (
          <article key={charge.id}>
            <div>
              <strong>{charge.title}</strong>
              <small>
                Le {charge.dueDay} de chaque mois · {money(charge.amount)}
              </small>
            </div>
            <Button
              variant="secondary"
              loading={busy}
              onClick={() => void pay(charge.id)}
            >
              Enregistrer le paiement du mois
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}

export function AdminMonitoringWorkspace({ data }: { data: AdminCommandData }) {
  const [kindFilter, setKindFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const all = [
    ...data.timeline,
    ...data.audit.map((x) => ({
      id: `a-${x.id}`,
      kind: x.entityType,
      title: action(x.action),
      detail: x.entityType,
      occurredAt: x.occurredAt,
    })),
  ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const visible = all.filter(
    (row) =>
      (kindFilter === "all" || row.kind === kindFilter) &&
      (!dateFilter || row.occurredAt.startsWith(dateFilter)),
  );
  useAdminRealtimeRefresh();
  return (
    <div className="command-page">
      <PageHead title="المتابعة" />
      <div className="admin-local-tools">
        <select
          aria-label="نوع النشاط"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
        >
          <option value="all">كل الأنشطة</option>
          {[...new Set(all.map((row) => row.kind))].map((kind) => (
            <option key={kind} value={kind}>
              {action(kind)}
            </option>
          ))}
        </select>
        <input
          aria-label="التاريخ"
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
        />
      </div>
      <div className="monitoring-list">
        {visible.length ? (
          visible.slice(0, 100).map((row) => (
            <article key={`${row.kind}-${row.id}`}>
              <CalendarClock size={18} />
              <div>
                <strong>{row.title}</strong>
                <small>{row.detail}</small>
              </div>
              <time>{formatDate(row.occurredAt)}</time>
            </article>
          ))
        ) : (
          <EmptyState
            title="لا توجد أنشطة"
            description="سيظهر سجل العمل الحقيقي هنا."
          />
        )}
      </div>
    </div>
  );
}

function useAdminRealtimeRefresh() {
  const router = useRouter();
  useEffect(() => {
    const client = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 500);
    };
    const channel = client
      .channel("admin-live-activity")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "audit_logs" },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "learning_events" },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_recitations" },
        refresh,
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [router]);
}

function PageHead({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="admin-page-head">
      <h1>{title}</h1>
      {action}
    </header>
  );
}
function accountStatusLabelFr(value: string) {
  return (
    (
      {
        pending: "En attente",
        suspended: "Suspendu",
        archived: "Archivé",
      } as Record<string, string>
    )[value] ?? value
  );
}
function average(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}
function money(value: number) {
  return `${value.toLocaleString("fr-MA", { maximumFractionDigits: 2 })} DH`;
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat("fr-MA", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}
function groupFinance(rows: AdminCommandData["finance"]) {
  const map = new Map<
    string,
    { month: string; income: number; expense: number }
  >();
  for (const row of rows) {
    const key = row.occurredOn.slice(0, 7);
    const item = map.get(key) ?? { month: key, income: 0, expense: 0 };
    item[row.direction === "income" ? "income" : "expense"] += row.amount;
    map.set(key, item);
  }
  return [...map.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-12);
}
function category(value: string) {
  return (
    (
      {
        student_payment: "Cotisation élève",
        teacher_salary: "Salaire professeur",
        donation: "Don",
        bill: "Facture",
        purchase: "Achat",
        maintenance: "Maintenance",
      } as Record<string, string>
    )[value] ?? value
  );
}

function downloadFinanceSpreadsheet(rows: AdminCommandData["finance"], month: string) {
  const totals = financeTotals(rows);
  const period = month || "Toutes les périodes";
  const cells = [
    ["Dar Al Quran wal Hadith", "Comptabilité"],
    ["Période", period],
    ["Recettes", totals.income.toFixed(2)],
    ["Dépenses", totals.expense.toFixed(2)],
    ["Solde", (totals.income - totals.expense).toFixed(2)],
    [],
    ["Date", "Type", "Catégorie", "Montant (DH)", "Source"],
    ...rows.map((row) => [
      row.occurredOn,
      row.direction === "income" ? "Recette" : "Dépense",
      category(row.category),
      row.amount.toFixed(2),
      source(row.sourceType),
    ]),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Comptabilité"><Table>${cells.map((row) => `<Row>${row.map((cell) => `<Cell><Data ss:Type="String">${escapeXml(String(cell ?? ""))}</Data></Cell>`).join("")}</Row>`).join("")}</Table></Worksheet></Workbook>`;
  downloadBlob(new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" }), `comptabilite-${month || "complete"}.xls`);
}

function downloadFinancePdf(rows: AdminCommandData["finance"], month: string) {
  const totals = financeTotals(rows);
  const lines = [
    "DAR AL QURAN WAL HADITH",
    "Rapport comptable",
    `Periode : ${month || "Toutes les periodes"}`,
    `Recettes : ${totals.income.toFixed(2)} DH`,
    `Depenses : ${totals.expense.toFixed(2)} DH`,
    `Solde : ${(totals.income - totals.expense).toFixed(2)} DH`,
    "",
    ...rows.slice(0, 34).map((row) => `${row.occurredOn} | ${row.direction === "income" ? "Recette" : "Depense"} | ${row.amount.toFixed(2)} DH`),
  ];
  const stream = ["BT", "/F1 10 Tf", "50 790 Td", ...lines.flatMap((line, index) => [index ? "0 -17 Td" : "", `(${escapePdf(line)}) Tj`]).filter(Boolean), "ET"].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const startXref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF`;
  downloadBlob(new Blob([pdf], { type: "application/pdf" }), `comptabilite-${month || "complete"}.pdf`);
}

function financeTotals(rows: AdminCommandData["finance"]) {
  return rows.reduce((totals, row) => ({
    income: totals.income + (row.direction === "income" ? row.amount : 0),
    expense: totals.expense + (row.direction === "expense" ? row.amount : 0),
  }), { income: 0, expense: 0 });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function escapeXml(value: string) {
  return value.replace(/[<>&'\"]/g, (character) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", "\"": "&quot;" })[character] ?? character);
}

function escapePdf(value: string) {
  return value.replace(/[\\()]/g, "\\$&").replace(/[^\x20-\x7E]/g, "?");
}

function source(value: string) {
  return (
    (
      {
        student_payment: "Dossier élève",
        teacher_salary: "Dossier professeur",
        manual: "Saisie manuelle",
      } as Record<string, string>
    )[value] ?? value
  );
}
function action(value: string) {
  return (
    (
      {
        "finance.student_payment_recorded": "تم تسجيل أداء طالب",
        "finance.teacher_salary_recorded": "تم تسجيل أجر أستاذ",
        "admin.person_updated": "تم تحديث ملف",
        "account.provisioned": "تم إنشاء حساب",
      } as Record<string, string>
    )[value] ?? value
  );
}
