"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { Button, Dialog, useToast } from "@/components/ui";
import { buildCanonicalLoginAlias } from "@/features/identity/domain/legacy-login";
import { ACCOUNT_PASSWORD_MIN_LENGTH } from "@/features/identity/domain/password-policy";
import type { DatabaseAppRole } from "@/types/database";
import type { AdminCommandData } from "./models";

export function AccountDialog({
  schoolId,
  defaultRole,
  data,
}: {
  schoolId: string | null;
  defaultRole?: "student" | "teacher";
  data?: AdminCommandData;
}) {
  type AccountForm = {
    firstName: string;
    lastName: string;
    login: string;
    temporaryPassword: string;
    gender: string;
    monthlyAmount: string;
    classIds: string;
    classId: string;
    teacherId: string;
    ageCategory: string;
    financialSiblingRank: string;
  } & Record<string, string>;
  const [role, setRole] = useState<DatabaseAppRole>(defaultRole ?? "student");
  const [form, setForm] = useState<AccountForm>({
    firstName: "",
    lastName: "",
    login: "",
    temporaryPassword: "",
    gender: "unspecified",
    monthlyAmount: "0",
    classIds: "",
    classId: "",
    teacherId: "",
    ageCategory: "",
    financialSiblingRank: "",
  });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  const set = (key: string, value: string) =>
    setForm((row) => ({ ...row, [key]: value }));
  const availableClasses = data?.classes.filter((item) => item.status === "active") ?? [];
  const availableTeachers = data?.people.filter(
    (item) => item.role === "teacher" && item.status === "active",
  ) ?? [];
  const setName = (key: "firstName" | "lastName", value: string) => {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (role === "student" && next.firstName.trim() && next.lastName.trim()) {
        next.login = buildCanonicalLoginAlias("student", next.firstName, next.lastName);
      }
      return next;
    });
  };
  const missing = accountMissingFields({ role, schoolId, form });
  async function submit() {
    if (!schoolId) return;
    setBusy(true);
    const prefix = role === "parent"
          ? "f"
          : role === "teacher"
            ? "t"
            : "a";
    const login = role === "student"
      ? buildCanonicalLoginAlias("student", form.firstName, form.lastName)
      : form.login.startsWith(`${prefix}_`)
      ? form.login
      : `${prefix}_${form.login}`;
    try {
      const response = await fetch("/api/admin/accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
        login,
        temporaryPassword: form.temporaryPassword,
        firstName: form.firstName,
        lastName: form.lastName,
        roles: [role],
        schoolId,
        locale: "ar",
        dossier: {
          firstName: form.firstName,
          lastName: form.lastName,
          gender: form.gender,
          phone: form.phone ?? "",
          email: form.email ?? "",
          monthlyAmount: form.monthlyAmount || "0",
          guardianName: form.guardianName ?? "",
          guardianFirstName: form.guardianFirstName ?? "",
          guardianLastName: form.guardianLastName ?? "",
          guardianPhone: form.guardianPhone ?? "",
          guardianSecondaryPhone: form.guardianSecondaryPhone ?? "",
          canLeaveAlone: form.canLeaveAlone === "true",
          dateOfBirth: form.dateOfBirth ?? "",
          ageCategory: form.ageCategory || null,
          financialSiblingRank: form.financialSiblingRank ? Number(form.financialSiblingRank) as 1 | 2 | 3 | 4 : null,
          identityDocumentReceived: form.identity === "true",
          birthCertificateReceived: form.birth === "true",
          guardianIdentityReceived: form.guardianIdentity === "true",
          accessibilityNotes: form.notes ?? "",
          classId: form.classId || undefined,
          classIds: form.classIds ? form.classIds.split(",") : [],
          teacherIds: form.teacherId ? [form.teacherId] : [],
        },
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        userId?: string;
        message?: string;
      } | null;
      if (!response.ok || !result?.userId) {
        showToast({ title: result?.message ?? "Impossible de créer le compte", tone: "info" });
        return;
      }
      showToast({ title: "Compte et dossier créés", tone: "success" });
      setOpen(false);
      setForm({ firstName: "", lastName: "", login: "", temporaryPassword: "", gender: "unspecified", monthlyAmount: "0", classIds: "", classId: "", teacherId: "", ageCategory: "", financialSiblingRank: "" });
      router.refresh();
    } catch {
      showToast({ title: "Connexion au service impossible. Réessayez.", tone: "info" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      trigger={
        <button type="button" className="ui-button ui-button--primary ui-button--md">
          <UserPlus size={18} />
          {role === "teacher" ? "Ajouter un professeur" : "Ajouter un élève"}
        </button>
      }
      title={role === "teacher" ? "Ajouter un professeur" : "Ajouter un élève"}
      description="Identité, dossier et compte de connexion dans un même parcours."
      open={open}
      onOpenChange={setOpen}
    >
      <div className="command-form">
        {!defaultRole ? (
          <label>
            Type de compte
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as DatabaseAppRole)}
            >
              <option value="student">Élève</option>
              <option value="parent">Responsable légal</option>
              <option value="teacher">Professeur</option>
              <option value="admin">Personnel administratif</option>
            </select>
          </label>
        ) : null}
        <div className="form-pair">
          <label>
            Prénom
            <input
              value={form.firstName}
              onChange={(e) => setName("firstName", e.target.value)}
            />
          </label>
          <label>
            Nom
            <input
              value={form.lastName}
              onChange={(e) => setName("lastName", e.target.value)}
            />
          </label>
        </div>
        {role === "student" || role === "teacher" ? (
          <>
            <label>
              Genre
              <select
                value={form.gender}
                onChange={(e) => set("gender", e.target.value)}
              >
                <option value="unspecified">Non renseigné</option>
                <option value="male">Garçon</option>
                <option value="female">Fille</option>
              </select>
            </label>
            {role === "student" ? (
              <label>
                Rang financier de fratrie
                <select
                  value={form.financialSiblingRank}
                  onChange={(e) => {
                    const rank = e.target.value;
                    setForm((current) => ({
                      ...current,
                      financialSiblingRank: rank,
                      monthlyAmount: rank === "1" || rank === "2" ? "100" : rank === "3" || rank === "4" ? "50" : current.monthlyAmount,
                    }));
                  }}
                >
                  <option value="">Décision manuelle / hors règle</option>
                  <option value="1">1er enfant — 100 DH</option>
                  <option value="2">2e enfant — 100 DH</option>
                  <option value="3">3e enfant — 50 DH</option>
                  <option value="4">4e enfant — 50 DH</option>
                </select>
              </label>
            ) : null}
            <label>
              {role === "teacher"
                ? "Rémunération mensuelle convenue"
                : "Cotisation mensuelle convenue"}
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.monthlyAmount}
                onChange={(e) => set("monthlyAmount", e.target.value)}
              />
            </label>
          </>
        ) : null}
        {role === "teacher" ? (
          <>
            <div className="form-pair">
              <label>
                Téléphone
                <input
                  dir="ltr"
                  value={form.phone ?? ""}
                  onChange={(e) => set("phone", e.target.value)}
                />
              </label>
              <label>
                E-mail
                <input
                  dir="ltr"
                  type="email"
                  value={form.email ?? ""}
                  onChange={(e) => set("email", e.target.value)}
                />
              </label>
            </div>
            <fieldset className="admin-checks">
              <legend>Classes attribuées</legend>
              {data?.classes.map((classRow) => {
                const ids = form.classIds.split(",").filter(Boolean);
                return (
                  <label key={classRow.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(classRow.id)}
                      onChange={(e) =>
                        set(
                          "classIds",
                          (e.target.checked
                            ? [...ids, classRow.id]
                            : ids.filter((id) => id !== classRow.id)
                          ).join(","),
                        )
                      }
                    />
                    {classRow.name}
                  </label>
                );
              })}
            </fieldset>
          </>
        ) : null}
        {role === "student" ? (
          <>
            <div className="form-pair">
              <label>
                Date de naissance
                <input
                  type="date"
                  value={form.dateOfBirth ?? ""}
                  onChange={(e) => set("dateOfBirth", e.target.value)}
                />
              </label>
              <label>
                Classe
                <select
                  value={form.classId ?? ""}
                  onChange={(e) => {
                    const classId = e.target.value;
                    const selectedClass = availableClasses.find((item) => item.id === classId);
                    setForm((current) => ({
                      ...current,
                      classId,
                      teacherId: selectedClass?.teacherId ?? "",
                    }));
                  }}
                >
                  <option value="">Choisir une classe</option>
                  {availableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Catégorie visuelle
              <select value={form.ageCategory} onChange={(e) => set("ageCategory", e.target.value)}>
                <option value="">Interface neutre</option>
                <option value="CHILD_5_8">5 à 8 ans</option>
                <option value="TEEN_9_18">9 à 18 ans</option>
                <option value="ADULT_19_PLUS">19 ans et plus</option>
              </select>
            </label>
            <label>
              Professeur référent (facultatif)
              <select
                value={form.teacherId ?? ""}
                onChange={(e) => set("teacherId", e.target.value)}
              >
                <option value="">Choisir un professeur</option>
                {availableTeachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-pair">
              <label>
                Prénom du responsable légal
                <input value={form.guardianFirstName ?? ""} onChange={(e) => set("guardianFirstName", e.target.value)} />
              </label>
              <label>
                Nom du responsable légal
                <input value={form.guardianLastName ?? ""} onChange={(e) => set("guardianLastName", e.target.value)} />
              </label>
            </div>
            <div className="form-pair">
              <label>
                Téléphone du responsable légal
                <input dir="ltr" value={form.guardianPhone ?? ""} onChange={(e) => set("guardianPhone", e.target.value)} />
              </label>
              <label>
                Deuxième téléphone
                <input dir="ltr" value={form.guardianSecondaryPhone ?? ""} onChange={(e) => set("guardianSecondaryPhone", e.target.value)} />
              </label>
            </div>
            <label className="toggle-line">
              <input type="checkbox" checked={form.canLeaveAlone === "true"} onChange={(e) => set("canLeaveAlone", String(e.target.checked))} />
              Autorisé à repartir seul après le cours
            </label>
            <fieldset className="admin-checks">
              <legend>Documents d’inscription</legend>
              {(
                [
                  ["birth", "Acte de naissance"],
                  ["guardianIdentity", "Pièce d’identité du responsable"],
                  ["identity", "Pièce d’identité"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={form[key] === "true"}
                    onChange={(e) => set(key, String(e.target.checked))}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <label>
              Besoin d’accessibilité ou information privée
              <textarea
                value={form.notes ?? ""}
                onChange={(e) => set("notes", e.target.value)}
              />
            </label>
          </>
        ) : null}
        <div className="form-pair">
          <label>
            {role === "student" ? "Identifiant (prénom et nom)" : "Identifiant"}
            <input
              dir="ltr"
              autoCapitalize="none"
              value={form.login}
              readOnly={role === "student"}
              onChange={(e) => set("login", e.target.value)}
            />
          </label>
          <label>
            Mot de passe temporaire
            <input
              dir="ltr"
              type="password"
              minLength={ACCOUNT_PASSWORD_MIN_LENGTH}
              value={form.temporaryPassword}
              onChange={(e) => set("temporaryPassword", e.target.value)}
            />
          </label>
        </div>
        {missing.length ? <p className="command-form__hint" role="status">{missing.join(" · ")}</p> : <p className="command-form__hint">L’élève est relié à sa classe et, si choisi, à son professeur référent.</p>}
        <Button
          loading={busy}
          disabled={busy || missing.length > 0}
          onClick={() => void submit()}
        >
          Créer le compte et le dossier
        </Button>
      </div>
    </Dialog>
  );
}

function accountMissingFields({
  role,
  schoolId,
  form,
}: {
  role: DatabaseAppRole;
  schoolId: string | null;
  form: { firstName: string; lastName: string; login: string; temporaryPassword: string; classId: string; teacherId: string };
}) {
  const missing: string[] = [];
  if (!schoolId) missing.push("Impossible d’identifier l’établissement");
  if (!form.firstName.trim()) missing.push("Saisissez le prénom");
  if (!form.lastName.trim()) missing.push("Saisissez le nom");
  if (role !== "student" && form.login.trim().length < 2) missing.push("Saisissez l’identifiant");
  if (role === "student" && !form.classId) missing.push("Choisissez une classe");
  if (form.temporaryPassword.length < ACCOUNT_PASSWORD_MIN_LENGTH) missing.push(`Le mot de passe doit contenir au moins ${ACCOUNT_PASSWORD_MIN_LENGTH} caractères`);
  return missing;
}
