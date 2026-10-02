"use client";

import { useEffect, useState } from "react";
import { setAmbientVolume, startAmbient, stopAmbient } from "@/lib/ambient";

/** Réglage du volume de la pluie, avec un bouton pour l'écouter. */
export function AmbientTest({ volume, onVolume }: { volume: number; onVolume: (v: number) => void }) {
  const [playing, setPlaying] = useState(false);

  // Le son d'essai ne continue jamais hors de cet écran
  useEffect(() => () => stopAmbient(), []);

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
      <button
        onClick={() => {
          if (playing) stopAmbient();
          else startAmbient(volume);
          setPlaying(!playing);
        }}
        className="btn shrink-0 bg-sky-600 px-4 py-2 text-sm"
      >
        {playing ? "⏹ Arrêter" : "▶ Écouter"}
      </button>
      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted">
        Volume
        <input
          type="range"
          min={10}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => {
            const v = Number(e.target.value) / 100;
            onVolume(v);
            setAmbientVolume(v);
          }}
          className="min-w-0 flex-1"
        />
      </label>
    </div>
  );
}
