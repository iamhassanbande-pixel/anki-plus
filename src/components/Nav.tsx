"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Accueil", icon: "🏠" },
  { href: "/add", label: "Ajouter", icon: "➕" },
  { href: "/browse", label: "Cartes", icon: "🗂️" },
  { href: "/stats", label: "Stats", icon: "📊" },
  { href: "/data", label: "Données", icon: "💾" },
];

export function Nav() {
  const path = usePathname();
  if (path.startsWith("/review")) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-xl">
        {TABS.map((t) => {
          const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
          return (
            <li key={t.href} className="flex-1">
              <Link href={t.href} className={`flex flex-col items-center gap-0.5 py-2.5 text-xs ${active ? "font-semibold text-sky-600" : "text-muted"}`}>
                <span className="text-xl leading-none">{t.icon}</span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
