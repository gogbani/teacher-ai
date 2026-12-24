// Exact checks for a bounded subset of school notation. Unsupported expressions
// go to the separate reviewer. Never execute student or model code.
export function digits(s: string) {
  return s.replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15)).replace(/٫/g, '.').replace(/−/g, '-');
}

export function arithmetic(s: string): number | null {
  if (s.length > 180) return null;
  let expr = digits(s).replace(/\\(?:times|cdot)|×/g, '*').replace(/\\div|÷/g, '/')
    .replace(/\\frac\{(-?\d+)\}\{(-?\d+)\}/g, '($1/$2)').replace(/\^\{(-?\d+)\}/g, '^($1)');
  // Only normalize complete operators with balanced, bounded operands.
  expr=expr.replace(/\\left|\\right/g,'').replace(/\\sqrt\[3\]|∛|cbrt/gi,'C')
    .replace(/\\sqrt|√|sqrt/gi,'R');
  for(let i=0;i<8 && expr.includes('{');i++){
    expr=expr.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g,'(($1)/($2))')
      .replace(/([RC^])\{([^{}]+)\}/g,'$1($2)');
  }
  if (/\d\s+\d/.test(expr)) return null;
  const tokens = expr.match(/\d+(?:\.\d+)?|\.\d+|\S/g) ?? [];
  if (!tokens.length || tokens.length > 64) return null;
  let i = 0;
  function parse(min = 0): number {
    const t = tokens[i++];
    let value: number;
    if (t==='R' || t==='C') {
      if(tokens[i]!=='(' && !/^\d/.test(tokens[i] || '')) throw Error();
      const inner=parse(4);
      if(t==='R' && inner<0) throw Error();
      value=t==='R' ? Math.sqrt(inner) : Math.cbrt(inner);
    } else if (t === '(') {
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
  const totals=new Map<string,number>();
  for(const term of side.split('+')){
    const coeff=/^\d{1,3}/.exec(term)?.[0] || '';
    const factor=Number(coeff || '1');
    const stack=[new Map<string,number>()];
    const add=(s:string,n:number)=>{const m=stack[stack.length-1];m.set(s,(m.get(s)??0)+n)};
    let rest=term.slice(coeff.length);
    if(!factor || !rest) return null;
    while(rest){
      if(rest.startsWith('(')){
        if(stack.length>4)return null;
        stack.push(new Map());rest=rest.slice(1);continue;
      }
      const token=/^([A-Z][a-z]?|\))(\d{0,3})/.exec(rest);
      if(!token)return null;
      const n=Number(token[2]||1);
      if(!n)return null;
      if(token[1]===')'){
        if(stack.length<2)return null;
        const group=stack.pop()!;
        if(!group.size)return null;
        for(const [k,v] of group)add(k,n*v);
      } else add(token[1],n);
      rest=rest.slice(token[0].length);
    }
    if(stack.length!==1)return null;
    for(const [key,v] of stack[0])totals.set(key,(totals.get(key)||0)+v*factor);
  }
  return totals;
}

const arabicUnits:Record<string,string>={
  'متر':'m','أمتار':'m','امتار':'m','م':'m','سم':'cm','سنتيمتر':'cm','ملم':'mm','مم':'mm',
  'كم':'km','كيلومتر':'km','غرام':'g','غ':'g','غم':'g','كغ':'kg','كغم':'kg','كيلوغرام':'kg',
  'ث':'s','ثانية':'s','ثوان':'s','دقيقة':'min','ساعة':'h','ساعات':'h','كم/ساعة':'km/h','م/ث':'m/s'
};
function numericSide(raw:string) {
  const side=raw.trim();
  const quantity=/^(-?\d+(?:\.\d+)?)\s*([a-z/\u0621-\u064a]+)$/.exec(side);
  if(quantity){
    const unit=units.get(arabicUnits[quantity[2]]||quantity[2]);
    if(unit)return {dim:unit[0],n:Number(quantity[1])*unit[1]};
  }
  const n=arithmetic(side);
  return n===null?null:{dim:'',n};
}

function checkExpression(input: string): string | undefined {
  if (input.length > 500) return;
  const s = digits(input.trim()).replace(/\$/g,'').replace(/\\(?:text|mathrm)\{([^{}]+)\}/g,'$1').replace(/\\,/g,' ');
  const reaction = s.normalize('NFKC').replace(/_\{?(\d+)\}?/g,'$1').replace(/\s/g,'').split(/→|->|\\(?:long)?rightarrow/);
  if (reaction.length === 2 && /[A-Z]/.test(s) && /\+|\d|[₀-₉]/.test(s)) {
    const a = atoms(reaction[0]), b = atoms(reaction[1]);
    if (a && b && (a.size !== b.size || [...a].some(([k,v]) => b.get(k) !== v))) return 'atom balance';
  }
  const assignment=/^(.+?=.+?)\s*(?:⇒|=>|\\Rightarrow|\\implies|→)\s*([xysسص])\s*=\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s);
  if (assignment) {
    const [,statement,variable,value]=assignment;
    if(statement.includes(variable)){
      const substituted=statement.replace(new RegExp('([0-9)])\\s*'+variable,'g'),'$1*'+variable).replaceAll(variable,'('+value+')');
      if(checkExpression(substituted)) return 'algebra substitution';
    }
  }
  const sides = s.split('=');
  if (sides.length < 2) return;
  const quantities = sides.map(numericSide);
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

export function formulaIssue(input:string):string|undefined {
  for(const segment of digits(input.slice(0,8000)).split(/[\n؛;،؟!]/)){
    if(!/[=→]|\\(?:long)?rightarrow|->/.test(segment))continue;
    const clean=segment.trim().replace(/[.。]$/,'');
    const issue=checkExpression(clean);
    if(issue)return issue;
    // Evaluate arithmetic embedded in prose only at whole-token boundaries.
    const embedded=clean.replace(/^(?:[\p{L}\s:]+?)\s+(?=[√∛(\\\d+-])/u,'')
      .replace(/\s+(?:إذن|لذلك|وهذا|وهنا|وبذلك|حسب|وهو|أي|كما|because|so)\s+.*$/i,'');
    if(embedded!==clean){
      const inner=checkExpression(embedded);
      if(inner)return inner;
    }
    for(const m of clean.matchAll(/\$([^$=]+=[^$]+)\$/g)){
      const err=checkExpression(m[1]); if(err)return err;
    }
  }
}

export function narrationIssue(formula:string,speech:string){
  const rhs=digits(formula).split('=');
  if(rhs.length!==2 || arithmetic(rhs[0])===null) return;
  const n=arithmetic(rhs[1]);
  const stated=/(?:الناتج|النتيجة|يساوي|تساوي|الحاصل|equals|result is|ergibt)\s*(?:هو|هي|يساوي|=|:)?\s*(-?\d+(?:\.\d+)?)(?![\d./])(?=\s*[.!،؟]?\s*$)/i.exec(digits(speech));
  if(stated && n!==null && Math.abs(n-Number(stated[1]))>1e-8)return 'narration contradicts formula';
}
