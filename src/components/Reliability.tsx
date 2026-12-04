"use client";

import { useEffect, useState } from "react";
import { db } from "@/lib/db";
import { getFsrsWeights } from "@/lib/fsrs-weights";
import { retrospectivePredictions, type RawReview } from "@/lib/fsrs-optimize";
import { compareToPrediction, MIN_FOR_COMPARISON, MIN_FOR_QUALITY, modelQuality, wilson, type Comparison, type ModelQuality, type Prediction } from "@/lib/metrics";
import { retrievability, State } from "@/lib/scheduler";
import { loadSettings } from "@/lib/settings";

interface Loaded {
  live: Prediction[];
  retro: { preds: Prediction[]; scope: "validation" | "all" };
  probes: { n: number; ok: number; nR: number; okR: number; meanR: number | null };
  known: { learned: number; expected: number };
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const pts = (x: number) => `${(Math.round(x * 1000) / 10).toString().replace(".", ",")} pts`;
/** « +12 % », « −5 % », « 0 % » (jamais « −0 % »). */
const signedPct = (x: number) => {
  const n = Math.round(x * 100);
  return n === 0 ? "0 %" : `${n > 0 ? "+" : "−"}${Math.abs(n)} %`;
};
const dec = (x: number) => (Math.round(x * 100) / 100).toString().replace(".", ",");

async function load(): Promise<Loaded> {
  await loadSettings(); // active les paramètres FSRS personnalisés avant de rejouer l'historique
  const raw: RawReview[] = [];
  const live: Prediction[] = [];
  const probes = { n: 0, ok: 0, nR: 0, okR: 0, sumR: 0 };
  await db.reviews.each((r) => {
    raw.push({ cardId: r.cardId, t: r.reviewedAt.getTime(), rating: r.rating });
    const y: 0 | 1 = r.rating > 1 ? 1 : 0;
    if (r.r !== undefined) live.push({ p: r.r, y });
    if (r.probe) {
      probes.n++;
      probes.ok += y;
      if (r.r !== undefined) {
        probes.nR++;
        probes.okR += y;
        probes.sumR += r.r;
      }
    }
  });
  const now = new Date();
  const known = { learned: 0, expected: 0 };
  await db.cards.each((c) => {
    if (c.suspended || c.fsrs.state !== State.Review) return;
    known.learned++;
    known.expected += retrievability(c, now);
  });
  return {
    live,
    retro: retrospectivePredictions(raw, getFsrsWeights()),
    probes: { n: probes.n, ok: probes.ok, nR: probes.nR, okR: probes.okR, meanR: probes.nR ? probes.sumR / probes.nR : null },
    known,
  };
}

const VERDICT: Record<Comparison, { text: string; cls: string }> = {
  unknown: { text: `Pas encore assez de réponses pour conclure (${MIN_FOR_COMPARISON} minimum).`, cls: "text-muted" },
  consistent: { text: "Ce que FSRS annonce colle à ce que tu réussis.", cls: "text-ok" },
  worse: { text: "Tu réussis moins que FSRS ne l’annonce : le modèle est trop optimiste pour toi (retards, contenu difficile). Relance l’optimisation des paramètres dans les Réglages.", cls: "text-warn" },
  better: { text: "Tu réussis mieux que FSRS ne l’annonce : le modèle est prudent, tu peux viser une rétention plus basse pour réviser moins.", cls: "text-ok" },
};

/** Courbe de fiabilité : un point par tranche, sur la diagonale si le modèle est juste. */
function Reliability({ q }: { q: ModelQuality }) {
  const min = Math.min(...q.bins.flatMap((b) => [b.predicted, b.observed]));
  const lo = Math.min(0.9, Math.max(0, Math.floor(min * 10) / 10));
  const SIZE = 170;
  const LEFT = 30; // marge pour l'étiquette de l'axe vertical
  const TOP = 8;
  const BOTTOM = 16;
  const W = SIZE - LEFT - 8;
  const H = SIZE - TOP - BOTTOM;
  const x = (v: number) => LEFT + ((v - lo) / (1 - lo)) * W;
  const y = (v: number) => TOP + (1 - (v - lo) / (1 - lo)) * H;
  const maxN = Math.max(...q.bins.map((b) => b.n));
  const label = q.bins.map((b) => `annoncé ${pct(b.predicted)}, réel ${pct(b.observed)} (${b.n} réponses)`).join(" ; ");
  return (
    <figure className="mt-3">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`Courbe de fiabilité. ${label}`} className="mx-auto w-full max-w-[240px]">
        <rect x={LEFT} y={TOP} width={W} height={H} rx="4" className="fill-raised" />
        <line x1={x(lo)} y1={y(lo)} x2={x(1)} y2={y(1)} className="stroke-muted" strokeDasharray="3 3" strokeWidth="1" />
        {q.bins.map((b, i) => (
          <circle key={i} cx={x(b.predicted)} cy={y(b.observed)} r={2.5 + 4 * Math.sqrt(b.n / maxN)} className="fill-accent" fillOpacity="0.85" />
        ))}
        <text x={LEFT} y={SIZE - 3} fontSize="9" className="fill-muted">{pct(lo)}</text>
        <text x={LEFT + W} y={SIZE - 3} fontSize="9" textAnchor="end" className="fill-muted">100 %</text>
        <text x={LEFT - 3} y={TOP + 8} fontSize="9" textAnchor="end" className="fill-muted">100 %</text>
        <text x={LEFT - 3} y={TOP + H} fontSize="9" textAnchor="end" className="fill-muted">{pct(lo)}</text>
      </svg>
      <figcaption className="mt-1 text-center text-xs text-muted">Annoncé (horizontal) contre réel (vertical) : sur la diagonale, le modèle est juste. Gros point = beaucoup de réponses.</figcaption>
    </figure>
  );
}

function Rows({ q }: { q: ModelQuality }) {
  const rows: [string, string, string][] = [
    ["Écart de calibration", pts(q.calibrationRmse), "Écart moyen entre la probabilité annoncée et la réalité. Plus bas = mieux ; repère du benchmark FSRS : 5 à 6 points."],
    ["Capacité à classer (AUC)", q.auc === null ? "—" : dec(q.auc), "Chance qu’une carte réussie ait reçu une probabilité plus haute qu’une carte oubliée. 0,5 = hasard ; repère du benchmark : 0,75."],
    ["Gain sur un prédicteur naïf", q.skill === null ? "—" : signedPct(q.skill), "Comparé à quelqu’un qui annoncerait toujours ta moyenne. Positif : le modèle apporte quelque chose."],
  ];
  return (
    <dl className="mt-3 space-y-2.5 text-sm">
      {rows.map(([label, value, hint]) => (
        <div key={label}>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="font-medium">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
          <p className="text-xs text-muted">{hint}</p>
        </div>
      ))}
    </dl>
  );
}

function Headline({ q }: { q: ModelQuality }) {
  const cmp = compareToPrediction(Math.round(q.observed * q.n), q.n, q.meanPredicted);
  return (
    <>
      <p className="text-sm tabular-nums">
        FSRS annonçait <b>{pct(q.meanPredicted)}</b> de réussite ; tu as réussi <b>{pct(q.observed)}</b>
        <span className="text-muted"> (entre {pct(q.observedCI.lo)} et {pct(q.observedCI.hi)}, {q.n} réponses)</span>.
      </p>
      <p className={`mt-1 text-sm ${VERDICT[cmp].cls}`}>{VERDICT[cmp].text}</p>
    </>
  );
}

/** Fiabilité des probabilités de FSRS : mesure en direct, évaluation rétrospective, cartes de contrôle. */
export function ReliabilityCard() {
  const [d, setD] = useState<Loaded | null>(null);
  useEffect(() => {
    let off = false;
    load().then((x) => !off && setD(x));
    return () => {
      off = true;
    };
  }, []);

  if (!d) return <section className="surface min-h-72 p-4 text-sm text-muted" aria-busy="true">Fiabilité du modèle : calcul…</section>;

  const liveQ = modelQuality(d.live);
  const retroQ = modelQuality(d.retro.preds);
  const p = d.probes;
  const probeCmp: Comparison = p.meanR === null ? "unknown" : compareToPrediction(p.okR, p.nR, p.meanR);
  const probeCI = p.nR ? wilson(p.okR, p.nR) : null;

  return (
    <section className="surface space-y-5 p-4">
      <div>
        <p className="text-sm text-muted">Fiabilité du modèle <span className="text-xs">(FSRS)</span></p>
        {d.known.learned > 0 && (
          <p className="mt-2 text-sm tabular-nums">
            Aujourd’hui, FSRS estime que tu retrouverais environ <b>{Math.round(d.known.expected).toLocaleString("fr-FR")}</b> des {d.known.learned.toLocaleString("fr-FR")} cartes apprises (<b>{pct(d.known.expected / d.known.learned)}</b>).
          </p>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold">Mesure en direct</h3>
        {liveQ ? (
          <>
            <div className="mt-1"><Headline q={liveQ} /></div>
            <Rows q={liveQ} />
            <Reliability q={liveQ} />
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted tabular-nums">
              {d.live.length} / {MIN_FOR_QUALITY} réponses mesurées. La probabilité annoncée est enregistrée à chaque révision depuis cette mise à jour ; en dessous de {MIN_FOR_QUALITY}, les indicateurs seraient du bruit.
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuemin={0} aria-valuemax={MIN_FOR_QUALITY} aria-valuenow={Math.min(MIN_FOR_QUALITY, d.live.length)} aria-label="Réponses mesurées">
              <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${Math.min(1, d.live.length / MIN_FOR_QUALITY)})` }} />
            </div>
          </>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold">Sur ton historique rejoué</h3>
        <p className="text-xs text-muted">
          {d.retro.scope === "validation"
            ? "Cartes de validation : l’optimiseur ne s’en est pas servi pour ajuster tes paramètres."
            : "Paramètres par défaut de FSRS : aucune carte n’a servi à les ajuster."}
        </p>
        {retroQ ? (
          <>
            <div className="mt-1"><Headline q={retroQ} /></div>
            <Rows q={retroQ} />
          </>
        ) : (
          <p className="mt-1 text-sm text-muted tabular-nums">Historique trop court : {d.retro.preds.length} révisions mesurables sur {MIN_FOR_QUALITY} nécessaires.</p>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold">Cartes de contrôle</h3>
        <p className="text-xs text-muted">Quelques cartes tirées au hasard, hors planning : elles mesurent l’oubli réel sans le biais du planning.</p>
        {p.n === 0 ? (
          <p className="mt-1 text-sm text-muted">Aucune pour l’instant : elles apparaissent dans la session du jour (réglable dans les Réglages).</p>
        ) : (
          <>
            <p className="mt-1 text-sm tabular-nums">
              {p.n} carte{p.n > 1 ? "s" : ""} de contrôle · réussite <b>{pct(p.ok / p.n)}</b>
              {p.meanR !== null && probeCI && <span className="text-muted"> (annoncé {pct(p.meanR)}, réel entre {pct(probeCI.lo)} et {pct(probeCI.hi)})</span>}
            </p>
            <p className={`mt-1 text-sm ${VERDICT[probeCmp].cls}`}>{VERDICT[probeCmp].text}</p>
          </>
        )}
      </div>

      <p className="text-xs text-muted">Ces indicateurs jugent la mémoire des cartes. Seules tes notes d’examen (page Examens) disent si tu progresses réellement.</p>
    </section>
  );
}
