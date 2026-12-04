"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { NoteForm } from "@/components/NoteForm";

function EditInner() {
  const router = useRouter();
  const id = useSearchParams().get("id") ?? "";
  const note = useLiveQuery(async () => ({ note: await db.notes.get(id) }), [id]);

  if (!note) return null;
  if (!note.note) return <p className="pt-10 text-center text-muted">Carte introuvable.</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-title font-bold">Modifier</h1>
        <button onClick={() => router.back()} className="text-muted">Annuler</button>
      </div>
      <NoteForm key={note.note.id} note={note.note} onSaved={() => router.back()} />
    </div>
  );
}

export default function Edit() {
  return (
    <Suspense>
      <EditInner />
    </Suspense>
  );
}
