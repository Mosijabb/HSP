import { APP_VERSION, ALGORITHM_VERSION, validateInputs, type Inputs, type SearchResult, type Solvent } from './core';
export const MAX_BYTES=2_000_000;
export const columns=['name','delta_D','delta_P','delta_H','units','cas','source','license','method','temperature','uncertainty','notes','hazards','hazardSource','lower','upper','enabled'];
function size(text:string) {if(new TextEncoder().encode(text).length>MAX_BYTES) throw Error('File exceeds the 2 MB input limit.');}
export function parseRows(text:string):string[][] {
  size(text); const rows:string[][]=[]; let row:string[]=[],cell='',quoted=false,closed=false;
  text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++) {const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else {quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'){if(cell || closed) throw Error('Unexpected quote in CSV.');quoted=true;}
    else if(c===',' || c==='\n' || c==='\r'){row.push(cell);cell='';closed=false;if(c!==','){if(c==='\r' && text[i+1]==='\n')i++;if(row.some(x=>x!==''))rows.push(row);row=[];}}
    else {if(closed) throw Error('Text after closing CSV quote.');cell+=c;}
  }
  if(quoted)throw Error('Unclosed CSV quote.');row.push(cell);if(row.some(x=>x!==''))rows.push(row);return rows;
}
const number=(text:string,label:string)=>{if(!text.trim())throw Error(`${label}: a number is required.`);const n=Number(text);if(!Number.isFinite(n))throw Error(`${label}: expected a finite number.`);return n;};
export function importCSV(text:string):Solvent[] {
  const rows=parseRows(text);if(rows.length<2)throw Error('CSV needs a header and at least one record.');
  const header=rows[0].map(x=>x.trim()); if(new Set(header).size!==header.length)throw Error('CSV has duplicate column names.');
  for(const field of columns.slice(0,4))if(!header.includes(field))throw Error(`Missing required column: ${field}.`);
  const solvents=rows.slice(1).map((r,i)=>{if(r.length!==header.length)throw Error(`Row ${i+2}: expected ${header.length} columns, got ${r.length}.`);const v=Object.fromEntries(header.map((h,j)=>[h,r[j]]));
    if(v.units && v.units!=='MPa^0.5' && v.units!=='MPa½')throw Error(`Row ${i+2}: units must be MPa^0.5.`);
    if(v.enabled && !['true','false'].includes(v.enabled))throw Error(`Row ${i+2}: enabled must be true or false.`);
    const s:Solvent={id:`csv-${i}`,name:v.name.trim(),hsp:[number(v.delta_D,`Row ${i+2} δD`),number(v.delta_P,`Row ${i+2} δP`),number(v.delta_H,`Row ${i+2} δH`)],enabled:v.enabled!=='false',lower:v.lower?.trim()?number(v.lower,'Lower bound'):0,upper:v.upper?.trim()?number(v.upper,'Upper bound'):1};
    for(const k of ['cas','source','license','method','temperature','uncertainty','notes','hazards','hazardSource'] as const)s[k]=v[k]||'';
    return s;});
  validateInputs({target:{name:'',hsp:[0,0,0],grade:'',source:'',temperature:'',concentration:'',crystallinity:'',molecularWeight:''},solvents:solvents.map(s=>({...s,enabled:true})),maxComponents:1});return solvents;
}
// Prefix risky text cells with an apostrophe. CSV reimport preserves that literal
// apostrophe; use JSON when exact text round-trip fidelity is required.
export function csvCell(v:unknown):string {let s=v===undefined?'':String(v);if(/^[\s\u0000-\u001f]*[=+@-]/.test(s) || /^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
export const csv=(rows:unknown[][])=>rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
export function exportSolvents(solvents:Solvent[]) {return csv([columns,...solvents.map(s=>[s.name,...s.hsp,'MPa^0.5',s.cas,s.source,s.license,s.method,s.temperature,s.uncertainty,s.notes,s.hazards,s.hazardSource,s.lower,s.upper,s.enabled])]);}
export function exportResults(inputs:Inputs,output:SearchResult) {const byId=new Map(inputs.solvents.map(s=>[s.id,s]));return csv([['rank','composition_volume_percent','delta_D','delta_P','delta_H','Ra','RED','sphere_membership','sources','data_licenses','assumptions','sets_considered','feasible_sets'],...output.results.map((r,i)=>[i+1,r.ids.map((id,j)=>r.fractions[j]>0?`${byId.get(id)!.name}: ${r.fractions[j]*100}%`:'').filter(Boolean).join('; '),...r.hsp,r.ra,r.red,r.red===undefined?'unavailable':r.red<1?'inside specified sphere':r.red===1?'on specified sphere':'outside specified sphere',r.ids.filter((_,j)=>r.fractions[j]>0).map(id=>byId.get(id)!.source||'unknown').join('; '),r.ids.filter((_,j)=>r.fractions[j]>0).map(id=>byId.get(id)!.license||'unknown').join('; '),'Ideal volume-fraction mixing; miscibility and mixture hazards unverified',output.considered,output.feasible])]);}
export function exportProject(inputs:Inputs,output:SearchResult|null) {return JSON.stringify({format:'openhsp-project',appVersion:APP_VERSION,algorithmVersion:ALGORITHM_VERSION,units:'MPa^0.5',inputs,results:output},null,2);}
export function importProject(text:string):Inputs {size(text);let p;try{p=JSON.parse(text);}catch{throw Error('Project is not valid JSON.');}if(p.format!=='openhsp-project' || p.appVersion!==APP_VERSION || p.algorithmVersion!==ALGORITHM_VERSION || p.units!=='MPa^0.5')throw Error('Unsupported project format, units or version.');validateInputs(p.inputs);return p.inputs;}
export function download(name:string,content:string,type:string) {const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
