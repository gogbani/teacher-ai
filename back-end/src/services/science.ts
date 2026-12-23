// Exact checks for a bounded subset of school notation. Unsupported expressions
// go to the separate reviewer. Never execute student or model code.
export function digits(s: string) {
  return s.replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15)).replace(/٫/g, '.').replace(/−/g, '-');
}

export function arithmetic(s: string): number | null {
  if (s.length > 180) return null;
  const expr = digits(s).replace(/\\(?:times|cdot)|×/g, '*').replace(/\\div|÷/g, '/')
    .replace(/\\frac\{(-?\d+)\}\{(-?\d+)\}/g, '($1/$2)').replace(/\^\{(-?\d+)\}/g, '^($1)');
  if (/\d\s+\d/.test(expr)) return null;
  const tokens = expr.match(/\d+(?:\.\d+)?|\.\d+|\S/g) ?? [];
  if (!tokens.length || tokens.length > 64) return null;
  let i = 0;
  function parse(min = 0): number {
    const t = tokens[i++];
    let value: number;
    if (t === '(') {
      value = parse();
      if (tokens[i++] !== ')') throw Error();
    } else if (t === '-' || t === '+') value = (t === '-' ? -1 : 1) * parse(3);
    else if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(t)) value = Number(t);
    else throw Error();
    while (i < tokens.length) {
      const op = tokens[i];
      const priority = op === '^' ? 3 : op === '*' || op === '/' ? 2 : op === '+' || op === '-' ? 1 : -1;
      if (priority < min) break;
      i++;
      const rhs = parse(priority + (op === '^' ? 0 : 1));
      if (op === '^' && (Math.abs(rhs) > 12 || !Number.isInteger(rhs))) throw Error();
      value = op === '^' ? value ** rhs : op === '/' ? value / rhs : op === '*' ? value * rhs : op === '+' ? value + rhs : value - rhs;
      if (!Number.isFinite(value)) return NaN;
    }
    return value;
  }
  try {
    const result = parse();
    return i === tokens.length && !(Math.abs(result) > Number.MAX_SAFE_INTEGER) ? result : null;
  } catch { return null; }
}

const units = new Map<string, [string, number]>([
  ['mm',['length',.001]], ['cm',['length',.01]], ['m',['length',1]], ['km',['length',1000]],
  ['g',['mass',.001]], ['kg',['mass',1]], ['mg',['mass',.000001]],
  ['s',['time',1]], ['min',['time',60]], ['h',['time',3600]],
  ['m/s',['velocity',1]], ['km/h',['velocity',1/3.6]]
]);

function atoms(side: string) {
  const counts = new Map<string, number>();
  for (const term of side.split('+')) {
    const parts = /^(\d{0,3})((?:[A-Z][a-z]?\d{0,3})+)$/.exec(term);
    if (!parts || Number(parts[1] || 1) <= 0) return null;
    for (const [, symbol, count] of parts[2].matchAll(/([A-Z][a-z]?)(\d*)/g)) {
      counts.set(symbol, (counts.get(symbol) ?? 0) + Number(parts[1] || 1) * Number(count || 1));
    }
  }
  return counts;
}

export function formulaIssue(input: string): string | undefined {
  if (input.length > 500) return;
  const s = digits(input.trim()).replace(/\$/g,'').replace(/\\(?:text|mathrm)\{([^{}]+)\}/g,'$1').replace(/\\,/g,' ');
  const reaction = s.normalize('NFKC').replace(/_\{?(\d+)\}?/g,'$1').replace(/\s/g,'').split(/→|->|\\(?:long)?rightarrow/);
  if (reaction.length === 2 && /[A-Z]/.test(s) && /\+|\d|[₀-₉]/.test(s)) {
    const a = atoms(reaction[0]), b = atoms(reaction[1]);
    if (a && b && (a.size !== b.size || [...a].some(([k,v]) => b.get(k) !== v))) return 'atom balance';
  }
  const sides = s.split('=');
  if (sides.length < 2) return;
  const quantities = sides.map(side => {
    const match = /^\s*(-?\d+(?:\.\d+)?)\s*([a-z/]+)\s*$/.exec(side);
    const unit = match && units.get(match[2]);
    if (unit && match) return { dim: unit[0], n: Number(match[1]) * unit[1] };
    const n = arithmetic(side);
    return n === null ? null : {dim: '', n};
  });
  for (let i = 1; i < quantities.length; i++) {
    const a = quantities[i-1], b = quantities[i];
    if (!a || !b) continue;
    if (a.dim !== b.dim) {
      if (a.dim && b.dim) return 'unit dimension';
      continue;
    }
    if (!Number.isFinite(a.n) || !Number.isFinite(b.n) ||
        Math.abs(a.n-b.n) > 1e-9 * Math.max(1,Math.abs(a.n),Math.abs(b.n))) return a.dim ? 'unit conversion' : 'arithmetic';
  }
}
