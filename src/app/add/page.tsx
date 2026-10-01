"use client";

import { NoteForm } from "@/components/NoteForm";

export default function AddCard() {
  return (
    <div className="space-y-4">
      <h1 className="pt-2 text-2xl font-bold">Nouvelle carte</h1>
      <NoteForm />
    </div>
  );
}
