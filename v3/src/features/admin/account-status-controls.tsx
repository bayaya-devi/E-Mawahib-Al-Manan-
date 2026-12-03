"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import { Button, Dialog, useToast } from "@/components/ui";
import type { DatabaseAccountStatus } from "@/types/database";

export function AccountStatusControls({
  userId,
  schoolId,
  status,
  deletedAt = null,
}: {
  userId: string;
  schoolId: string | null;
  status: DatabaseAccountStatus;
  deletedAt?: string | null;
}) {
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();

  async function change(target: DatabaseAccountStatus): Promise<void> {
    if (!schoolId || busy) return;
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/admin/accounts/${userId}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          status: target,
          suspensionReason: target === "suspended" ? reason : null,
          schoolId,
        }),
      });
    } catch {
      setBusy(false);
      return showToast({
        title: "Connexion au service impossible. Réessayez.",
        tone: "info",
      });
    }
    setBusy(false);
    if (!response.ok)
      return showToast({ title: "Impossible de mettre à jour le compte", tone: "info" });
    showToast({ title: "État du compte mis à jour", tone: "success" });
    router.refresh();
  }

  async function moveToTrash(): Promise<void> {
    if (busy || confirmation.trim() !== "SUPPRIMER") return;
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/admin/accounts/${userId}`, {
        method: "DELETE",
      });
    } catch {
      setBusy(false);
      return showToast({
        title: "Connexion au service impossible. Réessayez.",
        tone: "info",
      });
    }
    const result = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    setBusy(false);
    if (!response.ok)
      return showToast({
        title: result?.message ?? "Impossible d’archiver le compte",
        tone: "info",
      });
    showToast({
      title: result?.message ?? "Compte déplacé dans les archives",
      tone: "success",
    });
    // Keep the administrator in the current list after a deletion. A detail page
    // has no remaining resource, so it falls back to the neutral people list.
    if (/^\/admin\/people\/[^/]+$/.test(pathname)) {
      router.replace("/admin/people");
      return;
    }
    router.refresh();
  }

  async function restoreFromTrash(): Promise<void> {
    if (busy) return;
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/admin/accounts/${userId}/restore`, {
        method: "POST",
      });
    } catch {
      setBusy(false);
      return showToast({
        title: "Connexion au service impossible. Réessayez.",
        tone: "info",
      });
    }
    const result = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    setBusy(false);
    if (!response.ok)
      return showToast({
        title: result?.message ?? "Impossible de restaurer le compte",
        tone: "info",
      });
    showToast({
      title: result?.message ?? "Compte restauré",
      tone: "success",
    });
    router.refresh();
  }

  async function permanentlyDelete(): Promise<void> {
    if (busy || confirmation.trim() !== "SUPPRIMER DÉFINITIVEMENT") return;
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/admin/accounts/${userId}/purge`, { method: "POST" });
    } catch {
      setBusy(false);
      return showToast({ title: "Connexion au service impossible. Réessayez.", tone: "info" });
    }
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    setBusy(false);
    if (!response.ok) return showToast({ title: result?.message ?? "Suppression définitive impossible", tone: "info" });
    showToast({ title: result?.message ?? "Compte supprimé définitivement", tone: "success" });
    setConfirmation("");
    router.refresh();
  }

  const deletion = (
    <Dialog
      trigger={<Button variant="danger">Archiver le compte</Button>}
      title="Archiver le compte"
      description="La connexion est désactivée, tandis que les historiques pédagogiques et financiers sont conservés."
    >
      <div className="command-form">
        <label>
          Saisissez « SUPPRIMER » pour confirmer
          <input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        <Button
          variant="danger"
          loading={busy}
          disabled={confirmation.trim() !== "SUPPRIMER"}
          onClick={() => void moveToTrash()}
        >
          Archiver le compte
        </Button>
      </div>
    </Dialog>
  );

  if (deletedAt) {
    return (
      <div className="person-status-actions">
        <Button loading={busy} onClick={() => void restoreFromTrash()}>
          Restaurer le compte
        </Button>
        <Dialog
          trigger={<Button variant="danger">Supprimer définitivement</Button>}
          title="Supprimer définitivement"
          description="Action irréversible : l’accès Auth et les données personnelles seront supprimés. Les historiques pédagogiques et comptables resteront anonymisés. Réservée à la direction."
        >
          <div className="command-form">
            <label>
              Saisissez « SUPPRIMER DÉFINITIVEMENT » pour confirmer
              <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
            </label>
            <Button variant="danger" loading={busy} disabled={confirmation.trim() !== "SUPPRIMER DÉFINITIVEMENT"} onClick={() => void permanentlyDelete()}>
              Confirmer la suppression irréversible
            </Button>
          </div>
        </Dialog>
      </div>
    );
  }
  if (status === "suspended" || status === "archived") {
    return (
      <div className="person-status-actions">
        <Button loading={busy} onClick={() => void change("active")}>
          Réactiver le compte
        </Button>
        {deletion}
      </div>
    );
  }
  return (
    <div className="person-status-actions">
      <Dialog
        trigger={<Button variant="danger">Suspendre le compte</Button>}
        title="Suspendre le compte"
        description="L’utilisateur ne pourra plus se connecter avant réactivation."
      >
        <div className="command-form">
          <label>
            Motif de suspension
            <input
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <Button
            variant="danger"
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={() => void change("suspended")}
          >
            Confirmer la suspension
          </Button>
        </div>
      </Dialog>
      {deletion}
      {deletion}
    </div>
  );
}
