
/* R17: provisional UK commercial-fishery wind suitability, independent of FFI/FDI. */
const WIND_VERSION="wind-seasonal-v1.0-confirmed";
const WIND_LEGACY_VERSION="wind-seasonal-v1";
const WIND_SEASONS=["spring","summer","autumn","winter"];
const WIND_DIRECTIONS=["N","NE","E","SE","S","SW","W","NW"];
const WIND_SPEED_BANDS=["0–2","3–5","6–10","11–15","16–20","21–25","26–30","31+"];
const WIND_DEFAULT_TABLES={
 spring:{direction:[4,2,3,5,9,10,9,6],speed:[5,8,10,9,7,5,3,2]},
 summer:{direction:[7,5,5,7,8,9,9,8],speed:[3,7,10,10,9,7,4,2]},
 autumn:{direction:[4,3,3,5,9,10,9,6],speed:[5,8,10,9,7,5,3,2]},
 winter:{direction:[2,1,2,4,9,10,8,4],speed:[7,9,10,7,5,3,2,1]}
};
function windDefaults(){return {version:WIND_VERSION,enabled:true,mode:"auto",season:"winter",tables:JSON.parse(JSON.stringify(WIND_DEFAULT_TABLES))};}
// Migrate only unchanged R16 winter defaults; keep other user edits and archived scores.
function windUpgrade(p){
 if(!p||!windValid(p))return windDefaults();
 if(p.version===WIND_VERSION)return p;
 const next=JSON.parse(JSON.stringify(p));
 for(const [i,old] of [[0,6],[3,8]])if(next.tables.winter.speed[i]===old)next.tables.winter.speed[i]=WIND_DEFAULT_TABLES.winter.speed[i];
 next.version=WIND_VERSION;return next;
}
function windValid(p){
 return !!p&&(p.version===undefined||p.version===WIND_VERSION||p.version===WIND_LEGACY_VERSION)&&typeof p.enabled==="boolean"&&["auto","manual"].includes(p.mode)&&WIND_SEASONS.includes(p.season)&&!!p.tables&&WIND_SEASONS.every(s=>["direction","speed"].every(k=>Array.isArray(p.tables[s]?.[k])&&p.tables[s][k].length===8&&p.tables[s][k].every(v=>Number.isInteger(v)&&v>=1&&v<=10)));
}
function windSeason(date,t=Date.now()){
 const month=typeof date==="string"&&/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date)?Number(date.slice(5,7)):new Date(t).getMonth()+1;
 return month>=3&&month<=5?"spring":month>=6&&month<=8?"summer":month>=9&&month<=11?"autumn":"winter";
}
function windProfile(ctx,t=Date.now(),p=preferences.windSettings??windDefaults()){
 const season=p.mode==="manual"?p.season:windSeason(ctx?.matchSetup?.matchDate??ctx?.matchDate,t);
 return {season,mode:p.mode,enabled:p.enabled,direction:[...p.tables[season].direction],speed:[...p.tables[season].speed],version:WIND_VERSION};
}
function windProfileValid(p){return !!p&&WIND_SEASONS.includes(p.season)&&["auto","manual"].includes(p.mode)&&typeof p.enabled==="boolean"&&[WIND_VERSION,WIND_LEGACY_VERSION].includes(p.version)&&["speed","direction"].every(k=>Array.isArray(p[k])&&p[k].length===8&&p[k].every(v=>Number.isInteger(v)&&v>=1&&v<=10));}
function windScores(speed,deg,p){
 if(!windProfileValid(p))return {speed:null,direction:null};
 let a=null,b=null;
 if(Number.isFinite(speed)&&speed>=0){const mph=Math.round(speed);a=p.speed[mph<=2?0:mph<=5?1:mph<=10?2:mph<=15?3:mph<=20?4:mph<=25?5:mph<=30?6:7];}
 if(Number.isFinite(deg)){const i=Math.round(((deg%360+360)%360)/22.5)%16,lo=Math.floor(i/2);b=i%2?Math.round((p.direction[lo]+p.direction[(lo+1)%8])/2):p.direction[lo];}
 return {speed:a,direction:b};
}
function windColor(score,enabled=true){return !enabled||score==null?"#999999":score>=8?"#69c37d":score>=6?"#d2b34f":score>=4?"#df9652":"#d36868";}
function windRender(speed,deg,ctx,t){
 const p=windProfile(ctx,t),scores=windScores(speed,deg,p),s=$("wind-speed"),d=$("wind-direction");
 s.textContent=Number.isFinite(speed)&&speed>=0?Math.round(speed)+" mph":"--";
 d.textContent=wxCompass(deg)||"";
 s.style.color=windColor(scores.speed,p.enabled);d.style.color=windColor(scores.direction,p.enabled);
 $("wind-reading").setAttribute("aria-label","Wind "+s.textContent+" "+d.textContent+(p.enabled?", "+p.season+" suitability: speed "+(scores.speed??"unavailable")+", direction "+(scores.direction??"unavailable"):""));
}
let windEditSeason=null,windEditKind="direction";
function windRenderSettings(){
 const p=preferences.windSettings??windDefaults(),profile=windProfile(wxContext()),blocked=storageBusy||loadFailed||startupRecoveryPending;
 if(!WIND_SEASONS.includes(windEditSeason))windEditSeason=profile.season;
 $("wind-enabled").checked=p.enabled;$("wind-season-mode").value=p.mode;
 $("wind-active-season").textContent="Active: "+profile.season;
 $("wind-edit-season").textContent=windEditSeason[0].toUpperCase()+windEditSeason.slice(1);
 $("wind-direction-tab").setAttribute("aria-pressed",String(windEditKind==="direction"));
 $("wind-speed-tab").setAttribute("aria-pressed",String(windEditKind==="speed"));
 $("wind-use-season").hidden=p.mode!=="manual";
 $("wind-use-season").textContent="Use "+windEditSeason+" for match";
 for(const id of ["wind-enabled","wind-season-mode","wind-use-season","wind-reset","wind-season-prev","wind-season-next","wind-direction-tab","wind-speed-tab"])$(id).disabled=blocked;
 const labels=windEditKind==="direction"?WIND_DIRECTIONS:WIND_SPEED_BANDS;
 for(let i=0;i<8;i++){
  const v=p.tables[windEditSeason][windEditKind][i];
  $("wind-label-"+i).textContent=labels[i]+(windEditKind==="speed"?" mph":"");
  const out=$("wind-score-"+i);out.textContent=v;out.style.color=windColor(v);
  const bar=$("wind-bar-"+i);bar.style.width=(v*10)+"%";bar.style.backgroundColor=windColor(v);
  for(const [suffix,delta] of [["minus",-1],["plus",1]]){const b=$("wind-"+suffix+"-"+i);b.disabled=blocked||v+delta<1||v+delta>10;b.setAttribute("aria-label",(delta<0?"Decrease ":"Increase ")+labels[i]+" score");}
 }
}
function windChange(change){const p=JSON.parse(JSON.stringify(preferences.windSettings??windDefaults()));change(p);if(!applyPreferences({...preferences,windSettings:p}))windRenderSettings();}
function windBind(){
 $("wind-enabled").addEventListener("change",()=>windChange(p=>p.enabled=$("wind-enabled").checked));
 $("wind-season-mode").addEventListener("change",()=>windChange(p=>{p.mode=$("wind-season-mode").value;if(p.mode==="manual")p.season=windEditSeason??windProfile(wxContext()).season;}));
 for(const [id,delta] of [["wind-season-prev",-1],["wind-season-next",1]])$(id).addEventListener("click",()=>{windEditSeason=WIND_SEASONS[(WIND_SEASONS.indexOf(windEditSeason)+delta+4)%4];windRenderSettings();});
 $("wind-use-season").addEventListener("click",()=>windChange(p=>p.season=windEditSeason));
 for(const kind of ["direction","speed"])$("wind-"+kind+"-tab").addEventListener("click",()=>{windEditKind=kind;windRenderSettings();});
 for(let i=0;i<8;i++)for(const [suffix,delta] of [["minus",-1],["plus",1]])$("wind-"+suffix+"-"+i).addEventListener("click",()=>windChange(p=>{const a=p.tables[windEditSeason][windEditKind];a[i]=Math.max(1,Math.min(10,a[i]+delta));}));
 $("wind-reset").addEventListener("click",()=>{if(confirm("Restore all four seasons' provisional wind score defaults?"))windChange(p=>{p.tables=windDefaults().tables;p.version=WIND_VERSION;});});
}
