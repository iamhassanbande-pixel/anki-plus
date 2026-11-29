"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db";
import { NoteForm } from "@/components/NoteForm";

function AddInner() {
  // ?from=<id> : formulaire pré-rempli avec une carte existante, pour la couper en deux cartes plus simples.
  const from = useSearchParams().get("from");
  const source = useLiveQuery(async () => ({ note: from ? await db.notes.get(from) : undefined }), [from]);
  if (!source) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Nouvelle carte</h1>
        <span className="flex gap-4 text-sm text-sky-600">
          <Link href="/import">Excel</Link>
          <Link href="/bulk">En masse</Link>
        </span>
      </div>
      {source.note && (
        <p className="rounded-xl border border-orange-500/60 bg-orange-500/10 px-3 py-2 text-sm text-orange-700 dark:text-orange-300">
          Copie de la carte à couper en deux : garde ici une seule idée, puis simplifie aussi la carte d’origine (✎ pendant la révision, ou dans « Cartes »).
        </p>
      )}
      <NoteForm key={from ?? "new"} initial={source.note} />
    </div>
  );
}

export default function AddCard() {
  return (
    <Suspense>
      <AddInner />
    </Suspense>
  );
}
