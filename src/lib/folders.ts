import { SEP, type Deck } from "./db";

export interface FolderNode {
  /** Dernier segment du chemin. */
  name: string;
  /** Chemin complet : « École::Maths::Chapitre 1 ». */
  path: string;
  deck?: Deck;
  children: FolderNode[];
  depth: number;
  /** Totaux du dossier ET de ses sous-dossiers. */
  total: number;
  due: number;
}

export interface DeckCounts {
  total: number;
  due: number;
}

const natural = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

/** Construit l'arbre des dossiers ; les compteurs remontent vers les parents. */
export function buildTree(decks: Deck[], counts: Map<number, DeckCounts>): FolderNode[] {
  const byPath = new Map<string, FolderNode>();
  const roots: FolderNode[] = [];

  const node = (path: string): FolderNode => {
    let n = byPath.get(path);
    if (n) return n;
    const parts = path.split(SEP);
    n = { name: parts[parts.length - 1], path, children: [], depth: parts.length - 1, total: 0, due: 0 };
    byPath.set(path, n);
    if (parts.length === 1) roots.push(n);
    else node(parts.slice(0, -1).join(SEP)).children.push(n);
    return n;
  };

  for (const d of decks) {
    const n = node(d.name);
    n.deck = d;
    const c = counts.get(d.id);
    if (c) {
      for (let p: string | null = d.name; p; p = p.includes(SEP) ? p.slice(0, p.lastIndexOf(SEP)) : null) {
        const t = byPath.get(p)!;
        t.total += c.total;
        t.due += c.due;
      }
    }
  }

  const sort = (list: FolderNode[]) => {
    list.sort((a, b) => natural(a.name, b.name));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

/** Aplatit l'arbre en lignes visibles, selon les dossiers dépliés. */
export function visibleRows(roots: FolderNode[], expanded: Set<string>): FolderNode[] {
  const out: FolderNode[] = [];
  const walk = (list: FolderNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children.length && expanded.has(n.path)) walk(n.children);
    }
  };
  walk(roots);
  return out;
}
