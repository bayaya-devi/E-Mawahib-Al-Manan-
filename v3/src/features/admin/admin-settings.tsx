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
  canManageModules,
  initialModules,
}: {
  schoolId: string | null;
  initialThreshold: number;
  initialClassRankingNamesVisible: boolean;
  canManageModules: boolean;
  initialModules: Array<{ key: string; enabled: boolean; description: string }>;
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
        <Link href="/admin/settings/archives"><ArchiveRestore aria-hidden="true" /><span><strong>Archives</strong><small>Restaurer les élèves, professeurs et classes archivés.</small></span><ChevronRight aria-hidden="true" /></Link>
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
      <AdminModuleControls initialModules={initialModules} canManageModules={canManageModules} />
    </div>
  );
}

const moduleLabels: Record<string, string> = {
  admin_communications: "Communication",
  admin_parent_feedback: "Retours des familles",
  admin_monitoring: "Suivi administratif",
  admin_public_site: "Site public",
  admin_governance: "Gouvernance",
  admin_operations: "Opérations",
  admin_resources: "Ressources",
  admin_workforce: "Équipe",
};

function AdminModuleControls({ initialModules, canManageModules }: { initialModules: Array<{ key: string; enabled: boolean; description: string }>; canManageModules: boolean }) {
  const [modules, setModules] = useState(initialModules);
  const [busy, setBusy] = useState<string | null>(null);
  const { showToast } = useToast();
  async function updateModule(key: string, enabled: boolean) {
    if (!canManageModules || busy) return;
    setBusy(key);
    const response = await fetch("/api/admin/modules", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, enabled }) });
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    setBusy(null);
    if (!response.ok) return showToast({ title: result?.message ?? "Impossible d’enregistrer le module", tone: "info" });
    setModules((current) => current.map((item) => item.key === key ? { ...item, enabled } : item));
    showToast({ title: "Module mis à jour", tone: "success" });
  }
  return <section className="settings-compact"><h2>Modules complémentaires</h2><p>Ces réglages sont réservés à la direction et n’affectent pas les données existantes.</p><div className="admin-module-list">{modules.map((module) => <label key={module.key}><span><strong>{moduleLabels[module.key] ?? module.key}</strong><small>{module.description}</small></span><input type="checkbox" checked={module.enabled} disabled={!canManageModules || busy === module.key} onChange={(event) => void updateModule(module.key, event.target.checked)} /></label>)}</div>{!canManageModules ? <small>Seule la direction peut modifier ces modules.</small> : null}</section>;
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
