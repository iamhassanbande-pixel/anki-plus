"use client";

import Link from "next/link";
import { NoteForm } from "@/components/NoteForm";

export default function AddCard() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">Nouvelle carte</h1>
        <Link href="/bulk" className="text-sm text-sky-600">Saisie en masse →</Link>
      </div>
      <NoteForm />
    </div>
  );
}
