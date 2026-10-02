// Convertit une expression Mathematica/Wolfram (ex: Integrate[x^2, {x, 0, 1}]) en LaTeX.

type N =
  | { t: "num"; v: string }
  | { t: "sym"; v: string }
  | { t: "str"; v: string }
  | { t: "call"; h: string; a: N[] }
  | { t: "add"; terms: { neg: boolean; n: N }[] }
  | { t: "mul"; num: N[]; den: N[] }
  | { t: "pow"; b: N; e: N }
  | { t: "neg"; n: N }
  | { t: "list"; a: N[] }
  | { t: "rel"; op: string; l: N; r: N }
  | { t: "fact"; n: N };

type Tok = { k: "num" | "id" | "str" | "op"; v: string };

const OPS = ["'", "->", "==", "!=", "<=", ">=", "&&", "||", "^", "*", "/", "+", "-", "<", ">", "=", "!", "(", ")", "[", "]", "{", "}", ","];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    let m: RegExpMatchArray | null;
    if ((m = src.slice(i).match(/^\d+(\.\d+)?/))) { out.push({ k: "num", v: m[0] }); i += m[0].length; continue; }
    if ((m = src.slice(i).match(/^\\\[([A-Za-z]+)\]/))) { out.push({ k: "id", v: "\\" + m[1] }); i += m[0].length; continue; }
    if ((m = src.slice(i).match(/^\p{L}[\p{L}0-9]*/u))) { out.push({ k: "id", v: m[0] }); i += m[0].length; continue; }
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      if (j < 0) throw new Error("Chaîne non terminée");
      out.push({ k: "str", v: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new Error(`Caractère inattendu : ${c}`);
    out.push({ k: "op", v: op }); i += op.length;
  }
  return out;
}

const REL = new Set(["==", "!=", "<", ">", "<=", ">=", "->", "&&", "||", "="]);

class Parser {
  private p = 0;
  constructor(private toks: Tok[]) {}

  private peek(): Tok | undefined { return this.toks[this.p]; }
  private isOp(v: string) { const t = this.peek(); return !!t && t.k === "op" && t.v === v; }
  private expect(v: string) {
    if (!this.isOp(v)) throw new Error(`« ${v} » attendu`);
    this.p++;
  }

  parseAll(): N {
    const n = this.parseRel();
    if (this.p < this.toks.length) throw new Error("Expression incomplète");
    return n;
  }

  private parseRel(): N {
    let l = this.parseAdd();
    for (;;) {
      const t = this.peek();
      if (t && t.k === "op" && REL.has(t.v)) {
        this.p++;
        l = { t: "rel", op: t.v, l, r: this.parseAdd() };
      } else return l;
    }
  }

  private parseAdd(): N {
    const terms: { neg: boolean; n: N }[] = [];
    let neg = false;
    if (this.isOp("-")) { this.p++; neg = true; } else if (this.isOp("+")) this.p++;
    terms.push({ neg, n: this.parseMul() });
    for (;;) {
      if (this.isOp("+")) { this.p++; terms.push({ neg: false, n: this.parseMul() }); }
      else if (this.isOp("-")) { this.p++; terms.push({ neg: true, n: this.parseMul() }); }
      else break;
    }
    return terms.length === 1 && !terms[0].neg ? terms[0].n : { t: "add", terms };
  }

  private startsAtom(): boolean {
    const t = this.peek();
    if (!t) return false;
    if (t.k === "num" || t.k === "id" || t.k === "str") return true;
    return t.k === "op" && t.v === "(";
  }

  private parseMul(): N {
    const num: N[] = [];
    const den: N[] = [];
    num.push(this.parseFactor());
    for (;;) {
      if (this.isOp("*")) { this.p++; num.push(this.parseFactor()); }
      else if (this.isOp("/")) { this.p++; den.push(this.parseFactor()); }
      else if (this.startsAtom()) num.push(this.parseFactor());
      else break;
    }
    return num.length === 1 && den.length === 0 ? num[0] : { t: "mul", num, den };
  }

  private parseFactor(): N {
    if (this.isOp("-")) { this.p++; return { t: "neg", n: this.parseFactor() }; }
    return this.parsePow();
  }

  private parsePow(): N {
    let base = this.parsePostfix();
    if (this.isOp("^")) {
      this.p++;
      base = { t: "pow", b: base, e: this.parseFactor() };
    }
    return base;
  }

  private parsePostfix(): N {
    let n = this.parseAtom();
    while (this.isOp("!")) { this.p++; n = { t: "fact", n }; }
    return n;
  }

  private parseArgs(close: string): N[] {
    const args: N[] = [];
    if (this.isOp(close)) { this.p++; return args; }
    for (;;) {
      args.push(this.parseRel());
      if (this.isOp(",")) { this.p++; continue; }
      this.expect(close);
      return args;
    }
  }

  private parseAtom(): N {
    const t = this.peek();
    if (!t) throw new Error("Expression incomplète");
    this.p++;
    if (t.k === "num") return { t: "num", v: t.v };
    if (t.k === "str") return { t: "str", v: t.v };
    if (t.k === "id") {
      let name = t.v;
      let primes = 0;
      while (this.isOp("'")) { this.p++; name += "'"; primes++; }
      if (this.isOp("[")) { this.p++; return mkCall(name, this.parseArgs("]")); }
      // f'(x) : une fonction dérivée appliquée, pas un produit
      if (primes && this.isOp("(")) { this.p++; return mkCall(name, this.parseArgs(")")); }
      return { t: "sym", v: name };
    }
    if (t.v === "(") { const n = this.parseRel(); this.expect(")"); return n; }
    if (t.v === "{") return { t: "list", a: this.parseArgs("}") };
    throw new Error(`Symbole inattendu : ${t.v}`);
  }
}

// Normalise les formes fonctionnelles (Plus, Times, Power…) en nœuds.
function mkCall(h: string, a: N[]): N {
  switch (h) {
    case "Plus": return { t: "add", terms: a.map((n) => ({ neg: false, n })) };
    case "Subtract": if (a.length === 2) return { t: "add", terms: [{ neg: false, n: a[0] }, { neg: true, n: a[1] }] }; break;
    case "Times": return { t: "mul", num: a, den: [] };
    case "Divide": case "Rational": if (a.length === 2) return { t: "mul", num: [a[0]], den: [a[1]] }; break;
    case "Power": if (a.length === 2) return { t: "pow", b: a[0], e: a[1] }; break;
    case "Factorial": if (a.length === 1) return { t: "fact", n: a[0] }; break;
    case "Equal": if (a.length === 2) return { t: "rel", op: "==", l: a[0], r: a[1] }; break;
  }
  return { t: "call", h, a };
}

const GREEK = [
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu",
  "nu", "xi", "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
];
const GREEK_UP = ["Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Phi", "Psi", "Omega"];

const GREEK_CHARS: Record<string, string> = {
  α: "\\alpha", β: "\\beta", γ: "\\gamma", δ: "\\delta", ε: "\\epsilon", ζ: "\\zeta", η: "\\eta", θ: "\\theta", ι: "\\iota", κ: "\\kappa",
  λ: "\\lambda", μ: "\\mu", ν: "\\nu", ξ: "\\xi", π: "\\pi", ρ: "\\rho", σ: "\\sigma", τ: "\\tau", υ: "\\upsilon", φ: "\\phi", χ: "\\chi",
  ψ: "\\psi", ω: "\\omega", Γ: "\\Gamma", Δ: "\\Delta", Θ: "\\Theta", Λ: "\\Lambda", Ξ: "\\Xi", Σ: "\\Sigma", Φ: "\\Phi", Ψ: "\\Psi", Ω: "\\Omega",
};

/** Symboles tapés au clavier (iPhone) → équivalents que le convertisseur comprend. */
const KEYBOARD_SYMBOLS: [RegExp, string][] = [
  [/²/g, "^2"], [/³/g, "^3"], [/[×·]/g, "*"], [/÷/g, "/"], [/[−–]/g, "-"],
  [/≤/g, "<="], [/≥/g, ">="], [/≠/g, "!="], [/→/g, "->"], [/∞/g, " Infinity "],
];

function symTex(v: string): string {
  const primed = v.match(/^(.+?)('+)$/);
  if (primed) return symTex(primed[1]) + primed[2];
  if (GREEK_CHARS[v]) return GREEK_CHARS[v];
  if (v.startsWith("\\")) {
    // \[Theta] = θ ; \[CapitalTheta] = Θ (convention Mathematica)
    const name = v.slice(1);
    if (name.startsWith("Capital")) {
      const base = name.slice(7);
      if (GREEK_UP.includes(base)) return "\\" + base;
      return GREEK.includes(base.toLowerCase()) ? base[0] : `\\mathrm{${base}}`;
    }
    if (GREEK.includes(name.toLowerCase())) return "\\" + name.toLowerCase();
    if (name === "Pi") return "\\pi";
    return `\\mathrm{${name}}`;
  }
  switch (v) {
    case "Pi": return "\\pi";
    case "E": return "e";
    case "I": return "i";
    case "Infinity": return "\\infty";
    case "Degree": return "^{\\circ}";
    case "True": return "\\text{vrai}";
    case "False": return "\\text{faux}";
  }
  if (GREEK.includes(v)) return "\\" + v;
  return v.length === 1 ? v : `\\mathrm{${v}}`;
}

const FUNCS: Record<string, string> = {
  Sin: "\\sin", Cos: "\\cos", Tan: "\\tan", Cot: "\\cot", Sec: "\\sec", Csc: "\\csc",
  Sinh: "\\sinh", Cosh: "\\cosh", Tanh: "\\tanh",
  ArcSin: "\\arcsin", ArcCos: "\\arccos", ArcTan: "\\arctan",
  Log: "\\ln", Ln: "\\ln", Log10: "\\log_{10}", Log2: "\\log_{2}", Min: "\\min", Max: "\\max", Det: "\\det", Gcd: "\\gcd", GCD: "\\gcd",
};
const ATOMIC_CALLS = new Set([...Object.keys(FUNCS), "Sqrt", "Abs", "Binomial", "Floor", "Ceiling"]);

function isAtom(n: N): boolean {
  switch (n.t) {
    case "num": case "sym": case "str": case "list": return true;
    case "call": return ATOMIC_CALLS.has(n.h);
    default: return false;
  }
}

const REL_TEX: Record<string, string> = {
  "==": "=", "=": "=", "!=": "\\neq", "<": "<", ">": ">", "<=": "\\le", ">=": "\\ge", "->": "\\to", "&&": "\\land", "||": "\\lor",
};

// prec : 0 = aucune parenthèse requise, 1 = dans une somme, 2 = dans un produit, 4 = atome requis (base d'une puissance)
function tex(n: N, prec = 0): string {
  const wrap = (s: string, need: boolean) => (need ? `\\left(${s}\\right)` : s);
  switch (n.t) {
    case "num": return n.v;
    case "sym": return symTex(n.v);
    case "str": return `\\text{${n.v}}`;
    case "list": {
      if (n.a.length > 0 && n.a.every((r) => r.t === "list" && r.a.length === (n.a[0] as { a: N[] }).a.length)) {
        const rows = n.a.map((r) => (r as { a: N[] }).a.map((c) => tex(c)).join(" & "));
        return `\\begin{pmatrix} ${rows.join(" \\\\ ")} \\end{pmatrix}`;
      }
      return `\\left\\{${n.a.map((x) => tex(x)).join(", ")}\\right\\}`;
    }
    case "neg": return wrap(`-${tex(n.n, 2)}`, prec > 1);
    case "fact": return `${tex(n.n, 4)}!`;
    case "rel": return `${tex(n.l)} ${REL_TEX[n.op]} ${tex(n.r)}`;
    case "add": {
      const s = n.terms
        .map((term, i) => {
          const body = tex(term.n, 1);
          if (i === 0) return term.neg ? `-${body}` : body;
          return term.neg ? ` - ${body}` : ` + ${body}`;
        })
        .join("");
      return wrap(s, prec > 1);
    }
    case "mul": {
      const joinFactors = (list: N[], p: number) =>
        list
          .map((f, i) => {
            const s = tex(f, p);
            const prev = list[i - 1];
            // Un nombre qui suit un autre facteur : « y³ 2 » serait illisible, on écrit « y³ · 2 ».
            return i > 0 && prev && f.t === "num" ? `\\cdot ${s}` : s;
          })
          .join(" ");
      if (n.den.length === 0) return wrap(joinFactors(n.num, 2), false);
      // 1/2 m v² : la fraction numérique reste devant, comme à la main.
      if (n.num.length > 1 && n.num[0].t === "num" && n.den.length === 1 && n.den[0].t === "num") {
        return wrap(`\\frac{${n.num[0].v}}{${n.den[0].v}} ${joinFactors(n.num.slice(1), 2)}`, prec > 2);
      }
      // Une somme parmi plusieurs facteurs garde ses parenthèses, même dans une fraction.
      const numS = n.num.length ? joinFactors(n.num, n.num.length > 1 ? 2 : 0) : "1";
      const denS = joinFactors(n.den, n.den.length > 1 ? 2 : 0);
      return wrap(`\\frac{${numS}}{${denS}}`, prec > 2);
    }
    case "pow": {
      if (n.b.t === "call" && FUNCS[n.b.h] && n.b.a.length === 1 && !FUNCS[n.b.h].includes("_")) {
        return `${FUNCS[n.b.h]}^{${tex(n.e)}}\\left(${tex(n.b.a[0])}\\right)`;
      }
      const base = tex(n.b, 4);
      return `${isAtom(n.b) ? base : base}^{${tex(n.e)}}`;
    }
    case "call": return callTex(n, prec);
  }
}

function bounds(n: N): { v: N; lo?: N; hi?: N; extra?: N } | null {
  if (n.t !== "list" || n.a.length < 2) return null;
  const [v, a, b] = n.a;
  return n.a.length === 2 ? { v, hi: a } : { v, lo: a, hi: b };
}

function callTex(n: Extract<N, { t: "call" }>, prec: number): string {
  const { h, a } = n;
  const args = a.map((x) => tex(x)).join(", ");
  if (FUNCS[h] && a.length === 1) return `${FUNCS[h]}\\left(${args}\\right)`;
  switch (h) {
    case "Sqrt": if (a.length === 1) return `\\sqrt{${tex(a[0])}}`; break;
    case "Exp": if (a.length === 1) return `e^{${tex(a[0])}}`; break;
    case "Abs": if (a.length === 1) return `\\left|${tex(a[0])}\\right|`; break;
    case "Floor": if (a.length === 1) return `\\left\\lfloor ${tex(a[0])}\\right\\rfloor`; break;
    case "Ceiling": if (a.length === 1) return `\\left\\lceil ${tex(a[0])}\\right\\rceil`; break;
    case "Subscript": if (a.length === 2) return `${a[0].t === "sym" && (a[0].v === "E" || a[0].v === "I") ? a[0].v : tex(a[0], 4)}_{${tex(a[1])}}`; break;
    case "Binomial": if (a.length === 2) return `\\binom{${tex(a[0])}}{${tex(a[1])}}`; break;
    case "Log": if (a.length === 2) return `\\log_{${tex(a[0])}}\\left(${tex(a[1])}\\right)`; break;
    case "Integrate": {
      if (a.length === 2) {
        const b = bounds(a[1]);
        if (b && b.lo && b.hi) return `\\int_{${tex(b.lo)}}^{${tex(b.hi)}} ${tex(a[0], 2)} \\, d${tex(b.v)}`;
        return `\\int ${tex(a[0], 2)} \\, d${tex(a[1])}`;
      }
      break;
    }
    case "D": {
      if (a.length === 2) {
        if (a[1].t === "list" && a[1].a.length === 2) {
          const [v, k] = a[1].a;
          return `\\frac{\\partial^{${tex(k)}}}{\\partial ${tex(v)}^{${tex(k)}}} ${tex(a[0], 2)}`;
        }
        return `\\frac{\\partial}{\\partial ${tex(a[1])}} ${tex(a[0], 2)}`;
      }
      break;
    }
    case "Sum": case "Product": {
      const b = a.length === 2 ? bounds(a[1]) : null;
      if (b && b.lo && b.hi) {
        const op = h === "Sum" ? "\\sum" : "\\prod";
        return wrap2(`${op}_{${tex(b.v)}=${tex(b.lo)}}^{${tex(b.hi)}} ${tex(a[0], 2)}`, prec > 1);
      }
      break;
    }
    case "Limit": {
      if (a.length === 2 && a[1].t === "rel" && a[1].op === "->") {
        return wrap2(`\\lim_{${tex(a[1].l)} \\to ${tex(a[1].r)}} ${tex(a[0], 2)}`, prec > 1);
      }
      break;
    }
  }
  // f[x], f'[x] : une lettre = fonction usuelle en italique ; sinon nom de fonction en romain.
  if (/^[A-Za-z]'*$/.test(h)) return `${symTex(h)}\\left(${args}\\right)`;
  return `\\operatorname{${h}}\\left(${args}\\right)`;
}

function wrap2(s: string, need: boolean) {
  return need ? `\\left(${s}\\right)` : s;
}

/** Convertit du Mathematica en LaTeX. Lève une erreur si l'expression est invalide. */
export function mathematicaToLatex(src: string): string {
  let clean = src;
  for (const [re, to] of KEYBOARD_SYMBOLS) clean = clean.replace(re, to);
  const toks = tokenize(clean.trim());
  if (toks.length === 0) return "";
  return tex(new Parser(toks).parseAll());
}
