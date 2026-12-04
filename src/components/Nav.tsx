"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/Icon";

const TABS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Accueil", icon: "home" },
  { href: "/add", label: "Ajouter", icon: "plus" },
  { href: "/browse", label: "Cartes", icon: "cards" },
  { href: "/stats", label: "Stats", icon: "stats" },
  { href: "/data", label: "Données", icon: "data" },
];

export function Nav() {
  const path = usePathname();
  if (path.startsWith("/review")) return null;
  return (
    <nav
      aria-label="Navigation principale"
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <ul className="mx-auto flex max-w-xl rounded-3xl border border-border bg-card/85 p-1 shadow-card backdrop-blur-xl">
        {TABS.map((t) => {
          const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.6875rem] font-medium transition-colors duration-150 ${active ? "bg-accent/10 text-accent" : "text-muted"}`}
              >
                <Icon name={t.icon} size={22} />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
