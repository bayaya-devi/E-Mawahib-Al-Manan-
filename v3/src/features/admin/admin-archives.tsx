"use client";

import { useMemo, useState } from "react";
import { ArchiveRestore, Search } from "lucide-react";
import { useRouter } from "next/navigation";

import { Badge, Button, EmptyState, useToast } from "@/components/ui";
import type { AdminCommandData } from "./models";
import { AccountStatusControls } from "./account-status-controls";

type ArchiveKind = "all" | "student" | "teacher" | "class";

export function AdminArchives({ data }: { data: AdminCommandData }) {
  const [kind, setKind] = useState<ArchiveKind>("all");
  const [query, setQuery] = useState("");
  const archivedPeople = useMemo(() => data.people.filter((person) => (person.deletedAt || person.status === "archived") && (kind === "all" || kind === person.role) && person.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())), [data.people, kind, query]);
  const archivedClasses = useMemo(() => data.classes.filter((item) => item.status === "archived" && (kind === "all" || kind === "class") && item.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())), [data.classes, kind, query]);
  const hasRows = archivedPeople.length + archivedClasses.length > 0;

  return <div className="command-page admin-archives">
    <header className="admin-page-head"><div><h1>Archives</h1><p>Les archives préservent les historiques. Toute suppression définitive anonymise les données personnelles et reste irréversible.</p></div></header>
    <div className="admin-local-tools">
      <label><Search size={18} /><input aria-label="Rechercher dans les archives" placeholder="Rechercher un nom ou une classe" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <select aria-label="Type d’archive" value={kind} onChange={(event) => setKind(event.target.value as ArchiveKind)}><option value="all">Toutes les archives</option><option value="student">Élèves</option><option value="teacher">Professeurs</option><option value="class">Classes</option></select>
    </div>
    {!hasRows ? <EmptyState title="Aucune archive" description="Les comptes et classes archivés apparaîtront ici." /> : null}
    {archivedPeople.length ? <section className="admin-archive-section"><h2>Comptes archivés</h2><div className="admin-people-table" role="list">{archivedPeople.map((person) => <article key={person.id} role="listitem"><span className="admin-person-avatar">{person.name.slice(0, 1)}</span><div><strong>{person.name}</strong><small>{person.role === "teacher" ? "Professeur" : "Élève"}{person.className ? ` · ${person.className}` : ""}</small></div><Badge tone="warning">Archivé</Badge><AccountStatusControls userId={person.id} schoolId={data.school?.id ?? null} status={person.status} deletedAt={person.deletedAt} /></article>)}</div></section> : null}
    {archivedClasses.length ? <section className="admin-archive-section"><h2>Classes archivées</h2><div className="admin-archive-classes">{archivedClasses.map((item) => <ArchivedClass key={item.id} id={item.id} name={item.name} level={item.level} />)}</div></section> : null}
  </div>;
}

function ArchivedClass({ id, name, level }: { id: string; name: string; level: string | null }) {
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const router = useRouter();
  async function restore() {
    if (busy) return;
    setBusy(true);
    const response = await fetch("/api/admin/classes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "restore", classId: id }) });
    const result = (await response.json().catch(() => null)) as { message?: string } | null;
    setBusy(false);
    if (!response.ok) return showToast({ title: result?.message ?? "Impossible de restaurer la classe", tone: "info" });
    showToast({ title: "Classe restaurée", description: "Réattribuez ses élèves et son professeur si nécessaire.", tone: "success" });
    router.refresh();
  }
  return <article><ArchiveRestore aria-hidden="true" /><div><strong>{name}</strong><small>{level || "Niveau non renseigné"}</small></div><Button variant="secondary" loading={busy} onClick={() => void restore()}>Restaurer</Button></article>;
}
