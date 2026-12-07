import {describe,it,expect} from 'vitest';
import {distance,mixture,red,optimize,screen,searchSteps,validateInputs,type HSP,type Solvent,TOL} from '../src/core';
import {demo} from '../src/demo';
import {importCSV,exportSolvents,exportProject,importProject,csvCell,exportResults,parseRows} from '../src/io';
const solvent=(id:string,hsp:HSP,lower=0,upper=1):Solvent=>({id,name:id,hsp,lower,upper,enabled:true});
const target=(hsp:HSP)=>({...demo.target,hsp});
describe('Hansen metric & compositions',()=>{
 it('weights dispersion by 4 in the squared metric',()=>{expect(distance([1,2,3],[1,2,3])).toBe(0);expect(distance([2,2,3],[1,2,3])).toBe(2);expect(distance([1,3,3],[1,2,3])).toBe(1);expect(distance([1,2,4],[1,2,3])).toBe(1);});
 it('mixes by volume fraction and preserves a midpoint',()=>{expect(mixture([[10,2,4],[20,4,8]],[.5,.5])).toEqual([15,3,6]);});
 it('rejects invalid fractions rather than repairing them',()=>{for(const f of [[.4,.4],[-.1,1.1],[NaN,1],[0,0]])expect(()=>mixture([[0,0,0],[1,1,1]],f)).toThrow();expect(()=>mixture([[1,1,1]],[1+TOL/2])).toThrow();});
 it('does not invent a radius',()=>{expect(red(3)).toBeUndefined();expect(red(3,2)).toBe(1.5);for(const r of [0,-1,NaN,Infinity])expect(()=>red(1,r)).toThrow();});
 it('rejects nonfinite and out-of-range coordinates',()=>{expect(()=>distance([NaN,0,0],[0,0,0])).toThrow();expect(()=>distance([-1,0,0],[0,0,0])).toThrow();});
});
describe('bounded convex optimization',()=>{
 it('finds an interior binary optimum',()=>{const r=optimize([solvent('a',[10,0,0]),solvent('b',[20,0,0])],target([15,0,0]))!;expect(r.fractions).toEqual([.5,.5]);expect(r.ra).toBe(0);});
 it('finds binary boundaries and respects asymmetric bounds',()=>{const s=[solvent('a',[10,0,0],.7,.9),solvent('b',[20,0,0],.1,.3)];const r=optimize(s,target([15,0,0]))!;expect(r.fractions[0]).toBeCloseTo(.7,12);expect(r.ra).toBeCloseTo(4,12);expect(optimize([solvent('a',[10,0,0]),solvent('b',[20,0,0])],target([25,0,0]))!.fractions).toEqual([0,1]);});
 it('finds a known ternary interior solution',()=>{const r=optimize([solvent('a',[10,0,0]),solvent('b',[10,10,0]),solvent('c',[10,0,10])],target([10,3,5]))!;expect(r.fractions[0]).toBeCloseTo(.2,12);expect(r.fractions[1]).toBeCloseTo(.3,12);expect(r.fractions[2]).toBeCloseTo(.5,12);expect(r.ra).toBeLessThan(1e-12);});
 it('finds an edge optimum and a fixed composition',()=>{const s=[solvent('a',[10,0,0]),solvent('b',[10,10,0]),solvent('c',[10,0,10])];const r=optimize(s,target([10,8,8]))!;expect(r.fractions[0]).toBe(0);expect(r.fractions[1]).toBeCloseTo(.5,12);expect(r.fractions[2]).toBeCloseTo(.5,12);expect(r.ra).toBeCloseTo(Math.sqrt(18),12);const fixed=s.map((s,i)=>({...s,lower:[.2,.3,.5][i],upper:[.2,.3,.5][i]}));expect(optimize(fixed,target([10,0,0]))!.fractions).toEqual([.2,.3,.5]);});
 it('handles identical and collinear candidates deterministically',()=>{const identical=[solvent('a',[10,5,2]),solvent('b',[10,5,2]),solvent('c',[10,5,2])];expect(optimize(identical,target([10,5,2]))!.ra).toBe(0);expect(optimize(identical,target([10,5,2]))).toEqual(optimize(identical,target([10,5,2])));expect(optimize([solvent('a',[10,0,0]),solvent('b',[15,0,0]),solvent('c',[20,0,0])],target([17,0,0]))!.ra).toBeLessThan(1e-12);});
 it('resolves a nearly collinear interior optimum without Gram cancellation',()=>{const s=[solvent('a',[1000,0,0]),solvent('b',[1000,0.00001,0]),solvent('c',[0,0,0])];const r=optimize(s,target([500,0.0000025,0]))!;expect(r.ra).toBeLessThan(1e-10);expect(r.fractions[0]).toBeCloseTo(.25,9);expect(r.fractions[1]).toBeCloseTo(.25,9);});
 it('detects infeasibility and rejects malformed bounds',()=>{expect(optimize([solvent('a',[1,0,0],.6),solvent('b',[2,0,0],.6)],target([1,0,0]))).toBeNull();expect(optimize([solvent('a',[1,0,0],0,.2),solvent('b',[2,0,0],0,.2)],target([1,0,0]))).toBeNull();expect(()=>optimize([solvent('a',[1,0,0],.8,.3)],target([1,0,0]))).toThrow();});
 it('matches independent dense-grid checks on 16 deterministic synthetic cases',()=>{
   let seed=321;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
   for(let trial=0;trial<16;trial++){
     const s=Array.from({length:3},(_,i)=>solvent(String(i),[10+random()*10,random()*20,random()*20],trial%2?.05:0,trial%2?.8:1));const t=target([10+random()*10,random()*20,random()*20]);const r=optimize(s,t)!;let grid=Infinity;
     for(let i=0;i<=200;i++)for(let j=0;j<=200-i;j++){const f=[i/200,j/200,1-(i+j)/200];if(f.some((x,k)=>x<s[k].lower-1e-12 || x>s[k].upper+1e-12))continue;let d2=0;for(let k=0;k<3;k++){const x=f.reduce((v,phi,l)=>v+phi*s[l].hsp[k],0)-t.hsp[k];d2+=(k===0?4:1)*x*x;}grid=Math.min(grid,Math.sqrt(d2));}
     expect(r.ra).toBeLessThanOrEqual(grid+1e-9);expect(grid-r.ra).toBeLessThan(.18);expect(r.fractions.reduce((a,b)=>a+b,0)).toBeCloseTo(1,12);
   }
 });
 it('reports bounded progress and returns the same synchronous result',()=>{const solvents=Array.from({length:12},(_,i)=>solvent(String(i),[10+i,2*i,0]));const p={...demo,solvents};const steps=searchSteps(p);let step=steps.next();const updates:number[]=[];while(!step.done){updates.push(step.value.done);step=steps.next();}expect(updates).toEqual([100,200,298]);expect(step.value).toEqual(screen(p));});
 it('counts all sets, excludes records, and deduplicates zero-component optima',()=>{const p={...demo,solvents:[solvent('a',[10,0,0]),solvent('b',[20,0,0]),{...solvent('c',[30,0,0]),enabled:false}],target:target([0,0,0])};const out=screen(p);expect(out.considered).toBe(3);expect(out.feasible).toBe(3);expect(out.unique).toBe(2);expect(out.results[0].ra).toBe(20);});
});
describe('local data & reproducibility',()=>{
 it('round-trips full projects and recalculates identical results',()=>{const out=screen(demo);const p=importProject(exportProject(demo,out));expect(p).toEqual(demo);expect(screen(p)).toEqual(out);});
 it('round-trips metadata CSV with quotes, commas and newlines',()=>{const p=structuredClone(demo);p.solvents[0].notes='A "quoted", multiline\nrecord';const back=importCSV(exportSolvents(p.solvents));expect(back.map(s=>({...s,id:''}))).toEqual(p.solvents.map(s=>({...s,id:'',cas:'',temperature:'',uncertainty:'',hazards:'',hazardSource:''})));});
 it('rejects invalid CSV, units, missing values and duplicate records',()=>{for(const s of ['name,delta_D,delta_P\na,1,2','name,delta_D,delta_P,delta_H\na,1,2,NaN','name,delta_D,delta_P,delta_H\na,1,,2','name,delta_D,delta_P,delta_H,units\na,1,2,3,J','name,delta_D,delta_P,delta_H\na,1,2,3\na,2,3,4','name,delta_D,delta_P,delta_H\n"oops,1,2,3','name,delta_D,delta_P,delta_H\na,1,2,3,4'])expect(()=>importCSV(s)).toThrow();});
 it('validates duplicate CAS, input limits and invalid project versions',()=>{const p=structuredClone(demo);p.solvents[0].cas='same';p.solvents[1].cas='same';expect(()=>validateInputs(p)).toThrow();expect(()=>importProject('{}')).toThrow();expect(()=>importCSV('x'.repeat(2_000_001))).toThrow();});
 it('protects CSV formula cells and exports unrounded numerical values',()=>{for(const s of ['=1+1','  @SUM(A1)','+cmd','-cmd','\t=1'])expect(csvCell(s)).toMatch(/^"'/);const out=screen(demo);expect(parseRows(exportResults(demo,out))).toHaveLength(out.results.length+1);expect(exportResults(demo,out)).toContain(String(out.results[0].ra));});
});
