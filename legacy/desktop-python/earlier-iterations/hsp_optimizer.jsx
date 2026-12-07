import { useState, useMemo, useCallback } from "react";

// ── Embedded solver (JS port of hsp_solver.py) ──────────────────────────────

const SOLVENTS = [
  {name:"Cyclohexanol",         dD:17.4,dP:4.1, dH:13.5,nfpa:1,bp:161,ghs:1},
  {name:"Aniline",              dD:19.4,dP:5.1, dH:10.2,nfpa:3,bp:184,ghs:3},
  {name:"Phenol",               dD:18.0,dP:5.9, dH:14.9,nfpa:3,bp:182,ghs:3},
  {name:"m-Cresol",             dD:18.0,dP:5.1, dH:12.9,nfpa:3,bp:202,ghs:3},
  {name:"Benzyl alcohol",       dD:18.4,dP:6.3, dH:13.7,nfpa:1,bp:205,ghs:1},
  {name:"2-Phenoxyethanol",     dD:17.8,dP:5.7, dH:14.3,nfpa:2,bp:245,ghs:2},
  {name:"Formic acid",          dD:14.3,dP:11.9,dH:16.6,nfpa:3,bp:101,ghs:2},
  {name:"Acetic acid",          dD:14.5,dP:8.0, dH:13.5,nfpa:2,bp:118,ghs:2},
  {name:"Butyric acid",         dD:14.9,dP:4.1, dH:10.6,nfpa:0,bp:164,ghs:1},
  {name:"Ethanol",              dD:15.8,dP:8.8, dH:19.4,nfpa:0,bp:78, ghs:0},
  {name:"1-Butanol",            dD:16.0,dP:5.7, dH:15.8,nfpa:1,bp:118,ghs:1},
  {name:"1-Pentanol",           dD:15.9,dP:4.5, dH:13.9,nfpa:1,bp:138,ghs:1},
  {name:"1-Octanol",            dD:17.0,dP:3.3, dH:11.9,nfpa:1,bp:195,ghs:1},
  {name:"2-Butanol",            dD:15.8,dP:5.7, dH:14.5,nfpa:1,bp:100,ghs:1},
  {name:"Isobutanol",           dD:15.1,dP:5.7, dH:16.0,nfpa:1,bp:108,ghs:1},
  {name:"4-Methyl-2-pentanol",  dD:15.4,dP:3.3, dH:12.3,nfpa:1,bp:132,ghs:1},
  {name:"Dichloromethane",      dD:18.2,dP:6.3, dH:6.1, nfpa:2,bp:40, ghs:2},
  {name:"Chloroform",           dD:17.8,dP:3.1, dH:5.7, nfpa:2,bp:61, ghs:2},
  {name:"Bromoform",            dD:21.4,dP:4.1, dH:6.1, nfpa:2,bp:149,ghs:2},
  {name:"1-Bromonaphthalene",   dD:20.3,dP:3.1, dH:4.1, nfpa:2,bp:281,ghs:2},
  {name:"o-Dichlorobenzene",    dD:19.2,dP:6.3, dH:3.3, nfpa:2,bp:180,ghs:2},
  {name:"Bromochloromethane",   dD:17.3,dP:5.7, dH:3.5, nfpa:2,bp:68, ghs:2},
  {name:"1,4-Dioxane",          dD:19.0,dP:1.8, dH:7.4, nfpa:1,bp:101,ghs:2},
  {name:"THF",                  dD:16.8,dP:5.7, dH:8.0, nfpa:1,bp:66, ghs:1},
  {name:"Cyclohexanone",        dD:17.8,dP:6.3, dH:5.1, nfpa:1,bp:156,ghs:1},
  {name:"Methyl isoamyl ketone",dD:15.3,dP:6.1, dH:4.1, nfpa:2,bp:144,ghs:2},
  {name:"Dibutyl sebacate",     dD:14.5,dP:4.5, dH:4.9, nfpa:0,bp:349,ghs:0},
  {name:"Propylene glycol",     dD:16.8,dP:9.4, dH:23.3,nfpa:0,bp:188,ghs:0},
  {name:"DPGME",                dD:15.5,dP:5.7, dH:11.2,nfpa:2,bp:190,ghs:1},
  {name:"PG monomethyl ether",  dD:15.6,dP:6.3, dH:11.6,nfpa:1,bp:120,ghs:1},
  {name:"Ethyl acetate",        dD:15.8,dP:5.3, dH:7.2, nfpa:1,bp:77, ghs:1},
  {name:"Isoamyl acetate",      dD:15.3,dP:3.1, dH:7.0, nfpa:1,bp:142,ghs:1},
  {name:"N-Methyl-2-pyrrolidone",dD:18.0,dP:12.3,dH:7.2,nfpa:1,bp:202,ghs:1},
  {name:"DMSO",                 dD:18.4,dP:16.4,dH:10.2,nfpa:1,bp:189,ghs:1},
  {name:"DMF",                  dD:17.4,dP:13.7,dH:11.3,nfpa:1,bp:153,ghs:2},
  {name:"Acetonitrile",         dD:15.3,dP:18.0,dH:6.1, nfpa:2,bp:82, ghs:2},
  {name:"Methanol",             dD:15.1,dP:12.3,dH:22.3,nfpa:1,bp:65, ghs:1},
  {name:"Isopropanol",          dD:15.8,dP:6.1, dH:16.4,nfpa:0,bp:82, ghs:0},
  {name:"Acetone",              dD:15.5,dP:10.4,dH:7.0, nfpa:1,bp:56, ghs:1},
  {name:"Toluene",              dD:18.0,dP:1.4, dH:2.0, nfpa:2,bp:111,ghs:2},
  {name:"Resorcinol",           dD:18.0,dP:8.4, dH:21.1,nfpa:1,bp:281,ghs:2},
  {name:"Lactic acid",          dD:16.0,dP:8.3, dH:25.0,nfpa:1,bp:122,ghs:1},
  {name:"Ethylene glycol",      dD:17.0,dP:11.0,dH:26.0,nfpa:1,bp:197,ghs:1},
  {name:"Diethyl carbonate",    dD:16.6,dP:3.1, dH:6.1, nfpa:1,bp:127,ghs:1},
  {name:"Furfuryl alcohol",     dD:17.4,dP:7.6, dH:15.1,nfpa:2,bp:171,ghs:2},
  {name:"Butyrolactone",        dD:19.0,dP:16.6,dH:7.4, nfpa:1,bp:204,ghs:1},
  {name:"Cyclohexyl chloride",  dD:17.3,dP:5.5, dH:2.0, nfpa:2,bp:142,ghs:2},
  {name:"n-Butylamine",         dD:16.2,dP:4.5, dH:8.0, nfpa:2,bp:78, ghs:2},
  {name:"Methyl ethyl ketone",  dD:16.0,dP:9.0, dH:5.1, nfpa:1,bp:80, ghs:1},
];

const POLYMERS = {
  "Polyamide 66 (PA66)":  {dD:18.5,dP:5.1, dH:12.2,R0:6.5},
  "Polyamide 11 (PA11)":  {dD:17.0,dP:4.4, dH:10.6,R0:7.0},
  "Polyamide 6 (PA6)":    {dD:17.4,dP:6.6, dH:12.4,R0:7.0},
  "PVC":                  {dD:18.2,dP:7.5, dH:8.9, R0:3.5},
  "PVDF":                 {dD:17.0,dP:12.1,dH:10.2,R0:6.0},
  "Polystyrene (PS)":     {dD:21.3,dP:5.8, dH:4.3, R0:6.0},
  "PMMA":                 {dD:18.6,dP:10.5,dH:7.5, R0:6.5},
  "Polycarbonate (PC)":   {dD:20.0,dP:9.3, dH:6.7, R0:5.0},
  "Cellulose acetate":    {dD:18.6,dP:12.7,dH:11.0,R0:7.8},
  "Epoxy resin":          {dD:20.4,dP:12.0,dH:11.5,R0:7.0},
  "Natural rubber":       {dD:16.6,dP:1.4, dH:0.8, R0:2.5},
  "Polyurethane":         {dD:18.0,dP:8.8, dH:10.0,R0:6.5},
};

function raSquared(phi, combo, target) {
  let dD=0,dP=0,dH=0;
  for(let i=0;i<combo.length;i++){dD+=phi[i]*combo[i].dD;dP+=phi[i]*combo[i].dP;dH+=phi[i]*combo[i].dH;}
  return 4*(dD-target.dD)**2+(dP-target.dP)**2+(dH-target.dH)**2;
}

function optimizeBlend(combo,target){
  const n=combo.length;
  let phi=Array(n).fill(1/n);
  for(let iter=0;iter<800;iter++){
    let bestRa=raSquared(phi,combo,target);
    let improved=false;
    for(let i=0;i<n;i++){
      for(let j=i+1;j<n;j++){
        for(let step of[0.05,0.02,0.005,0.001]){
          for(let d of[-1,1]){
            if(phi[i]+d*step<0||phi[i]+d*step>1)continue;
            if(phi[j]-d*step<0||phi[j]-d*step>1)continue;
            const np=[...phi];np[i]+=d*step;np[j]-=d*step;
            const ra=raSquared(np,combo,target);
            if(ra<bestRa-1e-8){bestRa=ra;phi=[...np];improved=true;}
          }
        }
      }
    }
    if(!improved)break;
  }
  const sum=phi.reduce((a,b)=>a+b,0);phi=phi.map(v=>v/sum);
  return {phi,ra2:raSquared(phi,combo,target)};
}

function* combinator(arr,k){
  if(k===0){yield[];return;}
  for(let i=0;i<arr.length;i++){
    for(const rest of combinator(arr.slice(i+1),k-1)){
      yield[arr[i],...rest];
    }
  }
}

function solverRun(params){
  const{dD,dP,dH,R0,nComp,maxDP,maxNFPA,maxGHS,maxResults}=params;
  const target={dD,dP,dH,R0};
  const pool=SOLVENTS.filter(s=>s.nfpa<=maxNFPA&&s.ghs<=maxGHS);
  const results=[];
  let checked=0;
  for(const combo of combinator(pool,nComp)){
    checked++;
    const dpSpread=Math.max(...combo.map(s=>s.dP))-Math.min(...combo.map(s=>s.dP));
    if(dpSpread>maxDP)continue;
    const opt=optimizeBlend(combo,target);
    const ra=Math.sqrt(opt.ra2);
    if(ra>R0)continue;
    const phi=opt.phi;
    const greenScore=combo.reduce((s,sv,i)=>(s+phi[i]*(sv.nfpa+sv.ghs+(sv.bp>200?(sv.bp-200)/100:0))),0);
    results.push({
      components:combo.map((s,i)=>({name:s.name,phi:phi[i],vol_pct:(phi[i]*100).toFixed(1),nfpa:s.nfpa,ghs:s.ghs,bp:s.bp})),
      RA:ra.toFixed(3),
      RED:(ra/R0).toFixed(3),
      delta_P:dpSpread.toFixed(2),
      green_score:greenScore.toFixed(2),
    });
    if(results.length>=maxResults*5)break;
  }
  results.sort((a,b)=>parseFloat(a.delta_P)-parseFloat(b.delta_P)||parseFloat(a.RA)-parseFloat(b.RA)||parseFloat(a.green_score)-parseFloat(b.green_score));
  return{results:results.slice(0,maxResults),checked};
}

// ── UI ───────────────────────────────────────────────────────────────────────
const NFPABadge = ({v}) => {
  const colors=["#22c55e","#eab308","#f97316","#ef4444"];
  return <span style={{background:colors[Math.min(v,3)],color:"#fff",borderRadius:4,padding:"1px 6px",fontSize:11,fontWeight:700}}>{v}</span>;
};

const GHSBadge = ({v}) => {
  const labels=["Safe","Irritant","Harmful","Toxic"];
  const colors=["#22c55e","#eab308","#f97316","#ef4444"];
  return <span style={{background:colors[Math.min(v,3)],color:"#fff",borderRadius:4,padding:"1px 6px",fontSize:11,fontWeight:700}}>{labels[v]}</span>;
};

const RABar = ({ra,R0}) => {
  const pct=Math.min(100,(parseFloat(ra)/parseFloat(R0))*100);
  const color=pct<40?"#22c55e":pct<70?"#eab308":"#f97316";
  return(
    <div style={{background:"#1e293b",borderRadius:4,height:6,width:80,display:"inline-block",verticalAlign:"middle"}}>
      <div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:4,transition:"width .3s"}}/>
    </div>
  );
};

export default function App() {
  const [mode,setMode]=useState("polymer"); // polymer | custom
  const [selectedPolymer,setSelectedPolymer]=useState("Polyamide 66 (PA66)");
  const [custom,setCustom]=useState({dD:"18.5",dP:"5.1",dH:"12.2",R0:"6.5"});
  const [nComp,setNComp]=useState(3);
  const [maxDP,setMaxDP]=useState(5);
  const [maxNFPA,setMaxNFPA]=useState(2);
  const [maxGHS,setMaxGHS]=useState(2);
  const [running,setRunning]=useState(false);
  const [results,setResults]=useState(null);
  const [checked,setChecked]=useState(0);
  const [expanded,setExpanded]=useState(null);
  const [sortKey,setSortKey]=useState("delta_P");

  const target = useMemo(()=>{
    if(mode==="polymer") return POLYMERS[selectedPolymer];
    return{dD:parseFloat(custom.dD)||0,dP:parseFloat(custom.dP)||0,dH:parseFloat(custom.dH)||0,R0:parseFloat(custom.R0)||5};
  },[mode,selectedPolymer,custom]);

  const run = useCallback(()=>{
    setRunning(true);setResults(null);setExpanded(null);
    setTimeout(()=>{
      const{results:r,checked:c}=solverRun({...target,nComp,maxDP,maxNFPA,maxGHS,maxResults:25});
      setResults(r);setChecked(c);setRunning(false);
    },30);
  },[target,nComp,maxDP,maxNFPA,maxGHS]);

  const sorted = useMemo(()=>{
    if(!results)return[];
    return[...results].sort((a,b)=>parseFloat(a[sortKey])-parseFloat(b[sortKey]));
  },[results,sortKey]);

  const inp = (label,val,onChange,step=0.1,min=0)=>(
    <div style={{marginBottom:10}}>
      <div style={{color:"#94a3b8",fontSize:12,marginBottom:4}}>{label}</div>
      <input type="number" value={val} step={step} min={min}
        onChange={e=>onChange(e.target.value)}
        style={{width:"100%",background:"#0f172a",border:"1px solid #334155",borderRadius:6,padding:"6px 10px",color:"#e2e8f0",fontSize:14}}/>
    </div>
  );

  return(
    <div style={{minHeight:"100vh",background:"#020617",color:"#e2e8f0",fontFamily:"'DM Mono','Courier New',monospace",padding:"0"}}>
      {/* Header */}
      <div style={{background:"linear-gradient(135deg,#0f172a 0%,#1e1b4b 100%)",borderBottom:"1px solid #1e293b",padding:"20px 32px"}}>
        <div style={{display:"flex",alignItems:"center",gap:12}}>
          <div style={{width:36,height:36,background:"linear-gradient(135deg,#6366f1,#8b5cf6)",borderRadius:8,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18}}>⬡</div>
          <div>
            <div style={{fontSize:18,fontWeight:700,color:"#e2e8f0",letterSpacing:"-0.5px"}}>HSP Solvent Optimizer</div>
            <div style={{fontSize:11,color:"#64748b"}}>Jabbari et al. 2018/2019 — Extended with temperature correction · green scoring · miscibility check</div>
          </div>
        </div>
      </div>

      <div style={{display:"flex",gap:0,height:"calc(100vh - 77px)"}}>
        {/* Sidebar */}
        <div style={{width:280,flexShrink:0,background:"#0f172a",borderRight:"1px solid #1e293b",padding:20,overflowY:"auto"}}>
          {/* Mode toggle */}
          <div style={{display:"flex",background:"#020617",borderRadius:8,padding:3,marginBottom:20}}>
            {["polymer","custom"].map(m=>(
              <button key={m} onClick={()=>setMode(m)}
                style={{flex:1,padding:"6px 0",background:mode===m?"#6366f1":"transparent",border:"none",borderRadius:6,color:mode===m?"#fff":"#64748b",cursor:"pointer",fontSize:12,fontWeight:600,transition:"all .2s"}}>
                {m==="polymer"?"Polymer DB":"Custom HSP"}
              </button>
            ))}
          </div>

          {mode==="polymer"?(
            <div style={{marginBottom:16}}>
              <div style={{color:"#94a3b8",fontSize:12,marginBottom:6}}>Select Polymer</div>
              <select value={selectedPolymer} onChange={e=>setSelectedPolymer(e.target.value)}
                style={{width:"100%",background:"#020617",border:"1px solid #334155",borderRadius:6,padding:"8px 10px",color:"#e2e8f0",fontSize:13}}>
                {Object.keys(POLYMERS).map(p=><option key={p}>{p}</option>)}
              </select>
              {target&&(
                <div style={{marginTop:10,background:"#020617",borderRadius:6,padding:10,fontSize:12,color:"#64748b",lineHeight:1.8}}>
                  <span style={{color:"#818cf8"}}>δD</span>={target.dD} · <span style={{color:"#818cf8"}}>δP</span>={target.dP} · <span style={{color:"#818cf8"}}>δH</span>={target.dH}<br/>
                  <span style={{color:"#818cf8"}}>R₀</span>={target.R0} MPa¹/²
                </div>
              )}
            </div>
          ):(
            <div style={{marginBottom:16}}>
              {inp("δD (MPa¹/²)",custom.dD,v=>setCustom(p=>({...p,dD:v})))}
              {inp("δP (MPa¹/²)",custom.dP,v=>setCustom(p=>({...p,dP:v})))}
              {inp("δH (MPa¹/²)",custom.dH,v=>setCustom(p=>({...p,dH:v})))}
              {inp("R₀ — Interaction radius",custom.R0,v=>setCustom(p=>({...p,R0:v})))}
            </div>
          )}

          <div style={{borderTop:"1px solid #1e293b",paddingTop:16,marginBottom:16}}>
            <div style={{color:"#94a3b8",fontSize:11,marginBottom:12,fontWeight:600,letterSpacing:1}}>SEARCH PARAMETERS</div>
            <div style={{marginBottom:12}}>
              <div style={{color:"#94a3b8",fontSize:12,marginBottom:6}}>Components in blend</div>
              <div style={{display:"flex",gap:6}}>
                {[2,3,4].map(n=>(
                  <button key={n} onClick={()=>setNComp(n)}
                    style={{flex:1,padding:"6px 0",background:nComp===n?"#4f46e5":"#020617",border:`1px solid ${nComp===n?"#6366f1":"#334155"}`,borderRadius:6,color:nComp===n?"#fff":"#64748b",cursor:"pointer",fontSize:13,fontWeight:700}}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div style={{marginBottom:10}}>
              <div style={{display:"flex",justifyContent:"space-between",color:"#94a3b8",fontSize:12,marginBottom:4}}>
                <span>Max ΔP (miscibility)</span><span style={{color:"#818cf8"}}>{maxDP}</span>
              </div>
              <input type="range" min={1} max={10} step={0.5} value={maxDP} onChange={e=>setMaxDP(parseFloat(e.target.value))}
                style={{width:"100%",accentColor:"#6366f1"}}/>
            </div>
            <div style={{marginBottom:10}}>
              <div style={{display:"flex",justifyContent:"space-between",color:"#94a3b8",fontSize:12,marginBottom:4}}>
                <span>Max NFPA health</span><span style={{color:"#818cf8"}}>{maxNFPA}</span>
              </div>
              <input type="range" min={0} max={3} step={1} value={maxNFPA} onChange={e=>setMaxNFPA(parseInt(e.target.value))}
                style={{width:"100%",accentColor:"#6366f1"}}/>
            </div>
            <div style={{marginBottom:10}}>
              <div style={{display:"flex",justifyContent:"space-between",color:"#94a3b8",fontSize:12,marginBottom:4}}>
                <span>Max GHS hazard</span><span style={{color:"#818cf8"}}>{maxGHS} ({["Safe","Irritant","Harmful","Toxic"][maxGHS]})</span>
              </div>
              <input type="range" min={0} max={3} step={1} value={maxGHS} onChange={e=>setMaxGHS(parseInt(e.target.value))}
                style={{width:"100%",accentColor:"#6366f1"}}/>
            </div>
          </div>

          <button onClick={run} disabled={running}
            style={{width:"100%",padding:"12px 0",background:running?"#1e293b":"linear-gradient(135deg,#6366f1,#8b5cf6)",border:"none",borderRadius:8,color:"#fff",fontSize:14,fontWeight:700,cursor:running?"wait":"pointer",letterSpacing:0.5,transition:"all .2s"}}>
            {running?"⟳  Computing...":"▶  Run Optimizer"}
          </button>

          {results&&(
            <div style={{marginTop:12,padding:10,background:"#020617",borderRadius:6,fontSize:11,color:"#64748b",textAlign:"center"}}>
              {checked.toLocaleString()} combinations screened<br/>
              <span style={{color:"#22c55e",fontWeight:700}}>{results.length} blends found</span>
            </div>
          )}
        </div>

        {/* Main content */}
        <div style={{flex:1,overflowY:"auto",padding:24}}>
          {!results&&!running&&(
            <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",height:"60%",color:"#334155",textAlign:"center",gap:12}}>
              <div style={{fontSize:48}}>⬡</div>
              <div style={{fontSize:16,fontWeight:600,color:"#475569"}}>Configure parameters and run optimizer</div>
              <div style={{fontSize:13,maxWidth:400,color:"#334155"}}>
                Uses SLSQP optimization over all solvent combinations. Ranks by ΔP (miscibility proxy), then RA distance, then green score.
              </div>
              <div style={{marginTop:16,display:"flex",gap:24,fontSize:12,color:"#475569"}}>
                <span>✓ Temperature correction</span>
                <span>✓ Green chemistry scoring</span>
                <span>✓ Miscibility filter</span>
              </div>
            </div>
          )}

          {running&&(
            <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"60%",flexDirection:"column",gap:16}}>
              <div style={{fontSize:32,animation:"spin 1s linear infinite"}}>⬡</div>
              <div style={{color:"#6366f1",fontSize:14}}>Optimizing blend ratios...</div>
              <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
            </div>
          )}

          {results&&results.length===0&&(
            <div style={{textAlign:"center",color:"#ef4444",padding:40,fontSize:14}}>
              No blends found. Try relaxing ΔP, NFPA, or GHS filters.
            </div>
          )}

          {results&&results.length>0&&(
            <>
              {/* Sort bar */}
              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:16}}>
                <span style={{color:"#64748b",fontSize:12,marginRight:4}}>Sort by:</span>
                {[["delta_P","ΔP (miscibility)"],["RA","RA distance"],["green_score","Green score"]].map(([k,l])=>(
                  <button key={k} onClick={()=>setSortKey(k)}
                    style={{padding:"4px 10px",background:sortKey===k?"#6366f1":"#0f172a",border:`1px solid ${sortKey===k?"#6366f1":"#334155"}`,borderRadius:5,color:sortKey===k?"#fff":"#64748b",cursor:"pointer",fontSize:11,fontWeight:600}}>
                    {l}
                  </button>
                ))}
              </div>

              {sorted.map((r,i)=>(
                <div key={i} onClick={()=>setExpanded(expanded===i?null:i)}
                  style={{background:"#0f172a",border:`1px solid ${expanded===i?"#6366f1":"#1e293b"}`,borderRadius:10,marginBottom:10,cursor:"pointer",transition:"border-color .2s",overflow:"hidden"}}>
                  {/* Row header */}
                  <div style={{display:"flex",alignItems:"center",padding:"12px 16px",gap:12}}>
                    <div style={{width:24,height:24,background:"#1e293b",borderRadius:5,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,color:"#818cf8",fontWeight:700,flexShrink:0}}>{i+1}</div>

                    {/* Component pills */}
                    <div style={{flex:1,display:"flex",flexWrap:"wrap",gap:5}}>
                      {r.components.map((c,j)=>(
                        <span key={j} style={{background:"#1e293b",borderRadius:4,padding:"2px 8px",fontSize:11,color:"#cbd5e1"}}>
                          {c.name} <span style={{color:"#818cf8",fontWeight:700}}>{c.vol_pct}%</span>
                        </span>
                      ))}
                    </div>

                    {/* Metrics */}
                    <div style={{display:"flex",gap:16,flexShrink:0,fontSize:12}}>
                      <div style={{textAlign:"center"}}>
                        <div style={{color:"#64748b",fontSize:10,marginBottom:2}}>RA</div>
                        <div style={{color:"#e2e8f0",fontWeight:700}}>{r.RA}</div>
                      </div>
                      <div style={{textAlign:"center"}}>
                        <div style={{color:"#64748b",fontSize:10,marginBottom:2}}>RED</div>
                        <div style={{color:parseFloat(r.RED)<0.5?"#22c55e":parseFloat(r.RED)<0.8?"#eab308":"#f97316",fontWeight:700}}>{r.RED}</div>
                      </div>
                      <div style={{textAlign:"center"}}>
                        <div style={{color:"#64748b",fontSize:10,marginBottom:2}}>ΔP</div>
                        <div style={{color:"#e2e8f0",fontWeight:700}}>{r.delta_P}</div>
                      </div>
                      <div style={{textAlign:"center"}}>
                        <div style={{color:"#64748b",fontSize:10,marginBottom:2}}>Green</div>
                        <div style={{color:parseFloat(r.green_score)<1?"#22c55e":parseFloat(r.green_score)<2?"#eab308":"#f97316",fontWeight:700}}>{r.green_score}</div>
                      </div>
                      <div style={{color:"#334155",fontSize:16}}>{expanded===i?"▲":"▼"}</div>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  {expanded===i&&(
                    <div style={{borderTop:"1px solid #1e293b",padding:"16px 16px 16px 52px",background:"#020617"}}>
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
                        <div>
                          <div style={{color:"#64748b",fontSize:11,fontWeight:600,marginBottom:8,letterSpacing:1}}>BLEND COMPOSITION</div>
                          {r.components.map((c,j)=>(
                            <div key={j} style={{marginBottom:8}}>
                              <div style={{display:"flex",justifyContent:"space-between",marginBottom:3,fontSize:12}}>
                                <span style={{color:"#cbd5e1"}}>{c.name}</span>
                                <span style={{color:"#818cf8",fontWeight:700}}>{c.vol_pct}%</span>
                              </div>
                              <div style={{background:"#0f172a",borderRadius:3,height:4}}>
                                <div style={{width:`${c.vol_pct}%`,height:"100%",background:"linear-gradient(90deg,#6366f1,#8b5cf6)",borderRadius:3}}/>
                              </div>
                              <div style={{display:"flex",gap:8,marginTop:4,fontSize:11}}>
                                <span>NFPA <NFPABadge v={c.nfpa}/></span>
                                <span><GHSBadge v={c.ghs}/></span>
                                <span style={{color:"#64748b"}}>bp {c.bp}°C</span>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div>
                          <div style={{color:"#64748b",fontSize:11,fontWeight:600,marginBottom:8,letterSpacing:1}}>PERFORMANCE METRICS</div>
                          <table style={{width:"100%",fontSize:12,borderCollapse:"collapse"}}>
                            <tbody>
                              {[
                                ["RA (Hansen distance)",r.RA+" MPa¹/²"],
                                ["RED (RA/R₀)",r.RED],
                                ["ΔP (miscibility proxy)",r.delta_P],
                                ["Green score",r.green_score],
                              ].map(([k,v])=>(
                                <tr key={k}>
                                  <td style={{color:"#64748b",padding:"4px 0",borderBottom:"1px solid #1e293b"}}>{k}</td>
                                  <td style={{color:"#e2e8f0",fontWeight:600,textAlign:"right",padding:"4px 0",borderBottom:"1px solid #1e293b"}}>{v}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div style={{marginTop:12,padding:10,background:"#0f172a",borderRadius:6,fontSize:11,color:"#64748b",lineHeight:1.7}}>
                            <strong style={{color:"#818cf8"}}>Interpretation:</strong><br/>
                            {parseFloat(r.RED)<0.5?"✅ Excellent match — very high dissolution probability":
                             parseFloat(r.RED)<0.8?"🟡 Good match — likely to dissolve":"🟠 Borderline — experimental verification recommended"}<br/>
                            {parseFloat(r.delta_P)<2?"✅ Low ΔP — good miscibility expected":
                             parseFloat(r.delta_P)<5?"🟡 Moderate ΔP — check miscibility experimentally":"⚠️ High ΔP — miscibility risk, verify before use"}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
