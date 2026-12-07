export const APP_VERSION = '1.0.0';
export const ALGORITHM_VERSION = 'bounded-active-set-1';
export const TOL = 1e-10;
export type HSP = [number, number, number];
export interface Solvent { id: string; name: string; hsp: HSP; enabled: boolean; lower: number; upper: number; cas?: string; source?: string; license?: string; method?: string; temperature?: string; uncertainty?: string; notes?: string; hazards?: string; hazardSource?: string; }
export interface Target { name: string; hsp: HSP; r0?: number; grade: string; source: string; temperature: string; concentration: string; crystallinity: string; molecularWeight: string; }
export interface Inputs { target: Target; solvents: Solvent[]; maxComponents: 1 | 2 | 3; }
export interface Result { ids: string[]; fractions: number[]; hsp: HSP; ra: number; red?: number; }
export interface SearchResult { results: Result[]; considered: number; feasible: number; unique: number; }
export const MAX_SOLVENTS = 60;
export const MAX_RESULTS = 500;
export function validateHSP(h: HSP) { if (!Array.isArray(h) || h.length !== 3 || h.some(x => typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 1000)) throw Error('HSP values must be finite numbers from 0 to 1000 MPa½.'); }
export function distance(a: HSP, b: HSP): number { validateHSP(a); validateHSP(b); return Math.hypot(2*(a[0]-b[0]), a[1]-b[1], a[2]-b[2]); }
export function red(ra: number, r0?: number) { if (r0 === undefined) return undefined; if (!Number.isFinite(r0) || r0 <= 0) throw Error('R₀ must be finite and positive, or left blank.'); return ra/r0; }
export function mixture(hsps: HSP[], fractions: number[]): HSP {
  if (!hsps.length || hsps.length !== fractions.length) throw Error('Composition length does not match solvents.');
  hsps.forEach(validateHSP);
  if (fractions.some(f => !Number.isFinite(f) || f < 0 || f > 1) || Math.abs(fractions.reduce((a,b)=>a+b,0)-1) > TOL) throw Error('Fractions must be between 0 and 1 and sum to 1 within 1e-10.');
  const sum = fractions.reduce((a,b)=>a+b,0);
  return [0,1,2].map(k => hsps.reduce((a,h,i)=>a+h[k]*fractions[i]/sum,0)) as HSP;
}
export function validateInputs(p: Inputs) {
  if (!p || !p.target || !Array.isArray(p.solvents)) throw Error('Missing project inputs.');
  validateHSP(p.target.hsp); red(0,p.target.r0);
  for (const k of ['name','grade','source','temperature','concentration','crystallinity','molecularWeight'] as const) if (typeof p.target[k] !== 'string' || p.target[k].length > 4000) throw Error(`Invalid target ${k}.`);
  if (![1,2,3].includes(p.maxComponents)) throw Error('Choose one, two or three components.');
  if (!p.solvents.length || p.solvents.length > MAX_SOLVENTS) throw Error(`Provide 1–${MAX_SOLVENTS} solvents.`);
  const names = new Set<string>(), ids = new Set<string>(), cases = new Set<string>();
  for (const s of p.solvents) {
    if (!s || typeof s.name !== 'string' || !s.name.trim() || typeof s.id !== 'string' || !s.id || typeof s.enabled !== 'boolean') throw Error('Every solvent needs an ID, name and inclusion flag.');
    validateHSP(s.hsp);
    if (![s.lower,s.upper].every(Number.isFinite) || s.lower < 0 || s.upper > 1 || s.lower > s.upper) throw Error(`${s.name}: bounds must satisfy 0 ≤ lower ≤ upper ≤ 1.`);
    for (const k of ['name','id','cas','source','license','method','temperature','uncertainty','notes','hazards','hazardSource'] as const) if (s[k] !== undefined && (typeof s[k] !== 'string' || s[k]!.length > 4000)) throw Error(`${s.name}: invalid ${k}.`);
    const name = s.name.trim().toLowerCase();
    if (names.has(name) || ids.has(s.id) || (s.cas?.trim() && cases.has(s.cas.trim()))) throw Error(`${s.name}: duplicate name, ID or CAS. Combine duplicate records before screening.`);
    names.add(name); ids.add(s.id); if(s.cas?.trim()) cases.add(s.cas.trim());
  }
  if (!p.solvents.some(s=>s.enabled)) throw Error('Include at least one solvent.');
}
const scaled = (h:HSP):HSP => [2*h[0],h[1],h[2]];
const sub = (a:HSP,b:HSP):HSP=>a.map((x,i)=>x-b[i]) as HSP;
const dot = (a:HSP,b:HSP)=>a.reduce((v,x,i)=>v+x*b[i],0);
const cross = (a:HSP,b:HSP):HSP => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
// A convex quadratic on a bounded composition simplex. Enumerate all faces.
export function optimize(set: Solvent[], target: Target): Result | null {
  if (!set.length || set.length > 3) throw Error('Fixed-set solver accepts one to three components.');
  validateHSP(target.hsp); red(0,target.r0);
  for(const s of set) { validateHSP(s.hsp); if (![s.lower,s.upper].every(Number.isFinite) || s.lower < 0 || s.upper > 1 || s.lower > s.upper) throw Error('Invalid bounds.'); }
  const n = set.length, lo = set.map(s=>s.lower), hi = set.map(s=>s.upper);
  if (lo.reduce((a,b)=>a+b,0)>1+TOL || hi.reduce((a,b)=>a+b,0)<1-TOL) return null;
  let best: Result | null = null;
  function accept(raw:number[]) {
    if (raw.some((v,i)=>!Number.isFinite(v) || v<lo[i]-TOL || v>hi[i]+TOL) || Math.abs(raw.reduce((a,b)=>a+b,0)-1)>TOL) return;
    // Only solver roundoff is clamped; user-entered fractions are never repaired.
    const f=raw.map((v,i)=>Math.max(lo[i],Math.min(hi[i],v)));
    const sum=f.reduce((a,b)=>a+b,0); if(Math.abs(sum-1)>TOL) return;
    for(let i=0;i<n;i++) f[i]/=sum;
    const hsp=mixture(set.map(s=>s.hsp),f), ra=distance(hsp,target.hsp);
    if (!best || ra<best.ra) best={ids:set.map(s=>s.id),fractions:f,hsp,ra,red:red(ra,target.r0)};
  }
  if(n===1) { accept([1]); return best; }
  const h=set.map(s=>scaled(s.hsp)), t=scaled(target.hsp);
  const segment=(i:number,j:number,fixed:number[],mass:number)=> {
    const min=Math.max(lo[i],mass-hi[j]), max=Math.min(hi[i],mass-lo[j]); if(min>max+TOL) return;
    const base=h[j].map((v,k)=>v*mass+fixed.reduce((a,f,l)=>a+f*h[l][k],0)) as HSP;
    const d=sub(h[i],h[j]), denom=dot(d,d);
    const x=denom===0?min:Math.max(min,Math.min(max,dot(sub(t,base),d)/denom));
    const f=[...fixed]; f[i]=x; f[j]=mass-x; accept(f);
    f[i]=min; f[j]=mass-min; accept(f); f[i]=max; f[j]=mass-max; accept(f);
  };
  if(n===2) { segment(0,1,[0,0],1); return best; }
  for(let k=0;k<3;k++) for(const bound of [lo[k],hi[k]]) {
    const ij=[0,1,2].filter(i=>i!==k); const f=[0,0,0]; f[k]=bound; segment(ij[0],ij[1],f,1-bound);
  }
  const a=sub(h[0],h[2]), b=sub(h[1],h[2]), c=sub(t,h[2]);
  // Cross-product form avoids cancellation in aa*bb-ab*ab near collinearity.
  // Exactly singular faces have an optimum on an enumerated boundary.
  const normal=cross(a,b), area2=dot(normal,normal);
  if(area2>0) { const x=dot(cross(c,b),normal)/area2,y=dot(cross(a,c),normal)/area2; accept([x,y,1-x-y]); }
  return best;
}
export function* combinations<T>(a:T[],n:number,start=0,prefix:T[]=[]):Generator<T[]> { if(prefix.length===n){yield prefix;return;} for(let i=start;i<=a.length-(n-prefix.length);i++) yield* combinations(a,n,i+1,[...prefix,a[i]]); }
export const resultKey = (r:Result) => r.ids.map((id,i)=>({id,f:r.fractions[i]})).filter(x=>x.f>0).sort((a,b)=>a.id.localeCompare(b.id)).map(x=>`${x.id}:${Math.round(x.f/TOL)}`).join('|');
export function* searchSteps(p:Inputs):Generator<{done:number;total:number},SearchResult> {
  validateInputs(p); const solvents=p.solvents.filter(s=>s.enabled); let total=0;
  for(let k=1;k<=p.maxComponents;k++) { let c=1; for(let j=0;j<k;j++) c=c*(solvents.length-j)/(j+1); total+=c; }
  const found=new Map<string,Result>(); let considered=0,feasible=0;
  for(let k=1;k<=p.maxComponents;k++) for(const set of combinations(solvents,k)) { const r=optimize(set,p.target); considered++; if(r){feasible++; const key=resultKey(r); if(!found.has(key) || r.ra<found.get(key)!.ra) found.set(key,r);} if(considered%100===0) yield {done:considered,total}; }
  yield {done:considered,total};
  return {results:[...found.values()].sort((a,b)=>a.ra-b.ra || resultKey(a).localeCompare(resultKey(b))).slice(0,MAX_RESULTS),considered,feasible,unique:found.size};
}

export function screen(p:Inputs,onProgress?:(done:number,total:number)=>void):SearchResult {
  const steps=searchSteps(p); let step=steps.next();
  while(!step.done){onProgress?.(step.value.done,step.value.total);step=steps.next();}
  return step.value;
}
