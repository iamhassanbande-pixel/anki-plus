"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "@/lib/settings";
import { FsrsOptimizer } from "@/components/FsrsOptimizer";
import { AmbientTest } from "@/components/AmbientTest";
import { VersionInfo } from "@/components/VersionInfo";
import { PROBE_MAX } from "@/lib/session";

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 surface p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">{label}</p>
        <div className="flex min-h-11 shrink-0 items-center">{children}</div>
      </div>
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);

  useEffect(() => {
    loadSettings().then(setS);
  }, []);

  if (!s) return null;

  const update = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    setS(next);
    saveSettings(next);
  };
  const num = (v: string, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && v !== "" ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between pt-2">
        <h1 className="text-title font-bold">Réglages</h1>
        <Link href="/" className="-mr-2 inline-flex min-h-11 items-center px-2 text-muted">Fermer</Link>
      </div>

      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Session du jour</h2>
      <Row label="Durée (minutes)" hint="Le chrono ne compte que le temps actif. À la fin, la carte en cours est terminée, jamais coupée.">
        <input type="number" inputMode="numeric" min={1} max={180} value={s.dailyMinutes} onChange={(e) => update({ dailyMinutes: num(e.target.value, 1, 180, DEFAULT_SETTINGS.dailyMinutes) })} className="field w-20 text-center" />
      </Row>
      <Row label="Mini-session (minutes)" hint="Bouton « Juste quelques minutes » de l'accueil, pour les jours sans énergie : 3 minutes comptent pour ta série et pour ton objectif de la semaine.">
        <input type="number" inputMode="numeric" min={1} max={10} value={s.miniMinutes} onChange={(e) => update({ miniMinutes: num(e.target.value, 1, 10, DEFAULT_SETTINGS.miniMinutes) })} className="field w-20 text-center" />
      </Row>
      <Row label="Objectif : jours par semaine" hint="Réviser 5 jours sur 7 vaut presque autant que 7 sur 7. Rater un jour n'efface pas ta semaine.">
        <input type="number" inputMode="numeric" min={1} max={7} value={s.weeklyGoalDays} onChange={(e) => update({ weeklyGoalDays: num(e.target.value, 1, 7, DEFAULT_SETTINGS.weeklyGoalDays) })} className="field w-20 text-center" />
      </Row>
      <Row label="Nouvelles cartes / jour" hint="Réparties entre les matières et introduites au fil de la session. Suspendues automatiquement si tu as trop de retard.">
        <input type="number" inputMode="numeric" min={0} max={200} value={s.newPerDay} onChange={(e) => update({ newPerDay: num(e.target.value, 0, 200, DEFAULT_SETTINGS.newPerDay) })} className="field w-20 text-center" />
      </Row>
      <Row label="Cartes de contrôle / session" hint="Quelques cartes déjà apprises, pas encore dues, tirées au hasard dans la session du jour. Elles mesurent ton oubli réel sans le biais du planning (page Statistiques) : quelques minutes de plus, pour savoir si la méthode marche. 0 : aucune.">
        <input type="number" inputMode="numeric" min={0} max={PROBE_MAX} value={s.probes} onChange={(e) => update({ probes: num(e.target.value, 0, PROBE_MAX, DEFAULT_SETTINGS.probes) })} className="field w-20 text-center" />
      </Row>
      <Row
        label={`Rétention visée : ${Math.round(s.retention * 100)} %`}
        hint="Chance de te souvenir d'une carte le jour où elle revient. Plus haut = plus de révisions ; 90 % est un bon équilibre, 85 % allège nettement la charge, 95 % l'alourdit."
      >
        <input type="range" min={80} max={97} value={Math.round(s.retention * 100)} onChange={(e) => update({ retention: Number(e.target.value) / 100 })} className="h-11 w-32" />
      </Row>

      <Row label="Confiance avant la réponse" hint="Avant de retourner une carte déjà vue, dis « Je sais » ou « Pas sûr ». Les statistiques te montrent ensuite quand tu te surestimes. Une touche de plus par carte (au clavier : 1 = Je sais, 2 = Pas sûr).">
        <input type="checkbox" checked={s.confidence} onChange={(e) => update({ confidence: e.target.checked })} className="size-7" />
      </Row>

      <FsrsOptimizer settings={s} onChange={update} />

      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Révision sur téléphone</h2>
      <Row label="Noter en glissant la carte" hint="← à revoir · → bon · ↑ facile · ↓ difficile, une fois la réponse affichée. Les boutons restent disponibles.">
        <input type="checkbox" checked={s.swipeGrading} onChange={(e) => update({ swipeGrading: e.target.checked })} className="size-7" />
      </Row>
      <Row label="Retour haptique" hint="Légère vibration à chaque étape. Sur iPhone, Safari n'offre pas de vibration aux sites web : une astuce est utilisée (iOS 17.4 ou plus) ; elle peut ne rien faire selon les réglages « Sons et vibrations ».">
        <input type="checkbox" checked={s.haptics} onChange={(e) => update({ haptics: e.target.checked })} className="size-7" />
      </Row>

      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Son de concentration</h2>
      <Row label="Pluie douce pendant la session du jour" hint="Toujours le même son, uniquement pendant tes 20 minutes : ton cerveau finit par l'associer au « mode révision ». Il s'arrête avec le chrono (pause comprise). Sur iPhone, il démarre quand tu touches « Commencer ».">
        <input type="checkbox" checked={s.ambient} onChange={(e) => update({ ambient: e.target.checked })} className="size-7" />
      </Row>
      {s.ambient && <AmbientTest volume={s.ambientVolume} onVolume={(v) => update({ ambientVolume: v })} />}

      <Row label="Carillon de fin de session" hint="Un court carillon (quatre notes) à la fin de la session du jour : le signal « c'est fini, bravo », qui répond à la pluie du début. Même volume que la pluie.">
        <input type="checkbox" checked={s.endSound} onChange={(e) => update({ endSound: e.target.checked })} className="size-7" />
      </Row>

      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Entraînement par dossier</h2>
      <Row label={`Points faibles : ${Math.round(s.focusRatio * 100)} %`} hint="Part des cartes tirées parmi celles que tu maîtrises mal (oubli probable, difficulté, échecs). Le reste vient de tout le dossier.">
        <input type="range" min={50} max={95} step={5} value={Math.round(s.focusRatio * 100)} onChange={(e) => update({ focusRatio: Number(e.target.value) / 100 })} className="h-11 w-32" />
      </Row>
      <Row label="Cartes par série" hint="Un point d'étape te propose de continuer ou d'arrêter après chaque série.">
        <input type="number" inputMode="numeric" min={5} max={200} value={s.focusBatch} onChange={(e) => update({ focusBatch: num(e.target.value, 5, 200, DEFAULT_SETTINGS.focusBatch) })} className="field w-20 text-center" />
      </Row>
      <Row label="Compter dans le planning" hint="Si activé, tes réponses en entraînement ajustent les prochaines dates de révision (recommandé : un échec compte vraiment).">
        <input type="checkbox" checked={s.focusUpdatesSchedule} onChange={(e) => update({ focusUpdatesSchedule: e.target.checked })} className="size-7" />
      </Row>

      <h2 className="pt-2 text-sm font-semibold uppercase tracking-wide text-muted">Version de l&apos;app</h2>
      <VersionInfo />
    </div>
  );
}
