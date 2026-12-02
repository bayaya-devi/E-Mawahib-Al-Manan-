"use client";

import { useState } from "react";
import { ArchiveRestore, ChevronRight, MessageSquareText, ShieldCheck, SlidersHorizontal } from "lucide-react";
import Link from "next/link";

import { Button, useToast } from "@/components/ui";
import { applyAppearance, readAppearance, saveAppearance } from "@/features/settings/appearance";
import type { AppearanceMode } from "@/features/settings/appearance";
import { createClient } from "@/lib/supabase/client";

export function AdminSettings({
  schoolId,
  initialThreshold,
  initialClassRankingNamesVisible,
}: {
  schoolId: string | null;
  initialThreshold: number;
  initialClassRankingNamesVisible: boolean;
}) {
  const [threshold, setThreshold] = useState(String(initialThreshold));
  const [namesVisible, setNamesVisible] = useState(initialClassRankingNamesVisible);
  const [busy, setBusy] = useState<"finance" | "ranking" | null>(null);
  const { showToast } = useToast();

  async function saveFinanceThreshold() {
    if (!schoolId) return;
    setBusy("finance");
    const result = await createClient().rpc("admin_set_finance_threshold", { target_school_id: schoolId, target_amount: Number(threshold) });
    setBusy(null);
    if (result.error) return showToast({ title: "Impossible d’enregistrer le seuil", tone: "info" });
    showToast({ title: "Seuil d’alerte enregistré", tone: "success" });
  }

  async function saveClassRankingPrivacy() {
    if (!schoolId) return;
    setBusy("ranking");
    const result = await createClient().rpc("admin_set_student_class_ranking_names", { target_school_id: schoolId, target_names_visible: namesVisible });
    setBusy(null);
    if (result.error) return showToast({ title: "Impossible d’enregistrer le classement", tone: "info" });
    showToast({ title: "Réglage de confidentialité enregistré", tone: "success" });
  }

  return (
    <div className="admin-settings">
      <header className="admin-page-head"><div><h1>Paramètres</h1><p>Les outils secondaires et les contrôles sensibles sont regroupés ici.</p></div></header>
      <section className="admin-settings-hub" aria-label="Sections des paramètres">
        <Link href="/admin/students?status=archived"><ArchiveRestore aria-hidden="true" /><span><strong>Archives</strong><small>Restaurer les élèves, professeurs et classes archivés.</small></span><ChevronRight aria-hidden="true" /></Link>
        <Link href="/admin/communications"><MessageSquareText aria-hidden="true" /><span><strong>Communication</strong><small>Annonces, messages et rappels privés.</small></span><ChevronRight aria-hidden="true" /></Link>
        <Link href="/admin/system"><ShieldCheck aria-hidden="true" /><span><strong>Comptes et sécurité</strong><small>Accès, état de la plateforme et procédures d’exploitation.</small></span><ChevronRight aria-hidden="true" /></Link>
        <Link href="/admin/site"><SlidersHorizontal aria-hidden="true" /><span><strong>Modules complémentaires</strong><small>Contenus publics et outils administratifs secondaires.</small></span><ChevronRight aria-hidden="true" /></Link>
      </section>
      <section className="settings-compact">
        <h2>Alerte financière</h2>
        <label>Alerter lorsque le solde passe sous
          <input type="number" min="0" step="0.01" value={threshold} onChange={(event) => setThreshold(event.target.value)} />
        </label>
        <Button loading={busy === "finance"} disabled={Number(threshold) < 0 || busy !== null} onClick={() => void saveFinanceThreshold()}>Enregistrer</Button>
      </section>
      <section className="settings-compact">
        <h2>Confidentialité du classement</h2>
        <label className="toggle-line">
          <input type="checkbox" checked={namesVisible} onChange={(event) => setNamesVisible(event.target.checked)} />
          Afficher les noms des élèves dans le classement d’étoiles
        </label>
        <p>Lorsqu’il est désactivé, le classement affiche seulement les rangs et les étoiles.</p>
        <Button loading={busy === "ranking"} disabled={busy !== null} onClick={() => void saveClassRankingPrivacy()}>Enregistrer la confidentialité</Button>
      </section>
      <AdminAppearanceSettings />
    </div>
  );
}

function AdminAppearanceSettings() {
  const [appearance, setAppearance] = useState<AppearanceMode>(() => readAppearance());

  function updateAppearance(value: AppearanceMode) {
    setAppearance(value);
    saveAppearance(value, "mawahib");
    applyAppearance(value, "mawahib");
  }

  return (
    <section className="settings-compact">
      <h2>Apparence</h2>
      <div className="setting-options" role="group" aria-label="Thème de l’interface">
        {([
          ["light", "Clair"],
          ["dark", "Sombre"],
          ["system", "Selon l’appareil"],
        ] as const).map(([value, label]) => (
          <button
            type="button"
            className={appearance === value ? "is-active" : undefined}
            key={value}
            onClick={() => updateAppearance(value)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
