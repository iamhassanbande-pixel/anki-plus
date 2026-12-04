import type { SVGProps } from "react";

/**
 * Icônes en trait (24 × 24, 1,75 px), dessinées ici : pas de bibliothèque, pas d'emoji dont le rendu change selon l'appareil.
 * Elles prennent la couleur du texte (currentColor) et sont décoratives par défaut : le libellé est porté par le bouton ou le lien.
 */
const PATHS = {
  home: <><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  cards: <><rect x="3" y="6" width="14" height="14" rx="2" /><path d="M7 6V4h14v14h-2" /></>,
  stats: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  data: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></>,
  cloud: <path d="M17.5 19a4.5 4.5 0 100-9 6 6 0 00-11.7 1.5A4 4 0 006.5 19z" />,
  "cloud-off": <><path d="M17.5 19a4.5 4.5 0 00.9-8.9M6.5 19a4 4 0 01-.7-7.9" /><path d="M3 3l18 18" /></>,
  refresh: <><path d="M20 11a8 8 0 00-14-4L4 9" /><path d="M4 4v5h5" /><path d="M4 13a8 8 0 0014 4l2-2" /><path d="M20 20v-5h-5" /></>,
  flame: <path d="M12 22c4 0 7-2.7 7-6.5 0-3-2-5-3.5-7-.5-1.5-1-3.500-1-5.500-3 1.500-5 4.500-5 7.500-1 0-2-1-2-2.500C5.500 11 5 13 5 15.500 5 19.300 8 22 12 22z" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  "check-circle": <><circle cx="12" cy="12" r="9" /><path d="M8 12.500l3 3 5-6" /></>,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  pen: <path d="M4 20l1-4L17 4l3 3L8 19z" />,
  "chevron-right": <path d="M9 6l6 6-6 6" />,
  "chevron-down": <path d="M6 9l6 6 6-6" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  pause: <path d="M9 5v14M15 5v14" />,
  play: <path d="M8 5l11 7-11 7z" />,
  undo: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  trophy: <><path d="M8 4h8v6a4 4 0 01-8 0z" /><path d="M8 6H4a3 3 0 003 4M16 6h4a3 3 0 01-3 4M12 14v4M8 21h8M9 18h6" /></>,
  rain: <><path d="M17.500 14a4.500 4.500 0 000-9 6 6 0 00-11.700 1.500A3.800 3.800 0 006.500 14" /><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  alert: <><path d="M12 3.500L2.500 20h19z" /><path d="M12 10v4.500M12 17.500v.5" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.500 9.500a2.500 2.500 0 114 2c-.8.600-1.500 1-1.500 2.200M12 17v.5" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.500" /></>,
  sparkle: <path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800z" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22, className, ...rest }: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name" | "width" | "height">) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className ?? ""}`}
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
