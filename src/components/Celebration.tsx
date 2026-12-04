"use client";

import { seededRandom } from "@/lib/ambient";

const COLORS = ["var(--accent)", "var(--ok)", "var(--warn)", "var(--bad)", "var(--info)", "var(--rate-easy)"];

/** Confettis qui tombent une fois (CSS seul, sans bibliothèque). Masqués si l'utilisateur réduit les animations. */
export function Celebration({ count = 16 }: { count?: number }) {
  const rand = seededRandom(count * 7 + 1);
  const pieces = Array.from({ length: count }, (_, i) => ({
    left: rand() * 100,
    dx: (rand() - 0.5) * 160,
    delay: rand() * 0.5,
    dur: 2.2 + rand() * 1.4,
    color: COLORS[i % COLORS.length],
  }));
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      {pieces.map((p, i) => (
        <span
          key={i}
          className="confetti"
          style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}s`, "--dx": `${p.dx}px`, "--dur": `${p.dur}s` } as React.CSSProperties}
        />
      ))}
    </div>
  );
}
