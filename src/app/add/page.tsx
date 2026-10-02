"use client";

import Link from "next/link";
import { NoteForm } from "@/components/NoteForm";

export default function AddCard() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Nouvelle carte</h1>
        <span className="flex gap-4 text-sm text-sky-600">
          <Link href="/import">Excel</Link>
          <Link href="/bulk">En masse</Link>
        </span>
      </div>
      <NoteForm />
    </div>
  );
}
