import type {Inputs} from './core';
export const demo:Inputs={target:{name:'Demonstration target',hsp:[17,8,9],grade:'Fictional material',source:'Synthetic example, not paper-reported data',temperature:'',concentration:'',crystallinity:'',molecularWeight:''},maxComponents:3,solvents:[
  {name:'Demo A · dispersion-rich',hsp:[18,3,4]},
  {name:'Demo B · polar-rich',hsp:[16,15,6]},
  {name:'Demo C · hydrogen-rich',hsp:[16,7,18]},
  {name:'Demo D · balanced',hsp:[17.5,9,8]},
  {name:'Demo E · low-polarity',hsp:[15,2,3]},
  {name:'Demo F · high-cohesion',hsp:[20,12,14]}
].map((s,i)=>({...s,id:`demo-${i}`,hsp:s.hsp as [number,number,number],enabled:true,lower:0,upper:1,source:'OpenHSP Lab fictional demonstration',license:'CC0-1.0',method:'Invented for software demonstration',notes:'Fictional substance. No chemical recommendation.'}))};
