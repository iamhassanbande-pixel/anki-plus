"use client";

import { useEffect, useRef, useState } from "react";
import { db } from "@/lib/db";
import {
  buildSequences,
  measurableCount,
  MIN_MEASURABLE_REVIEWS,
  optimizeWeights,
  OptimizationAborted,
  RECOMMENDED_REVIEWS,
  type OptimizeResult,
  type RawReview,
} from "@/lib/fsrs-optimize";
import type { Settings } from "@/lib/settings";

async function loadReviews(): Promise<RawReview[]> {
  const out: RawReview[] = [];
  await db.reviews.each((r) => out.push({ cardId: r.cardId, t: r.reviewedAt.getTime(), rating: r.rating }));
  return out;
}

const fmt = (x: number) => x.toFixed(4);

/** Optimisation des paramètres FSRS sur l'historique de l'utilisateur. */
export function FsrsOptimizer({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const [measurable, setMeasurable] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadReviews().then((rs) => !cancelled && setMeasurable(measurableCount(buildSequences(rs))));
    return () => {
      cancelled = true;
      abort.current?.abort();
    };
  }, []);

  async function run() {
    setError("");
    setResult(null);
    setProgress(0);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const rs = await loadReviews();
      setResult(await optimizeWeights(rs, { signal: controller.signal, onProgress: setProgress, passes: 8 }));
    } catch (e) {
      if (!(e instanceof OptimizationAborted)) setError(e instanceof Error ? e.message : "L'optimisation a échoué.");
    } finally {
      setProgress(null);
      abort.current = null;
    }
  }

  const enough = measurable !== null && measurable >= MIN_MEASURABLE_REVIEWS;
  const gain = result ? (result.before.validation - result.after.validation) / result.before.validation : 0;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">Optimiser la planification (FSRS)</p>
        {settings.fsrsParams && <span className="rounded-full bg-green-600/15 px-2.5 py-0.5 text-sm text-green-700 dark:text-green-400">personnalisée</span>}
      </div>
      <p className="text-sm text-muted">
        FSRS prévoit quand tu vas oublier chaque carte avec 21 paramètres calibrés sur des milliers d’élèves. Avec assez d’historique, ils peuvent être ajustés à <b>ta</b> mémoire, pour des révisions mieux espacées. Le calcul se fait sur cet appareil.
      </p>

      <p className="text-sm">
        Révisions utilisables : <b>{measurable === null ? "…" : measurable}</b>{" "}
        <span className="text-muted">(minimum {MIN_MEASURABLE_REVIEWS}, conseillé {RECOMMENDED_REVIEWS})</span>
      </p>
      {measurable !== null && enough && measurable < RECOMMENDED_REVIEWS && (
        <p className="text-sm text-orange-600">Historique encore court : le résultat sera moins fiable. Il sera revalidé automatiquement, mais mieux vaut attendre {RECOMMENDED_REVIEWS} révisions.</p>
      )}

      {progress === null ? (
        <button onClick={run} disabled={!enough} className="btn w-full bg-sky-600 disabled:opacity-40">
          {enough ? "Lancer l’optimisation" : `Pas assez de révisions (${measurable ?? 0} / ${MIN_MEASURABLE_REVIEWS})`}
        </button>
      ) : (
        <div className="space-y-2">
          <div className="h-2 overflow-hidden rounded-full bg-border">
            <div className="h-full bg-sky-600 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <div className="flex items-center justify-between text-sm text-muted">
            <span>Calcul en cours… {Math.round(progress * 100)} %</span>
            <button onClick={() => abort.current?.abort()} className="text-red-600">Annuler</button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      {result && (
        <div className="space-y-2 rounded-lg bg-border/40 p-3 text-sm">
          <p className="font-medium">Résultat sur {result.counts.reviews} révisions</p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted">Erreur de prévision, cartes non vues par l’optimiseur (plus bas = mieux)</dt>
            <dd className="text-right font-semibold">{fmt(result.before.validation)} → {fmt(result.after.validation)}</dd>
            <dt className="text-muted">Sur les cartes d’entraînement</dt>
            <dd className="text-right">{fmt(result.before.train)} → {fmt(result.after.train)}</dd>
          </dl>
          {result.improved ? (
            <>
              <p className="text-green-700 dark:text-green-400">Les nouveaux paramètres prévoient mieux tes réussites et tes oublis (−{(gain * 100).toFixed(1)} % d’erreur), y compris sur des cartes que l’optimiseur n’a jamais vues.</p>
              <p className="text-muted">Appliqués, ils ne changent que les <b>prochaines</b> dates de révision : les dates déjà prévues restent telles quelles.</p>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    onChange({
                      fsrsParams: result.w,
                      fsrsInfo: { at: new Date().toISOString(), reviews: result.counts.reviews, lossBefore: result.before.validation, lossAfter: result.after.validation },
                    });
                    setResult(null);
                  }}
                  className="btn flex-1 bg-green-600 py-2 text-sm"
                >
                  Appliquer
                </button>
                <button onClick={() => setResult(null)} className="btn flex-1 bg-zinc-600 py-2 text-sm">Ignorer</button>
              </div>
            </>
          ) : (
            <>
              <p>Les paramètres par défaut conviennent déjà bien à ton historique : le gain est trop faible pour être fiable. Rien à changer.</p>
              <button onClick={() => setResult(null)} className="text-muted underline">Fermer</button>
            </>
          )}
        </div>
      )}

      {settings.fsrsParams && settings.fsrsInfo && (
        <div className="space-y-1 border-t border-border pt-3 text-sm">
          <p className="text-muted">
            Paramètres personnalisés actifs depuis le {new Date(settings.fsrsInfo.at).toLocaleDateString("fr-FR", { dateStyle: "long" })}, calculés sur {settings.fsrsInfo.reviews} révisions
            (erreur de prévision {fmt(settings.fsrsInfo.lossBefore)} → {fmt(settings.fsrsInfo.lossAfter)}).
          </p>
          <button onClick={() => onChange({ fsrsParams: undefined, fsrsInfo: undefined })} className="text-red-600 underline">Revenir aux paramètres par défaut</button>
        </div>
      )}
    </div>
  );
}
