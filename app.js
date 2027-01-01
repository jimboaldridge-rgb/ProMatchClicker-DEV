const STORAGE_KEY = "ProMatchClicker_DEV_v1";
const MATCH_DURATION = 5 * 60 * 60 * 1000;

const $ = id => document.getElementById(id);

const DEFAULT_PREDICTION=[20,20,10,20,30];
function validPrediction(p){return Array.isArray(p)&&p.length===5&&p.every(v=>Number.isInteger(v)&&v>=0&&v<=100)&&p.reduce((a,b)=>a+b,0)===100;}
function predictionProfile(m){return m.predictionProfile??(m.endTime===null?preferences.predictionProfile:DEFAULT_PREDICTION)??DEFAULT_PREDICTION;}
function predictWeight(m,now,profile){if(m.startTime===null)return {weight:null,expected:0};const elapsed=Math.max(0,(m.endTime??now)-m.startTime),progress=Math.min(5,5*elapsed/m.duration),expected=profile.reduce((a,v,i)=>a+v*Math.max(0,Math.min(1,progress-i)),0),weight=totalWeight(m.carp)+totalWeight(m.silver);return {expected,weight:m.endTime!==null||progress>=5?weight:elapsed<900000||expected<=0?null:weight*100/expected};}
function predictionCSV(m){if(m.startTime===null)return Array(7).fill("");const p=predictionProfile(m),x=predictWeight(m,Date.now(),p);return [...p,Number(x.expected.toFixed(2)),x.weight===null?"":Number(x.weight.toFixed(2))];}
function predictionInputs(){return Array.from({length:5},(_,i)=>{const v=$("prediction-"+i).value;return v.trim()===""?NaN:Number(v);});}
function predictionStatus(){const p=predictionInputs(),sum=p.reduce((a,b)=>a+b,0);$("prediction-total").textContent=Number.isFinite(sum)?"Total: "+sum+"%":"Enter all five percentages";$("prediction-save").disabled=!validPrediction(p)||storageBusy||loadFailed||startupRecoveryPending;}
function renderPredictionSettings(){const p=preferences.predictionProfile??DEFAULT_PREDICTION;p.forEach((v,i)=>{$("prediction-"+i).value=v;});predictionStatus();}
function savePrediction(p){if(!validPrediction(p))return;const previous=state.predictionProfile;if(matchActive())state.predictionProfile=[...p];if(!applyPreferences({...preferences,predictionProfile:[...p]},"predictionProfile")){if(previous===undefined)delete state.predictionProfile;else state.predictionProfile=previous;renderPredictionSettings();}else $("prediction-total").textContent="Total: 100% — saved";}
const ALERT_DEFAULTS={enabled:true,rain:true,wind:true,lead:10,interval:5,windChange:10,pressure:true,pressure15:1,pressure30:2,pressure60:3};
function validAlertPrefs(p){return !!p&&["enabled","rain","wind"].every(k=>typeof p[k]==="boolean")&&[5,10,15,30].includes(p.lead)&&[5,10,15].includes(p.interval)&&[5,10,15,20].includes(p.windChange)&&(p.pressure===undefined||typeof p.pressure==='boolean')&&['pressure15','pressure30','pressure60'].every(k=>p[k]===undefined||Number.isFinite(p[k])&&p[k]>=0.5&&p[k]<=10&&Number.isInteger(p[k]*2));}
function alertPrefs(){return {...ALERT_DEFAULTS,...preferences.weatherAlerts};}
function validAlertLog(v){return Array.isArray(v)&&v.length<=500&&v.every(x=>x&&validTime(x.at)&&validTime(x.target)&&["rain-start","rain-stop","wind-up","wind-down","pressure-up","pressure-down"].includes(x.kind)&&typeof x.message==="string"&&x.message.length<=300);}
function forecastAlerts(d,now,p){const t=d?.minutely_15?.time,r=d?.minutely_15?.precipitation,w=d?.minutely_15?.wind_speed_10m;if(!Array.isArray(t))return [];const i=t.findIndex((v,j)=>v*1000<=now&&(j===t.length-1||t[j+1]*1000>now));if(i<0||now-t[i]*1000>=900000)return [];const out=[];for(let j=i+1;j<t.length&&t[j]*1000<=now+p.lead*60000;j++){const target=t[j]*1000,mins=Math.max(1,Math.ceil((target-now)/60000));if(p.rain&&Number.isFinite(r?.[i])&&Number.isFinite(r?.[j])&&(r[i]>=0.1)!==(r[j]>=0.1)){const wet=r[j]>=0.1;out.push({kind:wet?"rain-start":"rain-stop",target,message:(wet?"Rain approaching":"Rain clearing")+" — forecast change in about "+mins+" min."});}if(p.wind&&Number.isFinite(w?.[i])&&Number.isFinite(w?.[j])&&Math.abs(w[j]-w[i])>=p.windChange)out.push({kind:w[j]>w[i]?"wind-up":"wind-down",target,message:"Wind forecast: "+Math.round(w[i])+" to "+Math.round(w[j])+" mph in about "+mins+" min."});}if(p.pressure){const pressure=d.minutely_15.pressure_msl;for(const mins of [15,30,60]){const j=i+mins/15;if(!Number.isFinite(pressure?.[i])||!Number.isFinite(pressure?.[j])||t[j]-t[i]!==mins*60)continue;const delta=pressure[j]-pressure[i];if(Math.abs(delta)+1e-8>=p["pressure"+mins])out.push({kind:delta>0?"pressure-up":"pressure-down",target:t[j]*1000,message:"Pressure "+(delta>0?"rise":"fall")+" forecast: "+pressure[i].toFixed(1)+" to "+pressure[j].toFixed(1)+" hPa ("+Math.abs(delta).toFixed(1)+" hPa over "+mins+" min)."});}}return out.filter((x,i)=>out.findIndex(y=>y.kind===x.kind)===i);}
let alertMatch=null,alertLast=0,alertBusy=false;
async function checkWeatherAlerts(){const p=alertPrefs(),m=state,now=Date.now(),box=$("weather-alert-banner");if(!matchActive()||!p.enabled){box.hidden=true;return;}if(alertMatch!==m.startTime){alertMatch=m.startTime;alertLast=0;box.hidden=true;}if(alertBusy||now-alertLast<p.interval*60000||storageBusy||loadFailed||startupRecoveryPending||!wxCoords(m.weather?.coords))return;alertLast=now;alertBusy=true;try{const c=m.weather.coords,q=new URLSearchParams({latitude:String(c.lat),longitude:String(c.lon),minutely_15:"precipitation,wind_speed_10m,pressure_msl",wind_speed_unit:"mph",timezone:"GMT",timeformat:"unixtime",forecast_days:"1",forecast_minutely_15:"12",past_minutely_15:"2"});const d=await wxJSON("https://api.open-meteo.com/v1/forecast?"+q);if(state!==m||!matchActive()||!alertPrefs().enabled||storageBusy)return;const at=Date.now(),old=m.weatherAlerts??[],fresh=forecastAlerts(d,at,alertPrefs()).filter(x=>!old.some(y=>y.kind===x.kind&&Math.abs(y.target-x.target)<=1800000));if(!fresh.length)return;const entries=fresh.slice(0,Math.max(0,500-old.length)).map(x=>({...x,at}));if(!entries.length)return;m.weatherAlerts=[...old,...entries];if(!saveState()){m.weatherAlerts=old;return;}$("weather-alert-text").textContent=entries.map(x=>x.message).join(" • ");box.hidden=false;}catch(e){console.log("Weather alert forecast unavailable",e);}finally{alertBusy=false;}}
function renderAlertPrefs(){const p=alertPrefs();for(const k of ["enabled","rain","wind","pressure"])$("alert-"+k).checked=p[k];for(const k of ["lead","interval","windChange","pressure15","pressure30","pressure60"])$("alert-"+k).value=String(p[k]);}
function bindAlertPrefs(){for(const k of ["enabled","rain","wind","pressure","lead","interval","windChange","pressure15","pressure30","pressure60"])$("alert-"+k).addEventListener("change",()=>{const v=$("alert-"+k),p={...alertPrefs(),[k]:v.type==="checkbox"?v.checked:Number(v.value)};if(!applyPreferences({...preferences,weatherAlerts:p}))renderAlertPrefs();else alertLast=0;});$("weather-alert-banner").addEventListener("click",()=>{$("weather-alert-banner").hidden=true;});setInterval(checkWeatherAlerts,15000);}
function alertCSV(m){return csvText(JSON.stringify(m.weatherAlerts??[]));}
const FACTORY_PREFS=Object.freeze({carpOz:32,silverOz:2,ffiCold:7,ffiWarm:10,ffiLow:7,ffiHigh:30,fdiLow:1000,fdiMidLow:1010,fdiMidHigh:1020,fdiHigh:1030,manualPressure:false,weatherModel:"ukmo_seamless",weatherMode:"forecast",netWarningEnabled:true,netWarningPct:80,carpNetCount:3,silverNetCount:3,undoConfirmation:"first",windSettings:windDefaults(),customHookBaits:[],customFeedBaits:[],biteTimeActions:5,personalReels:[],rodSetup:{float:null,feeder:null,pole:null},buttonVisibility:{},predictionProfile:[20,20,10,20,30],weatherAlerts:{...ALERT_DEFAULTS}});
let preferences={...FACTORY_PREFS};
function validBiteTimeActions(n){return Number.isInteger(n)&&n>=2&&n<=100;}
function validPersonalReels(list){
    return Array.isArray(list)&&list.every(r=>r&&typeof r.name==="string"&&r.name.trim()===r.name&&r.name.length>0&&r.name.length<=120&&Number.isFinite(r.cm)&&r.cm>0&&Number.isSafeInteger(Math.round(r.cm*10))&&Math.abs(r.cm*10-Math.round(r.cm*10))<1e-7)&&new Set(list.map(r=>r.name.toLowerCase())).size===list.length;
}
function personalReelCandidate(list,index,name,raw){
    name=name.trim();if(!/^\d+(?:\.\d)?$/.test(raw.trim()))return null;
    const next=list.slice(),entry={name,cm:Number(raw)};
    if(index===null)next.push(entry);else if(Number.isInteger(index)&&index>=0&&index<next.length)next[index]=entry;else return null;
    return validPersonalReels(next)?next:null;
}
function rodDistance(leader,turns,cm){return Math.round((leader-turns*cm/100)*100)/100;}
function rodKind(method){const m=String(method??"").trim().toLowerCase();return m.includes("pole")?"pole":m.includes("waggler")||m.includes("float")?"float":m.includes("feeder")||m==="bomb"?"feeder":null;}
function validRodSetup(p){return !!p&&typeof p==="object"&&["float","feeder","pole"].every(k=>{const v=p[k];if(v===null)return true;if(!v||typeof v!=="object")return false;if(k==="pole")return Number.isInteger(v.section)&&v.section>=1&&v.section<=16&&[.25,.5,.75,1].includes(v.fraction);return validPersonalReels([{name:v.name,cm:v.cm}])&&Number.isFinite(v.leader)&&v.leader>0&&Number.isFinite(v.turns)&&v.turns>=0&&v.leader-v.turns*v.cm/100>=-1e-9;});}
function emptyRodSetup(){return {float:null,feeder:null,pole:null};}
function validButtonVisibility(v){return !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>["rod","lost","missed","recast","weather","undo","exports","stats"].includes(k)&&typeof v[k]==="boolean");}
const ROD_CSV_COLUMNS=["Setup_Type","Reel_Name","Reel_Retrieval_cm","Leader_Length_m","Handle_Turns_Back","Fishing_Distance_m","Pole_Section","Pole_Section_Fraction"];
function rodCSV(event,setup){const k=rodKind(event?.method),v=setup?.[k];if(!v)return Array(8).fill("");return k==="pole"?[k,"","","","","",v.section,v.fraction]:[k,csvText(v.name),v.cm,v.leader,v.turns,rodDistance(v.leader,v.turns,v.cm),"",""];}
function rodRows(events){let setup=null;return events.map(e=>{if(e.rodSetup!==undefined)setup=e.rodSetup;return rodCSV(e,setup);});}
function validPreferences(p){
    if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!Object.hasOwn(FACTORY_PREFS,k))||typeof p.manualPressure!=="boolean"||!Object.hasOwn(WX_MODELS,p.weatherModel??"ukmo_seamless")||!WX_MODES.includes(p.weatherMode??"forecast"))return false;
    const inRange=(v,min,max,step)=>Number.isFinite(v)&&v>=min&&v<=max&&Math.abs(v/step-Math.round(v/step))<1e-7;
    return (p.weatherAlerts===undefined||validAlertPrefs(p.weatherAlerts))&&(p.predictionProfile===undefined||validPrediction(p.predictionProfile))&&(p.rodSetup===undefined||validRodSetup(p.rodSetup))&&(p.buttonVisibility===undefined||validButtonVisibility(p.buttonVisibility))&&(p.personalReels===undefined||validPersonalReels(p.personalReels))&&(p.biteTimeActions===undefined||validBiteTimeActions(p.biteTimeActions))&&["customHookBaits","customFeedBaits"].every(k=>p[k]===undefined||validBaitList(p[k]))&&(p.windSettings===undefined||windValid(p.windSettings))&&["always","first","never"].includes(p.undoConfirmation??"first")&&(p.netWarningEnabled===undefined||typeof p.netWarningEnabled==="boolean")&&inRange(p.netWarningPct??80,50,95,5)&&["carpNetCount","silverNetCount"].every(k=>inRange(p[k]??3,1,20,1))&&["carpOz","silverOz"].every(k=>inRange(p[k],1,1600,1))&&
        ["ffiCold","ffiWarm","ffiLow","ffiHigh"].every(k=>inRange(p[k],0,35,0.5))&&p.ffiCold<p.ffiWarm&&p.ffiLow<p.ffiHigh&&
        ["fdiLow","fdiMidLow","fdiMidHigh","fdiHigh"].every(k=>inRange(p[k],925.6,1053.6,0.1))&&p.fdiLow<p.fdiMidLow&&p.fdiMidLow<p.fdiMidHigh&&p.fdiMidHigh<p.fdiHigh;
}
const PREF_STEPS=[
    ["bt-actions","biteTimeActions",1,2,100,v=>String(v)],
    ["net-warning","netWarningPct",5,50,95,v=>v+"%"],
    ["carp-net-count","carpNetCount",1,1,20,v=>String(v)],
    ["silver-net-count","silverNetCount",1,1,20,v=>String(v)],
    ["default-carp","carpOz",4,1,1600,v=>formatWeight(v/16)],
    ["default-silver","silverOz",1,1,1600,v=>formatWeight(v/16)],
    ["ffi-cold","ffiCold",0.5,0,35,v=>v.toFixed(1)+"°C"],
    ["ffi-warm","ffiWarm",0.5,0,35,v=>v.toFixed(1)+"°C"],
    ["ffi-low","ffiLow",0.5,0,35,v=>v.toFixed(1)+"°C"],
    ["ffi-high","ffiHigh",0.5,0,35,v=>v.toFixed(1)+"°C"],
    ["fdi-low","fdiLow",1,925.6,1053.6,v=>v.toFixed(1)+" hPa"],
    ["fdi-midlow","fdiMidLow",1,925.6,1053.6,v=>v.toFixed(1)+" hPa"],
    ["fdi-midhigh","fdiMidHigh",1,925.6,1053.6,v=>v.toFixed(1)+" hPa"],
    ["fdi-high","fdiHigh",1,925.6,1053.6,v=>v.toFixed(1)+" hPa"]
];
function preferenceValue(key){if(key==='biteTimeActions'&&matchActive())return biteTimeWindow(state);return matchActive()&&key.endsWith('NetCount')?netCount(key==='carpNetCount'?'carp':'silver'):preferences[key];}
function preferenceCandidate(spec,direction){
    const [,key,step,min,max]=spec;
    return {...preferences,[key]:Math.round(Math.max(min,Math.min(max,preferenceValue(key)+direction*step))*10)/10};
}
let personalReelEdit=null;
function resetPersonalReelForm(){
    personalReelEdit=null;$("reel-name").value="";$("reel-cm").value="";$("reel-save").textContent="Add Reel";$("reel-cancel").hidden=true;
}
function renderPersonalReels(){
    const list=$("personal-reel-list"),reels=preferences.personalReels??[],blocked=storageBusy||loadFailed||startupRecoveryPending;
    list.replaceChildren();$("reel-save").disabled=blocked;
    if(!reels.length){list.textContent="No reels added yet.";return;}
    reels.forEach((r,i)=>{
        const row=document.createElement("div");row.className="personal-reel-row";
        const name=document.createElement("strong");name.textContent=r.name;
        const value=document.createElement("span");value.textContent=r.cm.toFixed(1)+" cm per turn";
        const edit=document.createElement("button");edit.type="button";edit.textContent="Edit";edit.disabled=blocked;
        edit.addEventListener("click",()=>{personalReelEdit=i;$("reel-name").value=r.name;$("reel-cm").value=r.cm.toFixed(1);$("reel-save").textContent="Save Reel";$("reel-cancel").hidden=false;$("reel-status").textContent="";$("reel-name").focus();});
        const remove=document.createElement("button");remove.type="button";remove.textContent="Remove";remove.disabled=blocked;
        remove.addEventListener("click",()=>{if(!confirm("Remove "+r.name+"?"))return;const next=(preferences.personalReels??[]).filter((_,j)=>j!==i);if(applyPreferences({...preferences,personalReels:next},"personalReels")){resetPersonalReelForm();$("reel-status").textContent="Reel removed.";}else $("reel-status").textContent="Unable to save. Please retry.";});
        const info=document.createElement("div");info.append(name,value);row.append(info,edit,remove);list.append(row);
    });
}
function bindPersonalReels(){
    $("reel-save").addEventListener("click",()=>{
        const next=personalReelCandidate(preferences.personalReels??[],personalReelEdit,$("reel-name").value,$("reel-cm").value);
        if(!next){$("reel-status").textContent="Enter a unique reel name and positive centimetres per turn (up to one decimal place).";return;}
        if(applyPreferences({...preferences,personalReels:next},"personalReels")){resetPersonalReelForm();$("reel-status").textContent="Reel saved.";}else $("reel-status").textContent="Unable to save. Please retry.";
    });
    $("reel-cancel").addEventListener("click",()=>{resetPersonalReelForm();$("reel-status").textContent="";});
    $("settings-dialog").addEventListener("close",()=>{resetPersonalReelForm();$("reel-status").textContent="";});
}
function applyButtonVisibility(){for(const k of ["rod","lost","missed","recast","weather","undo","exports","stats"])document.body.classList.toggle("hide-button-"+k,preferences.buttonVisibility?.[k]===false);}
function renderButtonVisibility(){for(const k of ["rod","lost","missed","recast","weather","undo","exports","stats"]){$("visible-"+k).checked=preferences.buttonVisibility?.[k]!==false;$("visible-"+k).disabled=storageBusy||loadFailed||startupRecoveryPending;}applyButtonVisibility();}
function openRodSetup(){
 if(storageBusy||loadFailed||startupRecoveryPending||resultsPending())return;
 const p=preferences.rodSetup??emptyRodSetup();
 for(const k of ["float","feeder"]){const select=$("rod-"+k+"-reel");select.replaceChildren(new Option("Not set",""));const reels=preferences.personalReels??[];reels.forEach((r,i)=>select.add(new Option(r.name,String(i))));const v=p[k];if(v){const i=reels.findIndex(r=>r.name===v.name&&r.cm===v.cm);if(i>=0)select.value=String(i);else{select.add(new Option(v.name+" (saved calibration)","saved"));select.value="saved";}}$("rod-"+k+"-leader").value=v?.leader??"";$("rod-"+k+"-turns").value=v?.turns??"";}
 $("rod-pole-section").value=p.pole?.section??"";$("rod-pole-fraction").value=p.pole?.fraction??1;$("rod-error").textContent="";previewRodSetup();$("rod-dialog").showModal();$("rod-dialog-title").focus({preventScroll:true});$("rod-dialog").scrollTop=0;
}
function readRod(k){const choice=$("rod-"+k+"-reel").value;if(choice==="")return null;const reel=choice==="saved"?preferences.rodSetup?.[k]:(preferences.personalReels??[])[Number(choice)];const l=$("rod-"+k+"-leader").value,t=$("rod-"+k+"-turns").value;if(!reel||l.trim()===""||t.trim()==="")return false;const v={name:reel.name,cm:reel.cm,leader:Number(l),turns:Number(t)};return validRodSetup({...emptyRodSetup(),[k]:v})?v:false;}
function previewRodSetup(){for(const k of ["float","feeder"]){const v=readRod(k);$("rod-"+k+"-distance").textContent=v===null?"Not set":v===false?"Enter valid length and turns":rodDistance(v.leader,v.turns,v.cm).toFixed(2)+" m ("+v.cm.toFixed(1)+" cm/turn)";}}
function saveRodSetup(){
 if(storageBusy||loadFailed||startupRecoveryPending||resultsPending())return;
 const section=$("rod-pole-section").value,p={float:readRod("float"),feeder:readRod("feeder"),pole:section===""?null:{section:Number(section),fraction:Number($("rod-pole-fraction").value)}};
 if(!validRodSetup(p)){$("rod-error").textContent="Check reel selection, leader length and turns. Distance cannot be negative.";return;}
 const previous=preferences,old=state.tacticChanges;preferences={...preferences,rodSetup:p};
 if(matchActive()){state.tacticChanges=[...(old??[])];recordTactic("Rod_Setup_Change",{rodSetup:p});}
 if(!saveState()){preferences=previous;state.tacticChanges=old;$("rod-error").textContent="Save failed. Please retry.";return;}
 $("rod-dialog").close();updateDisplay();
}
function bindRodSetup(){
 $("rod-setup-button").addEventListener("click",openRodSetup);$("setup-rod-button").addEventListener("click",openRodSetup);$("rod-save").addEventListener("click",saveRodSetup);$("rod-cancel").addEventListener("click",()=>$("rod-dialog").close());
 for(const k of ["float","feeder"])for(const field of ["reel","leader","turns"])$("rod-"+k+"-"+field).addEventListener("input",previewRodSetup);
 for(const k of ["rod","lost","missed","recast","weather","undo","exports","stats"])$("visible-"+k).addEventListener("change",()=>{if(!applyPreferences({...preferences,buttonVisibility:{...preferences.buttonVisibility,[k]:$("visible-"+k).checked}},"buttonVisibility"))renderButtonVisibility();});
}
function renderPreferences(){
    renderAlertPrefs();
    renderPredictionSettings();
    renderButtonVisibility();
    renderPersonalReels();
    windRenderSettings();
    for(const spec of PREF_STEPS){
        const [id,key,,,,format]=spec;
        $(id+"-value").textContent=format(preferenceValue(key));
        for(const [suffix,direction] of [["minus",-1],["plus",1]]){
            const next=preferenceCandidate(spec,direction);
            $(id+"-"+suffix).disabled=storageBusy||loadFailed||startupRecoveryPending||next[key]===preferenceValue(key)||!validPreferences(next)||!netPrefsAllowed(next,key)||key==='netWarningPct'&&!preferences.netWarningEnabled;
        }
    }
    $("bt-actions-slider").value=String(preferenceValue("biteTimeActions"));
    $("bt-actions-slider").disabled=storageBusy||loadFailed||startupRecoveryPending;
    $("reset-bt-actions").disabled=storageBusy||loadFailed||startupRecoveryPending||preferenceValue("biteTimeActions")===5;
    $("undo-confirmation").value=preferences.undoConfirmation??"first";
    $("undo-confirmation").disabled=storageBusy||loadFailed||startupRecoveryPending;
    $("net-warning-enabled").checked=preferences.netWarningEnabled;
    $("net-warning-enabled").disabled=storageBusy||loadFailed||startupRecoveryPending;
    $("manual-pressure-enabled").checked=preferences.manualPressure;
    $("wx-primary-value").textContent=WX_MODELS[preferences.weatherModel??"ukmo_seamless"];for(const id of ["wx-primary-prev","wx-primary-next"])$(id).disabled=storageBusy||loadFailed||startupRecoveryPending;$("wx-default-mode").value=preferences.weatherMode??"forecast";
    $("manual-pressure-enabled").disabled=storageBusy||loadFailed||startupRecoveryPending;
    for(const id of ["reset-fish-defaults","reset-scales"])$(id).disabled=storageBusy||loadFailed||startupRecoveryPending;
}
function applyPreferences(next,key=null){
    if(storageBusy||loadFailed||startupRecoveryPending||!validPreferences(next)||!netPrefsAllowed(next,key))return false;
    const previous=preferences,ctx=wxContext(),previousWeather=ctx?.weather,previousNetCounts=state.netCounts,previousBiteTimeActions=state.biteTimeActions;preferences=next;
    if(matchActive()&&key==="biteTimeActions")state.biteTimeActions=next.biteTimeActions;
    if(matchActive()&&key?.endsWith('NetCount'))state.netCounts={carp:netCount('carp'),silver:netCount('silver'),[key==='carpNetCount'?'carp':'silver']:next[key]};
    if(previous.manualPressure&&!next.manualPressure&&previousWeather){const m=wxManual(previousWeather);if(m.pressure!=null)ctx.weather={...previousWeather,manual:[...previousWeather.manual,{...m,at:Date.now(),pressure:null,pressureAt:null}]};}
    if(!saveState()){preferences=previous;if(previousBiteTimeActions===undefined)delete state.biteTimeActions;else state.biteTimeActions=previousBiteTimeActions;if(previousNetCounts===undefined)delete state.netCounts;else state.netCounts=previousNetCounts;if(ctx&&previousWeather)ctx.weather=previousWeather;renderPreferences();return false;}
    
    renderPreferences();updateDisplay();return true;
}
function bindPreferences(){
    bindAlertPrefs();
    for(let i=0;i<5;i++)$("prediction-"+i).addEventListener("input",predictionStatus);
    $("prediction-save").addEventListener("click",()=>savePrediction(predictionInputs()));
    $("prediction-reset").addEventListener("click",()=>{DEFAULT_PREDICTION.forEach((v,i)=>$("prediction-"+i).value=v);predictionStatus();});
    bindRodSetup();
    bindPersonalReels();
    windBind();
    $("bt-actions-slider").addEventListener("input",()=>{$("bt-actions-value").textContent=$("bt-actions-slider").value;});
    $("bt-actions-slider").addEventListener("change",()=>{if(!applyPreferences({...preferences,biteTimeActions:Number($("bt-actions-slider").value)},"biteTimeActions"))renderPreferences();});
    $("reset-bt-actions").addEventListener("click",()=>{if(!applyPreferences({...preferences,biteTimeActions:5},"biteTimeActions"))renderPreferences();});
    $("undo-confirmation").addEventListener("change",()=>{if(!applyPreferences({...preferences,undoConfirmation:$("undo-confirmation").value}))renderPreferences();});
    for(const spec of PREF_STEPS)for(const [suffix,direction] of [["minus",-1],["plus",1]])$(spec[0]+"-"+suffix).addEventListener("click",()=>applyPreferences(preferenceCandidate(spec,direction),spec[1]));
    $("reset-fish-defaults").addEventListener("click",()=>applyPreferences({...preferences,carpOz:32,silverOz:2}));
    $("reset-scales").addEventListener("click",()=>applyPreferences({...preferences,...Object.fromEntries(Object.entries(FACTORY_PREFS).filter(([k])=>k.startsWith("ffi")||k.startsWith("fdi")))}));
    $("net-warning-enabled").addEventListener("change",()=>{if(!applyPreferences({...preferences,netWarningEnabled:$("net-warning-enabled").checked}))renderPreferences();});
    $("manual-pressure-enabled").addEventListener("change",()=>{if(!applyPreferences({...preferences,manualPressure:$("manual-pressure-enabled").checked}))renderPreferences();});
}
const WEATHER_STEPS=[["pressure",925.6,1053.6," hPa"],["air",-10,40,"°C"],["water",-10,40,"°C"]];
function weatherIndication(pressure,water,p=preferences){
    return {depth:pressure>=p.fdiMidHigh?"Shallow":"Bottom",depthColor:pressure<p.fdiLow||pressure>p.fdiHigh?"#ef4444":pressure>=p.fdiMidLow&&pressure<p.fdiMidHigh?"#f59e0b":"#4ade80",feedingColor:water<p.ffiLow||water>p.ffiHigh||water<p.ffiCold?"#ef4444":water<p.ffiWarm?"#f59e0b":"#4ade80",temperatureBand:water<p.ffiCold?"Difficult":water<p.ffiWarm?"Transitional":"Warmer"};
}
/* R21: absent results on legacy completed matches remain legacy, not pending. */
function resultsPending(m=state){return m?.endTime!=null&&m.results?.status==="pending";}
function validResultOz(v){return Number.isSafeInteger(v)&&v>=0;}
function validMatchRating(v){return v===undefined||v===null||Number.isInteger(v)&&v>=1&&v<=10;}
function validResults(m){
    const r=m.results;
    if(r===undefined)return true;
    if(!r||m.endTime==null||m.startTime==null||!validMatchRating(r.rating))return false;
    if(r.report!==undefined&&(!r.report||!["notes","draft"].every(k=>typeof r.report[k]==="string"&&r.report[k].length<=20000)))return false;
    if(r.status==="pending")return Object.keys(r).every(k=>k==="status"||k==="report");
    return r.status==="confirmed"&&validTime(r.confirmedAt)&&r.confirmedAt>=m.endTime&&validResultOz(r.ownOz)&&
        (r.position===null||Number.isSafeInteger(r.position)&&r.position>=1)&&Array.isArray(r.topOz)&&r.topOz.length===3&&
        r.topOz.every(v=>v===null||validResultOz(v))&&(!(r.position>=1&&r.position<=3)||r.topOz[r.position-1]===r.ownOz);
}
const RESULT_CSV_COLUMNS=["Results_Status","Confirmed_Weight_lb","Confirmed_Weight_oz","Final_Position","First_Place_Weight_lb","First_Place_Weight_oz","Second_Place_Weight_lb","Second_Place_Weight_oz","Third_Place_Weight_lb","Third_Place_Weight_oz","Results_Confirmed_At","Match_Report_Notes","Match_Report_Draft","Match_Satisfaction_Rating","Estimated_Total_oz","Weight_Correction_Factor","Actual_Overall_Average_oz","Original_Carp_Average_oz","Original_Silver_Average_oz","Corrected_Carp_Average_oz","Corrected_Silver_Average_oz"];
function correctionCSV(m){
    if(m.results?.status!=="confirmed")return Array(7).fill("");
    const c=weightCorrection(m,m.results.ownOz);
    return [c.estimatedOz,c.factor,c.overallAverageOz,c.carpAverageOz,c.silverAverageOz,c.correctedCarpAverageOz,c.correctedSilverAverageOz].map(v=>v??"");
}
function resultCSV(m){
    const r=m.results,weight=v=>v==null?["",""]:[v/16,v];
    return [...(r?.status==="confirmed"?["confirmed",...weight(r.ownOz),r.position??"",...r.topOz.flatMap(weight),new Date(r.confirmedAt).toISOString()]:[r?.status??(m.endTime!=null?"legacy":""),...Array(10).fill("")]),csvText(r?.report?.notes),csvText(r?.report?.draft),r?.rating??"",...correctionCSV(m)];
}
function newMatch() {
    return {
        startTime: null,
        endTime: null,
        duration: MATCH_DURATION,

        carpAverage: preferences.carpOz/16,
        silverAverage: preferences.silverOz/16,

        carpNextWeight: null,
        silverNextWeight: null,

        carp: [],
        silver: [],
        lostFish: [],
        missedBites: [],
        hookBait: null,
        hookBaitChanges: [],
        method: null,
        feedBait: null,
        tacticChanges: [],
        recasts: [],
        recastStartedAt: null,
        recastAnchorOrder: null
    };
}
let state = newMatch();
let preparedMatch = null;

let savedLocations = [];
const DEFAULT_METHODS=["Pole","Method feeder","Hybrid feeder","Cage feeder","Bomb","Waggler","Pellet waggler"];
let savedMethods=[...DEFAULT_METHODS];
const locationKey = name => name.trim().toLowerCase();
function validSavedLocations(list) {
    if (!Array.isArray(list)) return false;
    const names=new Set();
    for (const entry of list) {
        if (!entry || typeof entry.venue!=="string" || !entry.venue.trim() || entry.venue.length>120 ||
            !Array.isArray(entry.lakes) || !wxLocationValid(entry) || names.has(locationKey(entry.venue))) return false;
        names.add(locationKey(entry.venue));
        const lakes=new Set();
        for (const lake of entry.lakes) {
            if (typeof lake!=="string" || !lake.trim() || lake.length>120 || lakes.has(locationKey(lake))) return false;
            lakes.add(locationKey(lake));
        }
    }
    return true;
}
function mergeLocations(base, extra) {
    const result=base.map(v=>({...v,lakes:[...v.lakes]}));
    for (const item of extra) {
        const venue=item.venue.trim();
        if (!venue) continue;
        let entry=result.find(v=>locationKey(v.venue)===locationKey(venue));
        if (!entry) {entry={...item,venue,lakes:[]};result.push(entry);} else {if(item.postcode&&!entry.postcode)entry.postcode=item.postcode;if(item.coords&&!entry.coords)entry.coords=item.coords;if(item.lakeCoords)entry.lakeCoords=[...(entry.lakeCoords??[]),...item.lakeCoords.filter(l=>!(entry.lakeCoords??[]).some(x=>locationKey(x.lake)===locationKey(l.lake)))];}
        for (const raw of item.lakes) {
            const lake=raw.trim();
            if (lake && !entry.lakes.some(v=>locationKey(v)===locationKey(lake))) entry.lakes.push(lake);
        }
    }
    return result;
}
function lakesForVenue(venue) {
    return savedLocations.find(v=>locationKey(v.venue)===locationKey(venue))?.lakes || [];
}
function readLocationChoice(kind) {
    const value=$("setup-"+kind).value;
    return value==="new" ? $("setup-"+kind+"-new").value.trim() : value.startsWith("saved:") ? value.slice(6) : "";
}
function showNewLocation(kind) {
    const show=$("setup-"+kind).value==="new";
    $("setup-"+kind+"-new-label").hidden=!show;
    const input=$("setup-"+kind+"-new");
    input.disabled=!show;
    input.required=show;
}
function fillLocationChoice(kind,names,current="") {
    const select=$("setup-"+kind);
    select.replaceChildren();
    const add=(value,label)=>{const option=document.createElement("option");option.value=value;option.textContent=label;select.appendChild(option);};
    add("",kind==="venue"?"Select venue (optional)":"No lake / awaiting draw");
    for (const name of [...names].sort((a,b)=>a.localeCompare(b))) add("saved:"+name,name);
    add("new",kind==="venue"?"+ Add New Venue":"+ Add New Lake");
    const match=names.find(n=>locationKey(n)===locationKey(current));
    select.value=match?"saved:"+match:current?"new":"";
    $("setup-"+kind+"-new").value=match?"":current;
    showNewLocation(kind);
    if(kind==="lake")select.classList.toggle("awaiting-draw",!select.value);
}
function refreshLakeChoices(current="") {
    fillLocationChoice("lake",lakesForVenue(readLocationChoice("venue")),current);
}
function csvText(value) {
    let text=String(value??"");
    if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text="'"+text;
    return '"'+text.replace(/"/g,'""')+'"';
}

const BAIT_OPTIONS={
    hookBaits:["Maggots","Casters","Worms","Sweetcorn","Hard pellets","Expander pellets","Meat","Wafters","Bread"],
    feedBaits:["Maggots","Casters","Chopped worms","Sweetcorn","Micro pellets","Hard pellets","Groundbait","Meat","Bread"]
};
function validBaitList(list) {
    return Array.isArray(list)&&list.length<=50&&list.every(v=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=80)&&new Set(list).size===list.length;
}
function baitLibrary(key){
    return [...new Set([...BAIT_OPTIONS[key],...(preferences[key==="hookBaits"?"customHookBaits":"customFeedBaits"]??[])])];
}
function addCustomBait(key){
    if(storageBusy||loadFailed||startupRecoveryPending)return false;
    const input=$("new-"+key),name=input.value.trim(),selected=readBaitChoices(key),library=baitLibrary(key);
    if(!name||name.length>80){alert("Enter a bait name (1–80 characters).");return false;}
    if([...library,...selected].some(b=>locationKey(b)===locationKey(name))){alert("This bait already exists.");return false;}
    if(library.length>=50||selected.length>=50){alert("The bait list is full (50 baits).");return false;}
    const pref=key==="hookBaits"?"customHookBaits":"customFeedBaits",previous=preferences;
    preferences={...preferences,[pref]:[...(preferences[pref]??[]),name]};
    if(!saveState()){preferences=previous;return false;}
    ++baitRecallGeneration;renderBaitChoices(key,[...selected,name]);$("bait-recall-status").textContent="Tactics selected manually.";input.value="";return true;
}
function renderBaitChoices(key,selected=[]) {
    const panel=$("setup-"+key);
    panel.replaceChildren();
    panel.selectionOrder=[...selected];
    const refresh=()=>{for(const button of panel.querySelectorAll(".bait-choice")){
        const i=panel.selectionOrder.indexOf(button.textContent);
        button.setAttribute("aria-pressed",String(i>=0));
        button.dataset.order=i===0?"START":i>0?String(i+1):"";
    }};
    for(const bait of new Set([...(key==="methods"?savedMethods:baitLibrary(key)),...selected])) {
        const button=document.createElement("button");
        button.type="button";button.className="bait-choice";button.textContent=bait;
        button.addEventListener("click",()=>{
            const i=panel.selectionOrder.indexOf(bait);
            if(i>=0)panel.selectionOrder.splice(i,1);else if(panel.selectionOrder.length<50)panel.selectionOrder.push(bait);
            refresh();
        });
        panel.appendChild(button);
    }
    refresh();
}
function readBaitChoices(key) {
    return [...($("setup-"+key).selectionOrder??[])];
}
let baitRecallGeneration=0;
function latestVenueBaits(matches,venue,lake){
    const latest=matches.filter(m=>m&&validTime(m.startTime)&&validTime(m.endTime)&&m.endTime>=m.startTime&&["competition","practice"].includes(m.matchSetup?.type)&&typeof m.matchSetup.venue==="string"&&typeof m.matchSetup.lake==="string"&&locationKey(m.matchSetup.venue)===locationKey(venue)&&locationKey(m.matchSetup.lake)===locationKey(lake)).sort((a,b)=>b.startTime-a.startTime)[0];
    if(!latest)return null;
    const p=latest.matchSetup;
    return {hookBaits:validBaitList(p.hookBaits)?p.hookBaits:[],feedBaits:validBaitList(p.feedBaits)?p.feedBaits:[],methods:validMethods(p.methods)?p.methods:[],startTime:latest.startTime};
}
function recalledVenueWeights(matches,venue,lake,category="Silverfish"){
    const unique=new Map();
    for(const m of matches)if(m?.results?.status==="confirmed"&&validTime(m.startTime)&&["competition","practice"].includes(m.matchSetup?.type)&&typeof m.matchSetup.venue==="string"&&locationKey(m.matchSetup.venue)===locationKey(venue)&&Array.isArray(m.carp)&&Array.isArray(m.silver)&&m.results.ownOz>0)unique.set(m.startTime,m);
    const all=[...unique.values()].sort((a,b)=>b.startTime-a.startTime).filter(m=>weightCorrection(m,m.results.ownOz).factor>0);
    const exact=all.filter(m=>typeof m.matchSetup.lake==="string"&&locationKey(m.matchSetup.lake)===locationKey(lake));
    const chosen=(exact.length?exact:all).slice(0,5);
    const out={count:chosen.length,scope:exact.length?"lake":"venue"};
    for(const key of ["carp","silver"]){
        let sum=0,n=0;
        for(const m of chosen){if(key==="silver"&&locationKey(secondaryLabel(m))!==locationKey(category))continue;const c=weightCorrection(m,m.results.ownOz),v=key==="carp"?c.correctedCarpAverageOz:c.correctedSilverAverageOz;if(v!==null&&Number.isFinite(v)&&v>0){sum+=v*m[key].length;n+=m[key].length;}}
        out[key]=n?Math.max(1,Math.min(1600,Math.round(sum/n))):null;
    }
    return out;
}
let weightRecallGeneration=0;
async function recallVenueWeights(){
    const generation=++weightRecallGeneration,venue=readLocationChoice("venue"),lake=readLocationChoice("lake");
    const status=$("weight-recall-status");status.textContent="";
    if(!venue||!lake&&lakesForVenue(venue).length)return;
    setSetupValue("carp",preferences.carpOz);setSetupValue("silver",preferences.silverOz);
    try{
        const matches=await getAllMatchesFromDB();if(state.endTime!==null)matches.push(state);
        if(generation!==weightRecallGeneration||!$("setup-dialog").open||venue!==readLocationChoice("venue")||lake!==readLocationChoice("lake"))return;
        const w=recalledVenueWeights(matches,venue,lake,setupSecondaryLabel());
        for(const key of ["carp","silver"])if(w[key]!==null)setSetupValue(key,w[key]);
        status.textContent=w.count?"Average weights recalled from "+w.count+" confirmed "+w.scope+" match(es). Edit as needed.":"No qualifying weight history; using defaults.";
    }catch{if(generation===weightRecallGeneration)status.textContent="Weight history unavailable; using defaults.";}
}
async function recallVenueBaits(){
    recallVenueWeights();
    const generation=++baitRecallGeneration,venue=readLocationChoice("venue"),lake=readLocationChoice("lake");
    for(const key of ["hookBaits","feedBaits","methods"])renderBaitChoices(key,[]);
    const status=$("bait-recall-status");
    status.textContent="";
    if(!venue||!lake&&lakesForVenue(venue).length)return;
    status.textContent="Checking previous fishing sessions…";
    try{
        const matches=await getAllMatchesFromDB();
        if(state.endTime!==null)matches.push(state);
        if(generation!==baitRecallGeneration||!$("setup-dialog").open||venue!==readLocationChoice("venue")||lake!==readLocationChoice("lake"))return;
        const previous=latestVenueBaits(matches,venue,lake);
        if(previous){
            for(const key of ["hookBaits","feedBaits","methods"])renderBaitChoices(key,previous[key]);
            status.textContent="Baits and methods recalled from "+new Date(previous.startTime).toLocaleDateString("en-GB")+". Edit as needed.";
        }else status.textContent="No previous fishing session at this venue and lake.";
    }catch(error){
        if(generation===baitRecallGeneration)status.textContent="Previous baits and methods unavailable. Select them manually.";
    }
}
function currentHookBait(match=state) {return match.hookBait??null;}
function availableHookBaits(match=state) {return match.matchSetup?.hookBaits??[];}
function baitChanges(match=state) {return match.hookBaitChanges??[];}
function canSelectHookBait() {return matchActive()&&!storageBusy&&!loadFailed&&!startupRecoveryPending&&availableHookBaits().length>0;}
function cycleHookBait() {
    if(!canSelectHookBait())return;
    const choices=availableHookBaits();
    const next=choices[(choices.indexOf(currentHookBait())+1)%choices.length];
    if(next===currentHookBait())return;
    state.hookBait=next;
    saveState();updateDisplay();
}
function updateHookBaitDisplay() {
    const button=$("hookbait-button");
    button.textContent=currentHookBait()??(matchActive()&&!availableHookBaits().length?"No hook baits selected":"Not selected");
    button.disabled=!canSelectHookBait();
    button.classList.toggle("bait-active",currentHookBait()!==null);
}
function validMethods(list) {
    return validBaitList(list)&&new Set(list.map(locationKey)).size===list.length;
}
function mergeMethods(base,extra) {
    const result=[...base];
    for(const method of extra)if(!result.some(m=>locationKey(m)===locationKey(method)))result.push(method);
    if(!validMethods(result))throw Error("Method library exceeds 50 methods or is invalid");
    return result;
}
function currentMethod(match=state){return match.method??null;}
function availableMethods(match=state){return match.matchSetup?.methods??[];}
function canSelectMethod(){return matchActive()&&!storageBusy&&!loadFailed&&!startupRecoveryPending&&availableMethods().length>0;}
const RECAST_METHODS=["method feeder","cage feeder","hybrid feeder","bomb"];
function isRecastMethod(method){return typeof method==="string"&&RECAST_METHODS.includes(locationKey(method));}
function recastList(match=state){return match.recasts??[];}
function validRecastState(match){
    const anchor=match.recastStartedAt??null;
    const validEventTime=t=>validTime(t)&&match.startTime!==null&&t>=match.startTime&&(match.endTime===null||t<=match.endTime);
    return (anchor===null||validEventTime(anchor))&&Array.isArray(recastList(match))&&recastList(match).every(e=>e&&(e.kind===undefined||["Cast","Recast"].includes(e.kind))&&validEventTime(e.time)&&isRecastMethod(e.method)&&availableMethods(match).includes(e.method)&&(e.hookBait===null||availableHookBaits(match).includes(e.hookBait)));
}
const ACTION_KEYS=["carp","silver","lostFish","missedBites","recasts"];
const ACTION_LABELS={carp:"Carp / F1",silver:"Silverfish",lostFish:"Lost fish",missedBites:"Missed bite",recasts:"Recast"};
function actionList(match,key){return match[key]??[];}
function compareActions(a,b){
    const x=a.actionOrder??0,y=b.actionOrder??0;
    return x||y?x-y:a.time-b.time;
}
function nextActionOrder(match=state){
    return 1+Math.max(0,...[...ACTION_KEYS,"tacticChanges"].map(k=>actionList(match,k).at(-1)?.actionOrder??0));
}
function validActionState(match){
    if(match.undoConfirmed!==undefined&&typeof match.undoConfirmed!=="boolean")return false;
    const seen=new Set();
    for(const key of ACTION_KEYS){
        let previous=0;
        for(const event of actionList(match,key)){
            if(!event||!Object.hasOwn(event,"actionOrder")){if(previous)return false;continue;}
            const order=event.actionOrder;
            if(!Number.isSafeInteger(order)||order<=previous||seen.has(order))return false;
            previous=order;seen.add(order);
            if(key==="recasts"&&(!(event.previousAnchor==null||validTime(event.previousAnchor))||!(event.previousAnchorOrder==null||Number.isSafeInteger(event.previousAnchorOrder)&&event.previousAnchorOrder>0&&event.previousAnchorOrder<order)))return false;
        }
    }
    const anchorOrder=match.recastAnchorOrder??null;
    return anchorOrder===null||actionList(match,"recasts").some(e=>e.actionOrder===anchorOrder&&e.time===match.recastStartedAt);
}
function lastAction(match=state){
    let last=null;
    for(const key of ACTION_KEYS){
        const event=actionList(match,key).at(-1);
        if(event&&(!last||compareActions(event,last.event)>=0))last={key,event};
    }
    return last;
}
function canEditEvents(){return matchActive()&&!storageBusy&&!loadFailed&&!startupRecoveryPending;}
function canRecordFishing(){return canEditEvents()&&availableHookBaits().includes(currentHookBait())&&availableMethods().includes(currentMethod());}
function needsUndoConfirmation(mode,accepted){return mode==="always"||(mode==="first"&&!accepted);}
function undoLastAction(){
    if(!canEditEvents())return false;
    const last=lastAction();
    if(!last)return false;
    const mode=preferences.undoConfirmation??"first";
    if(needsUndoConfirmation(mode,state.undoConfirmed===true)){
        const message="This will undo your last recorded fishing action.\n\n"+(mode==="first"?"Once confirmed, this message will not appear again during this match.":"Press OK to undo the action.");
        if(!confirm(message))return false;
        if(mode==="first")state.undoConfirmed=true;
    }
    const {key,event}=last;
    state[key].pop();
    if(key==="recasts"&&isRecastMethod(currentMethod())){
        if(event.actionOrder!=null&&state.recastAnchorOrder===event.actionOrder){
            state.recastStartedAt=event.previousAnchor??null;
            state.recastAnchorOrder=event.previousAnchorOrder??null;
        }else if(event.actionOrder==null&&state.recastAnchorOrder==null&&state.recastStartedAt===event.time){
            state.recastStartedAt=recastList(state).at(-1)?.time??null;
        }
    }
    saveState();updateDisplay();return true;
}
function updateUndoDisplay(){
    const last=lastAction();
    $("undo-last-action").disabled=!canEditEvents()||!last;
    $("undo-last-label").textContent=last?(last.key==="recasts"?(last.event.kind??"Recast"):last.key==="silver"?secondaryLabel():ACTION_LABELS[last.key])+(last.event.weightOz?" · "+formatWeight(last.event.weightOz/16):"")+" · "+new Date(last.event.time).toLocaleTimeString("en-GB"):"No fishing actions recorded";
}
function canRecast(){return matchActive()&&!storageBusy&&!loadFailed&&!startupRecoveryPending&&isRecastMethod(currentMethod());}
function recordRecast(){
    if(!canRecast())return false;
    const time=Date.now();
    const actionOrder=nextActionOrder();
    (state.recasts??=[]).push({time,kind:state.recastStartedAt==null?"Cast":"Recast",hookBait:currentHookBait(),feedBait:currentFeedBait(),method:currentMethod(),actionOrder,previousAnchor:state.recastStartedAt??null,previousAnchorOrder:state.recastAnchorOrder??null,weather:wxSnapshot(time)});
    state.recastStartedAt=time;
    state.recastAnchorOrder=actionOrder;
    saveState();updateDisplay();return true;
}
function recastClock(match=state,now=Date.now()){
    const anchor=match.recastStartedAt??null;
    if(anchor===null)return {elapsed:0,caption:"Tap Cast to start"};
    const indications=[...match.carp,...match.silver,...indicationList(match,"lostFish"),...indicationList(match,"missedBites")].filter(e=>e.time>=anchor&&isRecastMethod(e.method)&&((match.recastAnchorOrder??null)===null||(e.actionOrder??0)>match.recastAnchorOrder));
    const last=indications.reduce((latest,e)=>Math.max(latest,e.time),-1);
    return {elapsed:Math.max(0,now-Math.max(anchor,last)),caption:last>=anchor?"Time since indication":"Time since cast"};
}
function isDragMethod(method){return typeof method==="string"&&["bomb","cage feeder"].includes(method.trim().toLowerCase());}
function recordFeederDrag(){if(!canEditEvents()||!isDragMethod(currentMethod()))return false;const previous=state.tacticChanges;state.tacticChanges=[...(previous??[])];recordTactic("Bomb_Feeder_Drag");if(!saveState()){state.tacticChanges=previous;return false;}return true;}
function updateRecastDisplay(){
    $("feeder-drag-button").hidden=!matchActive()||!isDragMethod(currentMethod());
    $("feeder-drag-button").disabled=!canEditEvents();
    $("recast-section").hidden=!matchActive()||!isRecastMethod(currentMethod());
    $("recast-button").disabled=!canRecast();
    $("recast-label").textContent=state.recastStartedAt==null?"CAST":"RECAST";
    const clock=recastClock();
    const seconds=Math.floor(clock.elapsed/1000);
    $("recast-time").textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
    $("recast-caption").textContent=clock.caption;
}
function cycleMethod(){
    if(!canSelectMethod())return;
    const choices=availableMethods(),next=choices[(choices.indexOf(currentMethod())+1)%choices.length];
    if(next===currentMethod())return;
    state.recastStartedAt=null;state.recastAnchorOrder=null;
    state.method=next;saveState();updateDisplay();
}
function updateMethodDisplay(){
    const button=$("method-button");
    $("method-section").hidden=false;
    button.disabled=!canSelectMethod();
    button.textContent=currentMethod()??"Not selected";
    button.classList.toggle("bait-active",currentMethod()!==null);
}
function renderMethodLibrary(){
    $("saved-method-list").textContent=savedMethods.join(" · ");
}
function addCustomMethod(source){
    if(storageBusy||loadFailed||startupRecoveryPending)return false;
    const input=$("new-method-"+source),name=input.value.trim();
    if(!name||name.length>80){alert("Enter a method name (1–80 characters).");return false;}
    if(savedMethods.some(m=>locationKey(m)===locationKey(name))){alert("This method already exists.");return false;}
    if(savedMethods.length>=50){alert("The method library is full (50 methods).");return false;}
    const previous=savedMethods;
    savedMethods=[...savedMethods,name];
    if(!saveState()){savedMethods=previous;return false;}
    if(source==="setup"){++baitRecallGeneration;renderBaitChoices("methods",[...readBaitChoices("methods"),name]);$("bait-recall-status").textContent="Tactics selected manually.";}
    renderMethodLibrary();input.value="";return true;
}
function validMethodState(match){
    const choices=availableMethods(match);
    if(!validMethods(choices))return false;
    const valid=m=>m===null||typeof m==="string"&&choices.includes(m);
    return valid(currentMethod(match))&&["carp","silver","lostFish","missedBites"].every(k=>Array.isArray(match[k]??[])&&(match[k]??[]).every(e=>!e||!Object.hasOwn(e,"method")||valid(e.method)));
}
function validBaitState(match) {
    const choices=availableHookBaits(match),changes=baitChanges(match);
    if(!validBaitList(choices)||!validBaitList(match.matchSetup?.feedBaits??[]))return false;
    const validBait=b=>b===null||typeof b==="string"&&choices.includes(b);
    return (!Object.hasOwn(match,"hookBait")||validBait(match.hookBait))&&
        (!Object.hasOwn(match,"hookBaitChanges")||Array.isArray(match.hookBaitChanges))&&
        Array.isArray(changes)&&(match.startTime!==null||changes.length===0)&&
        changes.every(e=>e&&validTime(e.time)&&typeof e.hookBait==="string"&&choices.includes(e.hookBait))&&
        ["carp","silver","lostFish","missedBites"].every(k=>Array.isArray(match[k]??[])&&(match[k]??[]).every(e=>!e||!Object.hasOwn(e,"hookBait")||validBait(e.hookBait)));
}
function currentFeedBait(match=state){return match.feedBait??null;}
function availableFeedBaits(match=state){return match.matchSetup?.feedBaits??[];}
function cycleFeedBait(){
    if(!canEditEvents()||!availableFeedBaits().length)return;
    const choices=availableFeedBaits(),next=choices[(choices.indexOf(currentFeedBait())+1)%choices.length];
    if(next===currentFeedBait())return;
    state.feedBait=next;saveState();updateDisplay();
}
function updateFeedBaitDisplay(){
    const button=$("feedbait-button");
    button.textContent=currentFeedBait()??"Not selected";
    button.disabled=!canEditEvents()||!availableFeedBaits().length;
    button.classList.toggle("bait-active",currentFeedBait()!==null);
}
const NET_CATEGORIES=["carp","silver"];
function netCount(category,match=state){return match.netCounts?.[category]??preferences[category+"NetCount"]??3;}
function currentNet(category,match=state){return match.activeNets?.[category]??1;}
function netStats(category,net,match=state){
    return match[category].reduce((stats,f)=>{if((f.net??1)===net){stats.count++;stats.oz+=f.weightOz;}return stats;},{count:0,oz:0});
}
function netCountFloor(category){return matchActive()?state[category].reduce((highest,f)=>Math.max(highest,f.net??1),currentNet(category)):1;}
function canAdjustNetCounts(){return !storageBusy&&!loadFailed&&!startupRecoveryPending;}
function netPrefsAllowed(p,key=null){
    if(!matchActive()||!key?.endsWith("NetCount"))return true;
    const k=key==="carpNetCount"?"carp":"silver";
    return p[key]>=netCountFloor(k);
}
function netWarning(oz,limit,p=preferences){
    if(!p.netWarningEnabled)return "";
    return oz>=limit*16?"net-full":oz>=limit*16*p.netWarningPct/100?"net-warning":"";
}
function recordTactic(type,extra={},time=Date.now()){
    (state.tacticChanges??=[]).push({type,time,hookBait:currentHookBait(),feedBait:currentFeedBait(),method:currentMethod(),actionOrder:nextActionOrder(),...extra,weather:wxSnapshot(time)});
}
function cycleNet(category){
    if(!NET_CATEGORIES.includes(category)||!canEditEvents())return;
    const old=currentNet(category),next=old%netCount(category)+1;
    if(next===old)return;
    state.activeNets={carp:currentNet("carp"),silver:currentNet("silver"),[category]:next};
    recordTactic("Net_Change",{category:category==="carp"?"Carp/F1":"Silver",net:next,previousNet:old});
    saveState();updateDisplay();
}
// R19: hold either net button to edit that category's default and active match count.
let netCountDraft=null;
function renderNetCountDialog(){
    if(!netCountDraft)return;
    const {category,value}=netCountDraft,min=netCountFloor(category),allowed=canAdjustNetCounts();
    $("net-count-title").textContent=category==="carp"?"Carp / F1 Keepnets":secondaryLabel()+" Keepnets";
    $("net-count-value").textContent=String(value);
    $("net-count-minus").disabled=!allowed||value<=min;
    $("net-count-plus").disabled=!allowed||value>=20;
    $("net-count-save").disabled=!allowed||value<min||value>20;
    $("net-count-hint").textContent=(matchActive()?"Applies to this match and future matches.":"Saves the default for future matches.")+(min>1?" Minimum "+min+" because of occupied or selected nets.":"");
}
function openNetCountDialog(category){
    if(!NET_CATEGORIES.includes(category)||!canAdjustNetCounts()||document.querySelector("dialog[open]"))return;
    netCountDraft={category,value:preferenceValue(category+"NetCount")};
    $("net-count-status").textContent="";
    renderNetCountDialog();
    $("net-count-dialog").showModal();
}
function adjustNetCountDraft(direction){
    if(!netCountDraft||!canAdjustNetCounts())return;
    netCountDraft.value=Math.max(netCountFloor(netCountDraft.category),Math.min(20,netCountDraft.value+direction));
    renderNetCountDialog();
}
function saveNetCountDraft(){
    if(!netCountDraft)return;
    const key=netCountDraft.category+"NetCount";
    if(applyPreferences({...preferences,[key]:netCountDraft.value},key))$("net-count-dialog").close();
    else {$("net-count-status").textContent="Unable to save. Check the available net count and storage status.";renderNetCountDialog();}
}
function bindNetButton(category){
    const button=$(category+"-net");
    let hold=null,x=0,y=0,suppressClick=false;
    const cancel=()=>{clearTimeout(hold);hold=null;};
    button.addEventListener("pointerdown",event=>{
        if(!event.isPrimary||event.button!==0||!canAdjustNetCounts())return;
        cancel();suppressClick=false;x=event.clientX;y=event.clientY;
        hold=setTimeout(()=>{hold=null;suppressClick=true;openNetCountDialog(category);},1000);
    });
    button.addEventListener("pointermove",event=>{
        if(hold!==null&&(Math.abs(event.clientX-x)>10||Math.abs(event.clientY-y)>10)){cancel();suppressClick=true;}
    });
    button.addEventListener("pointerup",cancel);
    for(const name of ["pointerleave","pointercancel"])button.addEventListener(name,()=>{if(hold!==null)suppressClick=true;cancel();});
    button.addEventListener("contextmenu",event=>event.preventDefault());
    button.addEventListener("keydown",event=>{
        if(event.key==="Enter"||event.key===" "){
            suppressClick=false;
            if(event.shiftKey){event.preventDefault();cancel();suppressClick=true;openNetCountDialog(category);}
        }
    });
    button.addEventListener("click",event=>{
        if(suppressClick){event.preventDefault();suppressClick=false;return;}
        cycleNet(category);
    });
}
function updateNetDisplay(){
    for(const category of NET_CATEGORIES){
        const button=$(category+"-net"),counter=$("add-"+category),number=$(category+"-net-number");
        const net=currentNet(category),count=netCount(category),stats=netStats(category,net),limit=state.matchSetup?.keepnetLimitLb??DEFAULT_KEEPNET_LIMIT;
        const visible=state.startTime!==null,warning=visible?netWarning(stats.oz,limit):"";
        button.disabled=!canAdjustNetCounts();
        number.textContent=visible?String(net):"--";
        $(category+"-net-maximum").textContent="/"+count;
        $(category+"-net-weight").textContent=visible?formatWeight(stats.oz/16):"--";
        number.classList.toggle("net-number-active",visible);
        number.classList.toggle("net-number-warning",warning==="net-warning");
        number.classList.toggle("net-number-full",warning==="net-full");
        button.setAttribute("aria-label",category+" keepnet "+(visible?net+" of "+count+", "+formatWeight(stats.oz/16):"default quantity "+count)+". Tap to select next net during a match. Hold or Shift+Enter to change quantity.");
        $(category+"-count").textContent=String(stats.count);
        $(category+"-weight").textContent=formatWeight(stats.oz/16);
        counter.classList.toggle("net-warning",warning==="net-warning");
        counter.classList.toggle("net-full",warning==="net-full");
        counter.setAttribute("aria-label",category+" add fish; current net "+net+", "+stats.count+" fish, "+formatWeight(stats.oz/16)+(warning==="net-full"?"; net limit reached":warning==="net-warning"?"; net nearing limit":""));
    }
    if($("net-count-dialog").open)renderNetCountDialog();
}
function validNetTactics(match){
    const net=n=>Number.isInteger(n)&&n>=1&&n<=20;
    const feed=v=>v==null||availableFeedBaits(match).includes(v);
    const hook=v=>v==null||availableHookBaits(match).includes(v);
    const method=v=>v==null||availableMethods(match).includes(v);
    const time=t=>validTime(t)&&match.startTime!==null&&t>=match.startTime&&(match.endTime===null||t<=match.endTime);
    if(!feed(match.feedBait))return false;
    for(const k of NET_CATEGORIES){
        if(match.netCounts!==undefined&&!net(match.netCounts?.[k]))return false;
        if(match.activeNets!==undefined&&(!net(match.activeNets?.[k])||match.netCounts&&match.activeNets[k]>match.netCounts[k]))return false;
        if(!(match[k]??[]).every(f=>f&&(!Object.hasOwn(f,"net")||net(f.net)&&(!match.netCounts||f.net<=match.netCounts[k]))&&feed(f.feedBait)))return false;
    }
    const changes=match.tacticChanges??[];
    return Array.isArray(changes)&&changes.every(e=>e&&time(e.time)&&["Starting_Tactics","Hook_Bait_Change","Feed_Bait_Change","Method_Change","Net_Change","Rod_Setup_Change","Bomb_Feeder_Drag"].includes(e.type)&&(e.rodSetup===undefined||validRodSetup(e.rodSetup))&&hook(e.hookBait)&&feed(e.feedBait)&&method(e.method)&&(e.type!=="Net_Change"||["Carp/F1","Silver"].includes(e.category)&&net(e.net)&&net(e.previousNet)));
}
const EXTRA_EVENT_COLUMNS=["Feed_Bait","Keepnet_Number","Previous_Keepnet_Number"];
function extraEventCSV(event){return [csvText(event?.feedBait),event?.net??"",event?.previousNet??""];}
const BAIT_CSV_COLUMNS=["Hook_Baits_Taken","Feed_Baits_Taken","Hook_Bait","Methods_Selected","Fishing_Method"];
function baitCSV(match,event=null) {
    return [csvText((match.matchSetup?.hookBaits??[]).join("; ")),csvText((match.matchSetup?.feedBaits??[]).join("; ")),csvText(event?.hookBait),csvText((match.matchSetup?.methods??[]).join("; ")),csvText(event?.method)];
}

const MATCH_SETUP_COLUMNS=["Match_Type","Venue","Lake","Peg","Water_Clarity","Measured_Start_Water_Temperature_C","Measured_Start_Air_Temperature_C","Keepnet_Limit_lb","Secondary_Category","Secondary_Weight_Threshold_oz"];
function secondaryLabel(match=state){return match?.matchSetup?.secondaryCategory||"Silverfish";}
function setupSecondaryLabel(){return $("setup-secondary-category").value||"Silverfish";}
function renderSecondarySetup(){
    $("setup-secondary-average-label").textContent=setupSecondaryLabel()+" average";
}
function matchSetupCSV(match) {
    const p=match.matchSetup||{};
    return [csvText(p.type),csvText(p.venue),csvText(p.lake),csvText(p.peg),p.clarity??"",p.waterTempC??"",p.airTempC??"",p.keepnetLimitLb??"",csvText(secondaryLabel(match)),p.secondaryThresholdOz??""];
}



const DEFAULT_KEEPNET_LIMIT=50;
const SETUP_STEPS={
    "keepnet-limit":{step:5,min:5,max:Math.floor(Number.MAX_SAFE_INTEGER/5)*5,format:v=>v+" lb"},
    duration:{step:15,min:15,format:v=>Math.floor(v/60)+"h "+String(v%60).padStart(2,"0")+"m"},
    peg:{step:1,min:1,initial:1,format:v=>String(v)},
    carp:{step:4,min:1,max:1600,format:v=>formatWeight(v/16)},
    silver:{step:1,min:1,max:1600,format:v=>formatWeight(v/16)},
    clarity:{step:1,min:1,max:10,initial:5,format:v=>v+" / 10"},
    "water-temp":{step:0.1,min:-10,max:40,initial:10,format:v=>v.toFixed(1)+"°C"},
    "air-temp":{step:0.1,min:-10,max:40,initial:10,format:v=>v.toFixed(1)+"°C"}
};
function setupConfig(key){
    if(key==="duration"&&$("setup-type").value==="test")return {...SETUP_STEPS.duration,min:1};
    return SETUP_STEPS[key];
}
function durationChoice(value,test){
    if(test&&value<=1)return 1;
    return Math.max(15,Math.ceil(value/15)*15);
}
function nextDuration(value,direction,test){
    if(test&&value<=1)return direction>0?15:1;
    if(test&&value<=15&&direction<0)return 1;
    return Math.max(15,(direction>0?Math.floor(value/15)+1:Math.ceil(value/15)-1)*15);
}
function setSetupValue(key,value) {
    const config=setupConfig(key);
    if(key==="duration"&&value!=null)value=durationChoice(value,$("setup-type").value==="test");
    if(key==="peg")$("setup-peg-value").classList.toggle("awaiting-draw",value==null);
    $("setup-"+key).value=value==null?"":String(value);
    $("setup-"+key+"-value").textContent=value==null?(key==="clarity"?"Not assessed":key==="peg"?"Awaiting draw":"—"):config.format(value);
    $("setup-"+key+"-minus").disabled=value!=null&&value<=config.min;
    $("setup-"+key+"-plus").disabled=value!=null&&(config.max!==undefined?value>=config.max:key==="duration"?!Number.isSafeInteger((value+config.step)*60000):key==="peg"&&Number.isFinite(Number(value))&&!Number.isSafeInteger(Number(value)+1));
    const clear=$("setup-"+key+"-clear");
    if(clear)clear.disabled=value==null;
    if(key==="clarity") {
        for(let i=1;i<=10;i++) $("setup-clarity-scale-"+i).classList.toggle("selected",value===i);
    }
}
function adjustSetupValue(key,direction,multiplier=1) {
    if(key==="carp"||key==="silver"){++weightRecallGeneration;$("weight-recall-status").textContent="Average weights adjusted manually."; }
    const config=setupConfig(key),raw=$("setup-"+key).value;
    if(key==="duration"){const next=nextDuration(Number(raw),direction,$("setup-type").value==="test");if(Number.isSafeInteger(next*60000))setSetupValue(key,next);return;}
    const next=raw===""||key==="peg"&&!Number.isSafeInteger(Number(raw))?config.initial:key==="duration"||key==="peg"||key==="keepnet-limit"?Number(raw)+direction*config.step*multiplier:Math.round((Number(raw)+direction*config.step)*10)/10;
    if(!Number.isFinite(next))return;
    const bounded=Math.max(config.min,Math.min(config.max??Infinity,next));
    if(key==="duration"&&!Number.isSafeInteger(bounded*60000)||key==="peg"&&!Number.isSafeInteger(bounded))return;
    setSetupValue(key,bounded);
}
// A tap changes one step. Holding a duration or temperature arrow repeats after 400 ms.
function bindSetupArrow(button,key,direction) {
    let delay=null,repeat=null,repeated=false;
    const stop=()=>{clearTimeout(delay);clearInterval(repeat);delay=null;repeat=null;};
    button.addEventListener("click",event=>{
        if(repeated&&event.detail!==0){repeated=false;return;}
        repeated=false;
        adjustSetupValue(key,direction);
    });
    if(key!=="duration"&&key!=="peg"&&!key.endsWith("-temp"))return;
    button.addEventListener("pointerdown",event=>{
        if(!event.isPrimary||event.button!==0)return;
        stop();repeated=false;
        button.setPointerCapture?.(event.pointerId);
        delay=setTimeout(()=>{
            repeated=true;
            adjustSetupValue(key,direction);
            repeat=setInterval(()=>{
                if(button.disabled||!$("setup-dialog").open){stop();return;}
                adjustSetupValue(key,direction);
            },75);
        },400);
    });
    for(const event of ["pointerup","pointercancel","lostpointercapture"])button.addEventListener(event,stop);
    button.addEventListener("contextmenu",event=>event.preventDefault());
    window.addEventListener("blur",stop);
    $("setup-dialog").addEventListener("close",stop);
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible")stop();});
}
function bindSetupControls() {
    for(const key of Object.keys(SETUP_STEPS)) {
        bindSetupArrow($("setup-"+key+"-minus"),key,-1);
        bindSetupArrow($("setup-"+key+"-plus"),key,1);
        $("setup-"+key+"-clear")?.addEventListener("click",()=>setSetupValue(key,null));
    }
}
function validStartTemperature(value) {
    return value==null || Number.isFinite(value)&&value>=-10&&value<=40&&Math.abs(value*10-Math.round(value*10))<1e-8;
}

function validPreparedMatch(p) {
    return p !== null && typeof p === "object" &&
        ["competition","practice","test"].includes(p.type) &&
        (p.secondaryCategory===undefined||typeof p.secondaryCategory==="string"&&p.secondaryCategory.trim().length>0&&p.secondaryCategory.length<=40)&&
        (p.secondaryThresholdOz==null||Number.isFinite(p.secondaryThresholdOz)&&p.secondaryThresholdOz>0&&p.secondaryThresholdOz<=1600)&&
        ["venue","lake","peg"].every(k => typeof p[k] === "string" && p[k].length <= (k === "peg" ? 30 : 120)) &&
        Number.isSafeInteger(p.duration) && p.duration > 0 && p.duration % (p.type==="test"?60000:900000) === 0 &&
        ["carpAverage","silverAverage"].every(k => Number.isFinite(p[k]) && Number.isInteger(p[k]*16) && p[k]*16 >= 1 && p[k]*16 <= 1600) &&
        (p.clarity === null || Number.isInteger(p.clarity) && p.clarity >= 1 && p.clarity <= 10) &&
        validStartTemperature(p.waterTempC) && validStartTemperature(p.airTempC) && wxDateValid(p.matchDate) && (p.plannedStart===undefined||/^([01]\d|2[0-3]):[0-5]\d$/.test(p.plannedStart)) && wxLocationValid(p) && wxValid(p.weather) &&
        (!Object.hasOwn(p,"keepnetLimitLb")||Number.isSafeInteger(p.keepnetLimitLb)&&p.keepnetLimitLb>=5&&p.keepnetLimitLb%5===0) &&
        ["hookBaits","feedBaits"].every(k=>!Object.hasOwn(p,k)||validBaitList(p[k]))&&(!Object.hasOwn(p,"methods")||validMethods(p.methods));
}

function choicesReady(p){return !!p&&validBaitList(p.hookBaits??[])&&validMethods(p.methods??[])&&p.hookBaits?.length>0&&p.methods?.length>0;}
function pegReady(p) {
    return !!p && (p.type==="test" || /^[1-9]\d*$/.test(p.peg.trim()) && Number.isSafeInteger(Number(p.peg)));
}
function savePreparedMatch(p, remember=true, gps=null) {
    if (matchActive() || resultsPending() || storageBusy || loadFailed || startupRecoveryPending || !validPreparedMatch(p)) return false;
    const previous = preparedMatch, previousLocations=savedLocations;
    preparedMatch = {...p,rememberLocation:remember};
    const same=previous&&locationKey(previous.venue)===locationKey(p.venue)&&locationKey(previous.lake)===locationKey(p.lake)&&wxPostcode(previous.postcode)===wxPostcode(p.postcode);
    preparedMatch.weather=same&&previous.weather?previous.weather:wxNew(p);
    if(wxCoords(gps))preparedMatch.weather={...preparedMatch.weather,coords:gps};
    if (remember && p.venue.trim()) {savedLocations=mergeLocations(savedLocations,[{venue:p.venue,lakes:p.lake.trim()?[p.lake]:[],postcode:wxPostcode(p.postcode)}]);savedLocations=savedLocations.map(v=>locationKey(v.venue)===locationKey(p.venue)&&wxPostcode(v.postcode)!==wxPostcode(p.postcode)?{venue:v.venue,lakes:v.lakes,postcode:wxPostcode(p.postcode)}:v);}
    if (!saveState()) {
        preparedMatch = previous;
        savedLocations = previousLocations;
        updateDisplay();
        return false;
    }
    updateDisplay();
    return true;
}
let wakeLock = null;
let storageBusy = false;
let archivePending = false;
let localSaveFailed = false;
let startupRecoveryPending = true;
let loadFailed = false;

function setStorageBusy(value) {
    storageBusy = value;
    updateDisplay();
}

async function ensureArchived() {
    if (!fishingDB) await openFishingDB();
    if (state.startTime === null || state.endTime === null) return;
    const snapshot = { ...JSON.parse(JSON.stringify(state)), matchId: new Date(state.startTime).toISOString(), archivedAt: Date.now(), dataVersion: 1 };
    const matches = await getAllMatchesFromDB();
    const existing=matches.find(match=>match.matchId===snapshot.matchId);
    if(!existing)await saveMatchToDB(snapshot);
    else if(resultsPending(existing)&&snapshot.results?.status==="confirmed"){
        const {results:oldResults,...oldData}=existing,{results:newResults,...newData}=snapshot;
        if(!sameArchive(oldData,newData))throw Error("Pending match archive differs; confirmation not overwritten");
        await saveMatchToDB(snapshot);
    }else if(resultsPending(snapshot)&&existing.results?.status==="confirmed"){
        const {results:oldResults,...oldData}=existing,{results:newResults,...newData}=snapshot;
        if(!sameArchive(oldData,newData))throw Error("Confirmed archive differs; recovery stopped");
        const previous=state;state={...state,results:existing.results};
        if(!saveState(false)){state=previous;throw Error("Could not recover confirmed results");}
    }
    archivePending = false;
    await updateDatabaseStatus();
}


const INDICATION_TYPES={lostFish:"Lost_Fish",missedBites:"Missed_Bite"};
function indicationList(match,key) {return match[key]??[];}
function validIndications(match) {
    return Object.keys(INDICATION_TYPES).every(key=>!Object.hasOwn(match,key)||
        Array.isArray(match[key])&&(match.startTime!==null||match[key].length===0)&&
        match[key].every(event=>event&&typeof event==="object"&&validTime(event.time)));
}
function hasActivity(match=state) {
    return match.carp.length+match.silver.length+indicationList(match,"lostFish").length+indicationList(match,"missedBites").length+recastList(match).length>0;
}
function canRecordIndication(key) {
    return Object.hasOwn(INDICATION_TYPES,key)&&canRecordFishing();
}
function addIndication(key) {
    if(!canRecordIndication(key))return;
    (state[key]??=[]).push({time:Date.now(),hookBait:currentHookBait(),feedBait:currentFeedBait(),method:currentMethod(),actionOrder:nextActionOrder(),weather:wxSnapshot()});
    saveState();
    updateDisplay();
}
function updateIndicationDisplay() {
    for(const [key,id] of [["lostFish","lost-fish"],["missedBites","missed-bite"]]) {
        const count=indicationList(state,key).length;
        $(id+"-count").textContent=count;
        $(id+"-button").disabled=!canRecordIndication(key);
    }
}
function matchEvents(match) {
    return [
        ...match.carp.map(f=>({...f,category:"Carp/F1",type:"Catch"})),
        ...match.silver.map(f=>({...f,category:match.matchSetup?.secondaryCategory||"Silver",type:"Catch"})),
        ...indicationList(match,"lostFish").map(f=>({...f,type:"Lost_Fish"})),
        ...indicationList(match,"missedBites").map(f=>({...f,type:"Missed_Bite"})),
        ...baitChanges(match).map(f=>({...f,type:"Hook_Bait_Change"})),
        ...(match.tacticChanges??[]),
        ...recastList(match).map(f=>({...f,type:f.kind??"Recast"}))
    ].sort((a,b)=>a.time-b.time||compareActions(a,b));
}
// R22: derive both the rolling BT and the last-action anchor from surviving events.
const BT_EVENT_TYPES=new Set(["Catch","Lost_Fish","Missed_Bite","Cast","Recast"]);
// Preserve the existing cumulative column for compatibility; append explicit rolling fields.
const BT_CSV_COLUMNS=["BT_Interval_Seconds","BT_Running_Average_Seconds","BT_Rolling_Average_Seconds","BT_Actions_Window","BT_Intervals_Used","BT_Window_Source"];
function biteTimeWindow(match){
    if(validBiteTimeActions(match?.biteTimeActions))return match.biteTimeActions;
    if(match?.startTime!=null&&match.endTime===null)return preferences.biteTimeActions;
    return 5;
}
function biteTimeWindowSource(match){
    return validBiteTimeActions(match?.biteTimeActions)?"match_setting":match?.startTime!=null&&match.endTime===null?"current_setting":"legacy_default";
}
function biteTimeSeries(events,startTime,window=5){
    if(!validBiteTimeActions(window))window=5;
    let previous=Number.isFinite(startTime)?startTime:null,totalMs=0,intervals=0,rollingMs=0,average=null,cumulative=null;
    const recent=[];
    const rows=events.map(event=>{
        if(!BT_EVENT_TYPES.has(event.type)||!Number.isFinite(event.time))return ["","","",""];
        if(previous===null){previous=event.time;return ["","","",""];}
        const ms=Math.max(0,event.time-previous);
        previous=event.time;totalMs+=ms;intervals++;
        recent.push(ms);rollingMs+=ms;if(recent.length>window)rollingMs-=recent.shift();
        cumulative=Math.round(totalMs/intervals/1000);
        average=Math.round(rollingMs/recent.length/1000);
        return [Math.round(ms/1000),cumulative,average,recent.length];
    });
    return {rows,average,cumulative,used:recent.length,lastActionTime:previous,window};
}
function biteTimeCSV(match,bt,index=null){
    const row=index===null?["",bt.cumulative??"",bt.average??"",bt.used||""]:bt.rows[index];
    return [row[0],row[1],row[2],bt.window,row[3],biteTimeWindowSource(match)];
}
let displayedBiteTime=null,lastBiteActionTime=null;
function updateBiteTimeDisplay(){
    const bt=biteTimeSeries(matchEvents(state),state.startTime,biteTimeWindow(state)),average=bt.average;
    displayedBiteTime=state.startTime!==null?average:null;
    lastBiteActionTime=state.startTime!==null?bt.lastActionTime:null;
    const ready=state.startTime!==null&&average!==null;
    $("bt-empty").hidden=ready;
    $("bt-value").hidden=!ready;
    $("bt-minutes").textContent=ready?String(Math.floor(average/60)):"";
    $("bt-seconds").textContent=ready?String(average%60).padStart(2,"0"):"";
    $("bite-time").setAttribute("aria-label",ready?"Rolling average bite time "+Math.floor(average/60)+" minutes "+average%60+" seconds, "+bt.used+" of "+bt.window+" action intervals":"Average bite time not yet available");
}
function lastActionTimer(anchor,average,now){
    if(!Number.isFinite(anchor)||!Number.isFinite(now))return {text:"--",overdue:false,seconds:null};
    const seconds=Math.max(0,Math.floor((now-anchor)/1000)),minutes=Math.floor(seconds/60),remainder=String(seconds%60).padStart(2,"0");
    const text=minutes<60?String(minutes).padStart(2,"0")+":"+remainder:formatTime(seconds*1000);
    return {text,overdue:average!==null&&seconds>=Math.max(1,average),seconds};
}
const INDICATION_CSV_COLUMNS=["Event_Number","Event_Timestamp","Match_Total_Lost_Fish","Match_Total_Missed_Bites"];
function indicationCSV(match,event=null,index=null) {
    return [index??"",event?new Date(event.time).toISOString():"",indicationList(match,"lostFish").length,indicationList(match,"missedBites").length];
}
async function abortEmptyMatch() {
    if(!matchActive()||storageBusy||loadFailed||startupRecoveryPending||hasActivity())return false;
    const previous=state,previousDraft=preparedMatch,previousPreferences=preferences;
    const draft=validPreparedMatch(previous.matchSetup??null)?{...previous.matchSetup}:null;
    state={...newMatch(),duration:draft?.duration??previous.duration,carpAverage:previous.carpAverage,silverAverage:previous.silverAverage};
    preparedMatch=draft;
    preferences={...preferences,rodSetup:emptyRodSetup()};
    if(!saveState(false)) {
        state=previous;preparedMatch=previousDraft;preferences=previousPreferences;
        updateDisplay();
        alert("Abort not saved. The match is still active. Keep the app open and retry.");
        return false;
    }
    archivePending=false;
    setStorageBusy(true);
    try {await releaseWakeLock();} finally {setStorageBusy(false);}
    return true;
}

function loadState() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);

        if (saved) {
            const {preparedMatch: draft = null, savedLocations: locations = [], savedMethods: methods = DEFAULT_METHODS, preferences: prefs = FACTORY_PREFS, ...savedState} = JSON.parse(saved);
            if (!validSavedLocations(locations)) throw Error("Invalid saved locations");
            savedLocations=locations;
            if(!validMethods(methods))throw Error("Invalid saved methods");
            savedMethods=mergeMethods(DEFAULT_METHODS,methods);
            if(validPreferences(prefs))preferences={...FACTORY_PREFS,...prefs,windSettings:windUpgrade(prefs.windSettings)};
            else console.warn("Invalid preferences; factory defaults used without changing match data.");
            if (draft !== null && !validPreparedMatch(draft)) throw new Error("Invalid saved draft");
            if (!wxValid(savedState.weather)||!validIndications(savedState)||!validBaitState(savedState)||!validMethodState(savedState)||!validRecastState(savedState)||!validActionState(savedState)||!validNetTactics(savedState)||!validResults(savedState)||(savedState.biteTimeActions!==undefined&&!validBiteTimeActions(savedState.biteTimeActions))) throw Error("Invalid saved event data");
            state = savedState;
            if(matchActive()&&state.recastStartedAt!=null&&state.recastAnchorOrder==null&&!recastList(state).some(e=>e.time===state.recastStartedAt)){state.recastStartedAt=null;state.recastAnchorOrder=null;}
            preparedMatch = draft;
            // Restore temporary weight fields for older saved matches
            state.carpNextWeight = state.carpNextWeight ?? null;
            state.silverNextWeight = state.silverNextWeight ?? null;
            // Convert legacy catches to individual fish records
            ["carp", "silver"].forEach(category => {

                const weightOz = Math.round(
                    state[category + "Average"] * 16
                );

                state[category] = state[category].map(fish => {

                    if (typeof fish === "number") {
                        return {
                            time: fish,
                            weightOz: weightOz
                        };
                    }

                    return fish;
                });
            });
        }

    } catch (error) {
        state = newMatch();
        preparedMatch = null;
        savedLocations = [];
        savedMethods=[...DEFAULT_METHODS];
        preferences={...FACTORY_PREFS};
        loadFailed = true;
        alert("Unable to load saved match data. Existing storage will not be overwritten.");
    }
}

function saveState(notify = true) {
    if (loadFailed) return false;
    const wasFailed = localSaveFailed;
    try {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({...state, preparedMatch, savedLocations,savedMethods,preferences})
        );
        localSaveFailed = false;
        return true;
    } catch (error) {
        localSaveFailed = true;
        if (notify && !wasFailed) alert("Warning: Match data could not be saved locally. Keep the app open and retry.");
        return false;
    }
}

function retryLocalSave() {
    if (localSaveFailed && !storageBusy && !loadFailed && !startupRecoveryPending) {
        saveState(false);
        updateDisplay();
    }
}

async function recoverStartup() {
    if (!fishingDB) await openFishingDB();
    if (matchActive()) {
        const id = new Date(state.startTime).toISOString();
        const archived = (await getAllMatchesFromDB()).find(m => m.matchId === id && m.endTime !== null && Number.isFinite(m.endTime));
        if (archived) {
            const {matchId, archivedAt, dataVersion, ...restored} = archived;
            state = {...newMatch(), ...restored};
            saveState(false);
        }
    }
    startupRecoveryPending = false;
    await ensureArchived();
}

function installStorageControls() {
    const panel = document.createElement("section");
    panel.id = "storage-warning";
    panel.hidden = true;
    panel.style.cssText = "position:sticky;top:0;z-index:20;background:#713f12;color:white;padding:10px;border:2px solid #f59e0b;border-radius:8px";
    panel.innerHTML = '<p id="storage-warning-text" role="alert"></p><button id="retry-local-save" style="min-height:44px;width:100%">Retry local save</button><button id="emergency-export" style="min-height:44px;width:100%">Emergency CSV export</button>';
    document.querySelector("main").prepend(panel);
    $("retry-local-save").addEventListener("click", retryLocalSave);
    $("emergency-export").addEventListener("click", () => exportCSV(true));
}

function formatWeight(weight) {
    const ounces = Math.round(weight * 16);
    const pounds = Math.floor(ounces / 16);
    const remaining = ounces % 16;

    return `${pounds} lb ${remaining} oz`;
}

function formatTime(milliseconds) {
    const seconds = Math.max(
        0,
        Math.floor(milliseconds / 1000)
    );

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remaining = seconds % 60;

    return [hours, minutes, remaining]
        .map(value => String(value).padStart(2, "0"))
        .join(":");
}

function matchActive() {
    return state.startTime !== null &&
           state.endTime === null;
}

function referenceTime() {
    return state.endTime ?? Date.now();
}

function sinceLast(catches) {
    if (catches.length === 0) return "--:--";

    return formatTime(
        referenceTime() -
        catches[catches.length - 1].time
    );
}

function averageInterval(catches) {
    if (catches.length < 2) return "--:--";

    return formatTime(
        (catches[catches.length - 1].time -
         catches[0].time) /
        (catches.length - 1)
    );
}
function totalWeight(catches) {
    const totalOunces = catches.reduce(
        (total, fish) => total + fish.weightOz,
        0
    );

    return totalOunces / 16;
}

let tickContext=null;
let tickEnabled=true;
let lastTickMatch=null,lastTickSecond=null;
try {tickEnabled=localStorage.getItem(STORAGE_KEY+"_TimerTick")!=="off";} catch(error) {}
function unlockTickAudio() {
    if(!tickEnabled)return;
    try {
        const Audio=window.AudioContext||window.webkitAudioContext;
        if(!Audio)return;
        if(!tickContext||tickContext.state==="closed")tickContext=new Audio();
        if(tickContext.state!=="running")tickContext.resume().catch(()=>{});
    } catch(error) {console.log("Timer audio unavailable",error);}
}
function playTimerTick() {
    if(!tickEnabled||!tickContext||tickContext.state!=="running")return;
    try {
        const ctx=tickContext,now=ctx.currentTime;
        const buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.035),ctx.sampleRate);
        const samples=buffer.getChannelData(0);
        for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*Math.exp(-i/(ctx.sampleRate*.007));
        const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
        source.buffer=buffer;filter.type="bandpass";filter.frequency.value=1800;filter.Q.value=.7;
        gain.gain.value=.18;source.connect(filter);filter.connect(gain);gain.connect(ctx.destination);
        source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
        source.start(now);
    } catch(error) {console.log("Timer tick unavailable",error);}
}
function countdownRemaining() {
    return state.startTime===null?(preparedMatch?.duration??state.duration):state.duration-(referenceTime()-state.startTime);
}
const TIMER_MODES=["TIME REMAINING","ACTUAL TIME","TIME SINCE LAST ACTION"];
let timerMode=0,timerMatchStart=null;
function localClockText(date=new Date()){
    return [date.getHours(),date.getMinutes(),date.getSeconds()].map(value=>String(value).padStart(2,"0")).join(":");
}
function toggleTimerDisplay(){timerMode=(timerMode+1)%TIMER_MODES.length;updateTimer();}
function updateTimer() {
    const remaining=countdownRemaining(),seconds=Math.max(0,Math.ceil(remaining/1000));
    const timer=$("timer");
    if(timerMatchStart!==state.startTime){timerMatchStart=state.startTime;timerMode=0;}
    const actionMode=timerMode===2,action=lastActionTimer(lastBiteActionTime,displayedBiteTime,referenceTime());
    $("timer-clock").textContent=actionMode?action.text:timerMode===1?localClockText():formatTime(seconds*1000);
    $("timer-label").textContent=TIMER_MODES[timerMode];
    $("timer-toggle").classList.toggle("last-action-mode",actionMode);
    $("timer-toggle").setAttribute("aria-label",TIMER_MODES[timerMode]+". Tap for "+TIMER_MODES[(timerMode+1)%TIMER_MODES.length]);
    const active=matchActive(),started=state.startTime!==null;
    timer.classList.toggle("timer-action-overdue",actionMode&&action.overdue);
    timer.classList.toggle("timer-final-hour",!actionMode&&started&&remaining>0&&remaining<=3600000);
    timer.classList.toggle("timer-expired",!actionMode&&started&&remaining<=0);
    timer.classList.toggle("timer-flashing",!actionMode&&active&&remaining>0&&remaining<=10000);
    if(active&&remaining>0&&remaining<=10000&&document.visibilityState==="visible"&&!startupRecoveryPending&&!loadFailed) {
        if(lastTickMatch!==state.startTime||lastTickSecond!==seconds) {
            lastTickMatch=state.startTime;lastTickSecond=seconds;
            playTimerTick();
        }
    }
}

function liveStats(m,now,window){
 const start=m.startTime;if(start==null)return null;
 const end=Math.max(start,m.endTime??now),elapsed=end-start,H=3600000,half=H/2;
 const fish=[...m.carp,...m.silver].filter(f=>f.time>=start&&f.time<=end).sort((a,b)=>a.time-b.time);
 const intervals=fish.slice(1).map((f,i)=>(f.time-fish[i].time)/1000).slice(-window);
 const sum=arr=>arr.reduce((n,f)=>n+f.weightOz,0)/16;
 const indications=fish.length+(m.lostFish??[]).length+(m.missedBites??[]).length;
 let momentum=null,trend="Insufficient data";
 if(elapsed>=H){const recent=sum(fish.filter(f=>f.time>end-half)),previous=sum(fish.filter(f=>f.time>end-H&&f.time<=end-half));if(previous===0)trend=recent>0?"Recovery":"No activity";else{momentum=(recent/previous-1)*100;trend=momentum>=20?"Improving":momentum>=5?"Slight improvement":momentum<=-20?"Rapid decline":momentum<=-5?"Declining":"Stable";}}
 const hours=Array.from({length:Math.floor(elapsed/H)},(_,i)=>{const from=start+i*H,to=from+H;return {from,to,weight:sum(fish.filter(f=>f.time>=from&&f.time<to))};});
 const best=hours.reduce((b,x)=>!b||x.weight>b.weight?x:b,null),worst=hours.reduce((b,x)=>!b||x.weight<b.weight?x:b,null);
 return {since:fish.length?(end-fish[fish.length-1].time)/1000:null,average:intervals.length?intervals.reduce((x,y)=>x+y,0)/intervals.length:null,weight:elapsed?sum(fish)*H/elapsed:null,carp:elapsed?m.carp.length*H/elapsed:null,silver:elapsed?m.silver.length*H/elapsed:null,conversion:indications?100*fish.length/indications:null,momentum,trend,best,worst};
}
const LIVE_COLUMNS=["Seconds_Since_Last_Catch","Rolling_Catch_Interval_Seconds","Estimated_Lb_Per_Hour","Carp_Per_Hour","Silver_Per_Hour","Bite_Conversion_Pct","Catch_Momentum_Pct","Catch_Momentum_Status","Best_Hour_Start","Best_Hour_Lb","Worst_Hour_Start","Worst_Hour_Lb"];
function liveCSV(m){const x=liveStats(m,m.endTime??Date.now(),biteTimeWindow(m));return x?[x.since,x.average,x.weight,x.carp,x.silver,x.conversion,x.momentum,x.trend,x.best?new Date(x.best.from).toISOString():"",x.best?.weight,x.worst?new Date(x.worst.from).toISOString():"",x.worst?.weight].map(v=>typeof v==="number"?Number(v.toFixed(2)):v??""):Array(LIVE_COLUMNS.length).fill("");}
function renderLiveStats(){const x=liveStats(state,Date.now(),biteTimeWindow(state)),num=(v,s="")=>v==null?"—":v.toFixed(1)+s,clock=v=>v==null?"—":Math.floor(v/60)+":"+String(Math.floor(v%60)).padStart(2,"0"),hour=v=>v?formatWeight(v.weight)+" · "+new Date(v.from).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})+"–"+new Date(v.to).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}):"—";const values=x?[clock(x.since),clock(x.average),num(x.weight," lb"),num(x.carp),num(x.silver),x.trend+(x.momentum==null?"":" "+num(x.momentum,"%")),num(x.conversion,"%"),hour(x.best),hour(x.worst)]:Array(9).fill("—");values.forEach((v,i)=>$("live-stat-"+i).textContent=v);$("live-stat-5").style.color=x?.momentum>=20?"#4ade80":x?.momentum>=5?"#a3e635":x?.momentum<=-20?"#f87171":x?.momentum<=-5?"#fb923c":x?.momentum!=null?"#facc15":"";$("live-window").textContent="Last "+biteTimeWindow(state)+" catch intervals; landed fish only. Best/worst: completed match hours.";}
function updateDisplay() {
    const secondary=state.startTime===null?(preparedMatch?.secondaryCategory||"Silverfish"):secondaryLabel();
    $("add-silver").querySelector(".catch-label").textContent=secondary.toUpperCase();
    $("silver-net").setAttribute("aria-label",secondary+" keepnet");
    $("secondary-net-label").textContent=secondary+" NET ";
    $("secondary-hour-label").textContent=secondary+" per hour";
    renderLiveStats();
    if(!matchActive()||!alertPrefs().enabled)$("weather-alert-banner").hidden=true;
    const prediction=predictWeight(state,Date.now(),predictionProfile(state));
    $("projected-weight").textContent=prediction.weight===null?"-- lb -- oz":formatWeight(prediction.weight);
    $("prediction-hint").textContent=state.startTime===null?"Starts after 15 minutes":state.endTime!==null?"Final estimated catch weight":prediction.weight===null?"Waiting for sufficient match progress":"Expected catch share: "+prediction.expected.toFixed(1)+"%";
    applyButtonVisibility();
    wxRender();
    $("export-weather").disabled=matchActive()||resultsPending()||storageBusy||state.endTime===null;$("export-all-weather").disabled=matchActive()||resultsPending()||storageBusy;
           $("carp-average").textContent =
        formatWeight(
            state.carpNextWeight ?? state.carpAverage
        );

    $("silver-average").textContent =
        formatWeight(
            state.silverNextWeight ?? state.silverAverage
        );

    $("carp-average").classList.toggle(
        "temporary-weight",
        state.carpNextWeight !== null
    );

    $("silver-average").classList.toggle(
        "temporary-weight",
        state.silverNextWeight !== null
    );
    const carpCount = state.carp.length;
    const silverCount = state.silver.length;

    const carpWeight = totalWeight(state.carp);
const silverWeight = totalWeight(state.silver);

    $("combined-weight").textContent =
        formatWeight(carpWeight + silverWeight);

    $("total-fish").textContent =
        `${carpCount + silverCount} Fish`;
    updateIndicationDisplay();
    updateHookBaitDisplay();
    updateMethodDisplay();
    updateFeedBaitDisplay();
    updateNetDisplay();
    updateRecastDisplay();
    updateUndoDisplay();
    updateBiteTimeDisplay();
    $("fishing-selection-hint").hidden=!matchActive()||canRecordFishing();
    $("fishing-selection-hint").textContent=!availableHookBaits().length||!availableMethods().length?"This older match has no hook bait or method choices. You can undo or end it, but cannot record new catches or indications.":"Select a current hook bait and fishing method below to enable fishing buttons.";


    let remaining = state.duration;

    if (state.startTime !== null) {
        remaining =
            state.duration -
            (referenceTime() - state.startTime);
    }

    updateTimer();

    $("start-match").textContent =
        matchActive() ? "Match Running" : "Start Match";

    const waitingForPeg = !matchActive() && !!preparedMatch && !pegReady(preparedMatch);
    const waitingForChoices = !matchActive() && !!preparedMatch && !choicesReady(preparedMatch);
    const pending=resultsPending(),waiting=!pending&&(waitingForPeg||waitingForChoices);
    $("start-match").disabled = !pegReady(preparedMatch)||!choicesReady(preparedMatch)||matchActive()||pending||storageBusy||loadFailed||startupRecoveryPending;
    $("add-carp").disabled = !canRecordFishing();
    $("add-silver").disabled = !canRecordFishing();
    for(const k of NET_CATEGORIES)for(const suffix of ["minus","plus"])$(k+"-weight-"+suffix).disabled=state.endTime!==null||storageBusy||loadFailed||startupRecoveryPending;
    $("end-match").disabled = storageBusy || loadFailed || startupRecoveryPending || waiting;
    $("end-match").textContent = matchActive() ? "End Match" : pending ? "Awaiting Confirmation" : waitingForPeg ? "Awaiting peg draw" : waitingForChoices ? "Select bait and method" : preparedMatch ? "Start Match" : "Pre-Match Setup";
    $("end-match").classList.toggle("waiting-peg",waiting);
    $("end-match").classList.toggle("awaiting-confirmation",pending);
    $("end-match").classList.toggle("awaiting-draw",!pending&&waitingForPeg);
    $("peg-waiting").classList.toggle("awaiting-draw",waitingForPeg);
    $("end-match").style.backgroundColor = matchActive() ? "#b52c32" : pending ? "#b45309" : waiting ? "#76501b" : preparedMatch ? "#218c4e" : "#286eb5";
    $("peg-waiting").hidden=!waiting;
    $("peg-waiting").textContent=waitingForPeg?"Awaiting peg draw — open Pre-Match Details to select your peg.":"Open Pre-Match Details and choose at least one hook bait and fishing method." ;
    $("edit-setup").hidden = matchActive() || pending || !preparedMatch;
    $("edit-setup").style.display = $("edit-setup").hidden ? "none" : "";
    $("edit-setup").disabled = storageBusy || loadFailed || startupRecoveryPending;
    $("settings-button").disabled = storageBusy;
    if ($("create-backup")) $("create-backup").disabled = storageBusy || loadFailed || startupRecoveryPending;
    if ($("create-settings-backup")) $("create-settings-backup").disabled = storageBusy || loadFailed || startupRecoveryPending;
    if ($("clear-test-history")) $("clear-test-history").disabled=storageBusy||matchActive()||pending||loadFailed||startupRecoveryPending||localSaveFailed;
    if ($("restore-backup")) $("restore-backup").disabled = storageBusy || matchActive() || pending || loadFailed || startupRecoveryPending || localSaveFailed;
$("export-match").disabled =
    state.endTime === null || pending || storageBusy;

$("export-all-matches").disabled =
    matchActive() || pending || storageBusy;
    const warning = $("storage-warning");
    if (warning) {
        warning.hidden = !(localSaveFailed || loadFailed || startupRecoveryPending && !storageBusy);
        $("storage-warning-text").textContent = loadFailed ? "Saved data could not be read. Do not clear storage." : startupRecoveryPending ? "History recovery failed. Reopen the app to retry." : "Unsaved match data — keep app open. Automatic retry every 5 seconds.";
        $("retry-local-save").disabled = storageBusy || loadFailed || startupRecoveryPending;
        $("emergency-export").disabled = storageBusy || state.startTime === null || !localSaveFailed;
    }
    if (loadFailed || startupRecoveryPending && !storageBusy) {
        $("app-status").textContent = "Storage recovery required";
    } else if (storageBusy) {
        $("app-status").textContent = "Saving / checking match history…";
    } else if (localSaveFailed) {
        $("app-status").textContent = "Warning — local save failed; keep app open";
    } else if (archivePending) {
        $("app-status").textContent = "History save pending — retry using Export All or Start Match";
    } else if (matchActive()) {
        $("app-status").textContent =
            remaining <= 0
                ? "Match time reached — end match manually"
                : "Match active — data saved locally";
    } else if (pending) {
        $("app-status").textContent="Match ended — awaiting official results";
    } else if (state.endTime !== null) {
        $("app-status").textContent =
            state.results?.status==="confirmed"?"Confirmed: "+formatWeight(state.results.ownOz/16)+(state.results.position!=null?" · Position "+state.results.position:"")+" — export your results":"Match completed — export your results";
    } else {
        $("app-status").textContent =
            "Ready to start match";
    }
}

async function requestWakeLock() {
    let indicator = document.getElementById("wake-lock-status");

    if (!indicator) {
        indicator = document.createElement("p");
        indicator.id = "wake-lock-status";
        indicator.style.fontSize = "14px";
        indicator.style.fontWeight = "bold";
        document.querySelector("footer").appendChild(indicator);
    }

    if (!("wakeLock" in navigator)) {
        indicator.textContent = "⚪ Screen wake lock unsupported";
        return;
    }

    if (!matchActive()) {
        indicator.textContent = "⚪ Waiting for match to start";
        return;
    }

    if (document.visibilityState !== "visible") {
        return;
    }

    try {
        if (!wakeLock || wakeLock.released) {
            wakeLock = await navigator.wakeLock.request("screen");

            wakeLock.addEventListener("release", () => {
                indicator.textContent = "🟠 Screen wake lock released";
            });
        }

        indicator.textContent = "🟢 Screen wake lock active";

    } catch (error) {
        indicator.textContent =
            "🔴 Wake lock failed: " +
            error.name + " - " + error.message;
    }
}

async function releaseWakeLock() {
    if (wakeLock) {
        try {
            await wakeLock.release();
        } catch (error) {
            console.log(error);
        }

        wakeLock = null;
    }
}

async function startMatch() {
    if (!pegReady(preparedMatch) || !choicesReady(preparedMatch) || matchActive() || resultsPending() || storageBusy || loadFailed || startupRecoveryPending) return;
    unlockTickAudio();
    setStorageBusy(true);
    try {
        if (state.endTime !== null) {
            await ensureArchived();
            if (!confirm("Previous match saved to history. Start a new match?")) return;
        }
        const previous = state;
        const previousDraft = preparedMatch;
        state = newMatch();
                if (preparedMatch) {
            state.duration = preparedMatch.duration;
            state.carpAverage = preparedMatch.carpAverage;
            state.silverAverage = preparedMatch.silverAverage;
            const {weather,...setup}=preparedMatch;state.matchSetup={...setup,keepnetLimitLb:preparedMatch.keepnetLimitLb??DEFAULT_KEEPNET_LIMIT};state.weather=weather??wxNew(setup);
        }
        state.startTime = Date.now();
        state.biteTimeActions=preferences.biteTimeActions;
        state.predictionProfile=[...(preferences.predictionProfile??DEFAULT_PREDICTION)];
        state.hookBait=availableHookBaits()[0]??null;
        state.feedBait=availableFeedBaits()[0]??null;
        state.method=availableMethods()[0]??null;
        state.activeNets={carp:1,silver:1};
        state.netCounts={carp:preferences.carpNetCount,silver:preferences.silverNetCount};
        if(state.weather){const m=wxManual(state.weather);if(state.matchSetup.airTempC!=null||state.matchSetup.waterTempC!=null){const at=state.startTime;state.weather={...state.weather,manual:[...state.weather.manual,{at,pressure:m.pressure??null,pressureAt:m.pressureAt??null,air:state.matchSetup.airTempC??m.air??null,airAt:state.matchSetup.airTempC!=null?at:m.airAt??null,water:state.matchSetup.waterTempC??m.water??null,waterAt:state.matchSetup.waterTempC!=null?at:m.waterAt??null}]};}}
        recordTactic("Starting_Tactics",{rodSetup:preferences.rodSetup??emptyRodSetup()},state.startTime);
        preparedMatch = null;
        if (!saveState()) {
            state = previous;
            preparedMatch = previousDraft;
            return;
        }
        requestWakeLock();
        noteScreenActivity();
        setTimeout(wxStart,0);
    } catch (error) {
        archivePending = state.endTime !== null;
        console.error("Match protection error:", error);
        alert("Unable to archive previous match. Existing data retained; export the current match and retry.");
    } finally {
        setStorageBusy(false);
    }
}

function addCatch(category) {
    if (!["carp","silver"].includes(category)||!canRecordFishing()) return;

    const averageKey = category + "Average";
    const nextWeightKey = category + "NextWeight";

    const weightOz = Math.round(
        (state[nextWeightKey] ?? state[averageKey]) * 16
    );

    state[category].push({
        time: Date.now(),
        weightOz: weightOz,
        net:currentNet(category),
        hookBait:currentHookBait(),feedBait:currentFeedBait(),method:currentMethod(),actionOrder:nextActionOrder(),weather:wxSnapshot()
    });

    // Reset next fish weight to the default average
    state[nextWeightKey] = null;

    saveState();
    updateDisplay();
}


async function endMatch() {
    if (!matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;
    if (!hasActivity()) {
        if (!$("empty-match-dialog").open) $("empty-match-dialog").showModal();
        return;
    }
    if (!confirm("Are you sure you want to end the match?")) return;
    return finishMatch();
}

async function finishMatch() {
    if (!matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;
    setStorageBusy(true);
    const previous=state,previousPreferences=preferences;
    state={...state,biteTimeActions:biteTimeWindow(state),endTime:Date.now(),results:{status:"pending"}};
    preferences={...preferences,rodSetup:emptyRodSetup()};
    if(!saveState()){state=previous;preferences=previousPreferences;setStorageBusy(false);return;}
    archivePending = true;
    releaseWakeLock();
    try {
        await ensureArchived();
    } catch (error) {
        console.error("Match archive failed:", error);
        alert("History backup failed. Match end is saved locally. Confirm results to retry history backup; you can also create a full backup.");
    } finally {
        setStorageBusy(false);
    }
}

/* Official weigh-in entry. Blank optional fields differ from an explicit zero. */
function readResultWeight(lb,oz){
    lb=String(lb).trim();oz=String(oz).trim();
    if(!lb&&!oz)return null;
    if((lb&&!/^\d+$/.test(lb))||(oz&&!/^\d+$/.test(oz))||Number(oz)>15)throw Error("Enter whole pounds and 0–15 ounces.");
    const total=Number(lb)*16+Number(oz);if(!validResultOz(total))throw Error("Weight is outside the supported range.");return total;
}
function resultPosition(raw){
    raw=String(raw).trim();if(!raw)return null;
    const n=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<1)throw Error("Enter a positive whole finishing position or leave it blank.");return n;
}
function buildResults(ownOz,position,topOz,confirmedAt){
    return {status:"confirmed",ownOz,position,topOz:topOz.map((v,i)=>position===i+1?ownOz:v),confirmedAt};
}
function weightCorrection(m,ownOz){
    const count=m.carp.length+m.silver.length;
    const sum=a=>a.reduce((n,f)=>n+f.weightOz,0);
    const carpOz=sum(m.carp),silverOz=sum(m.silver),estimatedOz=carpOz+silverOz;
    const factor=estimatedOz>0?ownOz/estimatedOz:null;
    const average=(oz,n)=>n?oz/n:null;
    const carpAverageOz=average(carpOz,m.carp.length),silverAverageOz=average(silverOz,m.silver.length);
    const corrected=v=>v===null||factor===null?null:v*factor;
    return {estimatedOz,ownOz,count,factor,overallAverageOz:average(ownOz,count),carpAverageOz,silverAverageOz,correctedCarpAverageOz:corrected(carpAverageOz),correctedSilverAverageOz:corrected(silverAverageOz)};
}
function renderWeightCorrection(){
    const el=$("result-correction");el.textContent="";
    let own;try{own=readResultWeight($("result-own-lb").value,$("result-own-oz").value);}catch{return;}
    if(own===null)return;
    const c=weightCorrection(state,own);
    const fmt=v=>{if(v===null)return "N/A";const oz=Math.round(v*100)/100;return Math.floor(oz/16)+" lb "+Number((oz%16).toFixed(2))+" oz";};
    el.textContent="Confirmed weight: "+fmt(own)+" | Overall average: "+fmt(c.overallAverageOz)+" | Correction: "+(c.factor===null?"N/A":((c.factor-1)*100).toFixed(2)+"%")+" | Carp/F1s: "+fmt(c.carpAverageOz)+" → "+fmt(c.correctedCarpAverageOz)+" | "+secondaryLabel()+": "+fmt(c.silverAverageOz)+" → "+fmt(c.correctedSilverAverageOz)+". Category averages are proportional estimates.";
}
const RESULT_KEYS=["own","first","second","third"];
let resultManualWeights=[["",""],["",""],["",""]],resultLinked=-1;
function selectedResultPosition(){const v=$("result-position").value;return resultPosition(v==="other"?$("result-other-position").value:v);}
function renderResultLink(){
    renderWeightCorrection();
    $("result-other-position-label").hidden=$("result-position").value!=="other";
    let position=null;try{position=selectedResultPosition();}catch{}
    const next=position>=1&&position<=3?position-1:-1;
    if(resultLinked!==next){
        if(resultLinked>=0){const k=RESULT_KEYS[resultLinked+1];for(const [j,u] of ["lb","oz"].entries())$("result-"+k+"-"+u).value=resultManualWeights[resultLinked][j];}
        if(next>=0){const k=RESULT_KEYS[next+1];resultManualWeights[next]=["lb","oz"].map(u=>$("result-"+k+"-"+u).value);}
        resultLinked=next;
    }
    for(let i=0;i<3;i++){
        const k=RESULT_KEYS[i+1],linked=i===next;
        $("result-"+k+"-linked").hidden=!linked;
        for(const u of ["lb","oz"]){const el=$("result-"+k+"-"+u);el.disabled=linked;if(linked)el.value=$("result-own-"+u).value;}
    }
}
function openMatchResults(){
    if(!resultsPending()||storageBusy||loadFailed||startupRecoveryPending)return;
    for(const input of $("result-rating").querySelectorAll("input"))input.checked=false;
    resultLinked=-1;resultManualWeights=[["",""],["",""],["",""]];
    for(const k of RESULT_KEYS)for(const u of ["lb","oz"])$("result-"+k+"-"+u).value="";
    $("result-position").value="";$("result-other-position").value="";$("result-error").textContent="";
    $("result-estimated").textContent=formatWeight(totalWeight(state.carp)+totalWeight(state.silver));
    $("report-notes").value=state.results?.report?.notes??"";$("report-draft").value=state.results?.report?.draft??"";$("report-status").textContent="";
    renderResultLink();$("match-results-dialog").showModal();
}
async function confirmMatchResults(){
    if(!resultsPending()||storageBusy||loadFailed||startupRecoveryPending)return;
    let result;
    try{
        const read=k=>readResultWeight($("result-"+k+"-lb").value,$("result-"+k+"-oz").value);
        const own=read("own");if(own===null)throw Error("Enter your confirmed weight, including 0 for a blank match.");
        const position=selectedResultPosition();
        if($("result-position").value==="other"&&(position===null||position<4))throw Error("Enter a finishing position of 4 or lower in the rankings.");
        result=buildResults(own,position,RESULT_KEYS.slice(1).map((k,i)=>position===i+1?own:read(k)),Date.now());
        result.report=readMatchReport();
        result.weightCorrection=weightCorrection(state,own);
        const rating=$("result-rating").querySelector("input:checked");result.rating=rating?Number(rating.value):null;
        if(!validResults({...state,results:result}))throw Error("Invalid match results.");
    }catch(e){$("result-error").textContent=e.message;return;}
    setStorageBusy(true);
    const previous=state;state={...state,results:result};
    if(!saveState(false)){state=previous;$("result-error").textContent="Results could not be saved. Please retry.";setStorageBusy(false);return;}
    archivePending=true;
    $("match-results-dialog").close();
    try{await ensureArchived();}catch(e){alert("Confirmed results saved locally, but history backup failed. Retry Export All Matches or create a full backup.");}
    finally{setStorageBusy(false);}
}
function matchZipParts(files){
 const enc=new TextEncoder(),parts=[],central=[];let offset=0,centralSize=0;
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const header=(n)=>{const b=new Uint8Array(n),v=new DataView(b.buffer);return {b,u16:(o,x)=>v.setUint16(o,x,true),u32:(o,x)=>v.setUint32(o,x,true)};};
 for(const [name,content] of Object.entries(files)){const n=enc.encode(name),d=enc.encode(content),sum=crc(d),l=header(30),c=header(46);l.u32(0,0x04034b50);l.u16(4,20);l.u16(6,0x800);l.u16(12,33);l.u32(14,sum);l.u32(18,d.length);l.u32(22,d.length);l.u16(26,n.length);c.u32(0,0x02014b50);c.u16(4,20);c.u16(6,20);c.u16(8,0x800);c.u16(14,33);c.u32(16,sum);c.u32(20,d.length);c.u32(24,d.length);c.u16(28,n.length);c.u32(42,offset);parts.push(l.b,n,d);central.push(c.b,n);offset+=30+n.length+d.length;centralSize+=46+n.length;}
 const e=header(22),count=Object.keys(files).length;e.u32(0,0x06054b50);e.u16(8,count);e.u16(10,count);e.u32(12,centralSize);e.u32(16,offset);return [...parts,...central,e.b];
}
function exportMatchBundle(match = state){if(storageBusy||matchActive()||resultsPending(match)||match.startTime===null||match.endTime===null)return;try{const csv=exportCSV(false,true,match),weather=wxExport([match],true);if(typeof csv!=="string"||typeof weather!=="string")throw Error("Export data unavailable");const blob=new Blob(matchZipParts({"Match.csv":csv,"Weather.csv":weather,"Match_Data.json":JSON.stringify(match,null,2),"README.txt":"ProMatchClicker DEV R58 match analysis export. Times are UTC ISO timestamps or Unix milliseconds in JSON. Catch weights are estimates unless confirmed. Weather forecasts are not measured observations. Missing weather values are blank. External Elitech logs and audio transcripts are not included. This is not a full app backup."}),{type:"application/zip"});const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="ProMatchClicker_DEV_Match_"+new Date(match.startTime).toISOString().replace(/[:.]/g,"-")+".zip";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){alert("Match export failed: "+e.message);}}
function exportCSV(emergency = false, returnText = false, match = state) {
    emergency = emergency === true;
    if (storageBusy || (resultsPending()||matchActive()) && !(emergency && localSaveFailed)) return;
    if (match.startTime === null) {
        alert("No match data to export.");
        return;
    }

    const events=matchEvents(match);
    const rodData=rodRows(events);
    const bt=biteTimeSeries(events,match.startTime,biteTimeWindow(match));
    const common=[new Date(match.startTime).toISOString(),match.endTime!==null?new Date(match.endTime).toISOString():""];
    const rows=[["Match_Start","Match_End","Catch_Number","Catch_Timestamp","Category","Estimated_Weight_lb","Elapsed_Seconds",...MATCH_SETUP_COLUMNS,"Record_Type",...INDICATION_CSV_COLUMNS,...BAIT_CSV_COLUMNS,...WX_EVENT_COLUMNS,...EXTRA_EVENT_COLUMNS,...BT_CSV_COLUMNS,...RESULT_CSV_COLUMNS,...LIVE_COLUMNS,"Prediction_1_Pct","Prediction_2_Pct","Prediction_3_Pct","Prediction_4_Pct","Prediction_5_Pct","Prediction_Expected_Pct","Projected_Final_Lb","Weather_Alerts_JSON",...ROD_CSV_COLUMNS].join(",")];
    let catchNumber=0;
    events.forEach((event,index)=>{
        const caught=event.type==="Catch";
        rows.push([...common,caught?++catchNumber:"",caught?new Date(event.time).toISOString():"",csvText(event.category??""),caught?event.weightOz/16:"",Math.floor((event.time-match.startTime)/1000),...matchSetupCSV(match),event.type,...indicationCSV(match,event,index+1),...baitCSV(match,event),...wxEventCSV(event),...extraEventCSV(event),...biteTimeCSV(match,bt,index),...resultCSV(match),...liveCSV(match),...predictionCSV(match),alertCSV(match),...rodData[index]].join(","));
    });
    if(!events.length)rows.push([...common,"","","","","",...matchSetupCSV(match),"Match_Summary",...indicationCSV(match),...baitCSV(match),...wxEventCSV(null,match),...extraEventCSV(null),...biteTimeCSV(match,bt),...resultCSV(match),...liveCSV(match),...predictionCSV(match),alertCSV(match),...Array(8).fill("")].join(","));

    if(returnText)return rows.join("\r\n");
    const blob = new Blob(
        [rows.join("\r\n")],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        (emergency ? "ProMatchClicker_DEV_Emergency_" : "ProMatchClicker_DEV_") +
        new Date(match.startTime)
            .toISOString()
            .replace(/[:.]/g, "-") +
        ".csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportAllMatches() {
    if (storageBusy) return;

    if (matchActive()||resultsPending()) {
        alert("Please finish and confirm your current match before exporting.");
        return;
    }

    setStorageBusy(true);
    try {
        await ensureArchived();
        const matches = await getAllMatchesFromDB();

        if (matches.length === 0) {
            alert("No completed matches stored.");
            return;
        }

        matches.sort((a, b) => a.startTime - b.startTime);

        const rows = [[
            "Match_ID",
            "Match_Start",
            "Match_End",
            "Match_Duration_Seconds",
            "Catch_Number",
            "Catch_Timestamp",
            "Category",
            "Estimated_Weight_lb",
            "Estimated_Weight_oz",
            "Elapsed_Seconds",
            "Match_Total_Fish",
            "Match_Total_Weight_lb",
            "Record_Type",
            ...MATCH_SETUP_COLUMNS,
            ...INDICATION_CSV_COLUMNS,
            ...BAIT_CSV_COLUMNS,...WX_EVENT_COLUMNS,...EXTRA_EVENT_COLUMNS,...BT_CSV_COLUMNS,...RESULT_CSV_COLUMNS,...LIVE_COLUMNS,"Prediction_1_Pct","Prediction_2_Pct","Prediction_3_Pct","Prediction_4_Pct","Prediction_5_Pct","Prediction_Expected_Pct","Projected_Final_Lb","Weather_Alerts_JSON",...ROD_CSV_COLUMNS
        ].join(",")];

        matches.forEach(match => {

            const events=matchEvents(match);
            const rodData=rodRows(events);
    const bt=biteTimeSeries(events,match.startTime,biteTimeWindow(match));
            const totalFish=match.carp.length+match.silver.length;
            const totalOz=[...match.carp,...match.silver].reduce((total,fish)=>total+fish.weightOz,0);
            const common=[match.matchId,new Date(match.startTime).toISOString(),new Date(match.endTime).toISOString(),Math.floor((match.endTime-match.startTime)/1000)];
            rows.push([...common,"","","","","","",totalFish,totalOz/16,"Match_Summary",...matchSetupCSV(match),...indicationCSV(match),...baitCSV(match),...wxEventCSV(null,match),...extraEventCSV(null),...biteTimeCSV(match,bt),...resultCSV(match),...liveCSV(match),...predictionCSV(match),alertCSV(match),...Array(8).fill("")].join(","));
            let catchNumber=0;
            events.forEach((event,index)=>{
                const caught=event.type==="Catch";
                rows.push([...common,caught?++catchNumber:"",caught?new Date(event.time).toISOString():"",csvText(event.category??""),caught?event.weightOz/16:"",caught?event.weightOz:"",Math.floor((event.time-match.startTime)/1000),totalFish,totalOz/16,event.type,...matchSetupCSV(match),...indicationCSV(match,event,index+1),...baitCSV(match,event),...wxEventCSV(event),...extraEventCSV(event),...biteTimeCSV(match,bt,index),...resultCSV(match),...liveCSV(match),...predictionCSV(match),alertCSV(match),...rodData[index]].join(","));
            });
        });

        const blob = new Blob(
            [rows.join("\r\n")],
            { type: "text/csv;charset=utf-8;" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;

        link.download =
            "ProMatchClicker_DEV_All_Matches_" +
            new Date().toISOString().replace(/[:.]/g, "-") +
            ".csv";

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);

    } catch (error) {

        console.error("Cumulative export failed:", error);

        alert("Unable to export match history. Please try again.");
    } finally {
        setStorageBusy(false);
    }
}
function adjustWeight(category, direction) {
    if (state.endTime!==null||storageBusy || loadFailed || startupRecoveryPending) return;
    const averageKey = category + "Average";
    const nextWeightKey = category + "NextWeight";

    const stepOz = category === "carp" ? 4 : 1;

    const averageOz = Math.round(
        state[averageKey] * 16
    );

    const currentOz = Math.round(
        (state[nextWeightKey] ?? state[averageKey]) * 16
    );

    const newOz = Math.max(
        stepOz,
        currentOz + direction * stepOz
    );

    const next=newOz===averageOz?null:newOz/16;
    if(state[nextWeightKey]===next)return;
    state[nextWeightKey]=next;

    saveState();
    updateDisplay();
}
function bindNextWeightHold(button,category,direction){
    let delay=null,repeat=null,repeated=false;
    const stop=()=>{clearTimeout(delay);clearInterval(repeat);delay=repeat=null;};
    const step=()=>{if(button.disabled||storageBusy||loadFailed||startupRecoveryPending||document.visibilityState!=="visible"||document.querySelector("dialog[open]")){stop();return false;}adjustWeight(category,direction);return true;};
    button.addEventListener("click",event=>{if(repeated&&event.detail!==0){repeated=false;return;}repeated=false;step();});
    button.addEventListener("pointerdown",event=>{
        if(!event.isPrimary||event.button!==0)return;
        stop();repeated=false;button.setPointerCapture?.(event.pointerId);
        delay=setTimeout(()=>{repeated=true;if(step())repeat=setInterval(step,120);},400);
    });
    for(const name of ["pointerup","pointercancel","lostpointercapture","pointerleave"])button.addEventListener(name,stop);
    button.addEventListener("contextmenu",event=>event.preventDefault());
    window.addEventListener("blur",stop);
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible")stop();});
}
function lockAverageWeight(category) {
    if (state.endTime!==null||storageBusy || loadFailed || startupRecoveryPending) return;
    const averageKey = category + "Average";
    const nextWeightKey = category + "NextWeight";

    if (state[nextWeightKey] === null) return;

    // Save the temporary weight as the new default
    state[averageKey] = state[nextWeightKey];

    // Clear the temporary adjustment
    state[nextWeightKey] = null;

    saveState();
    updateDisplay();

    // Show temporary lock confirmation
    const element = $(category + "-average");

    element.classList.add("weight-locked");

    clearTimeout(element.lockTimer);

    element.lockTimer = setTimeout(() => {
        element.classList.remove("weight-locked");
    }, 2000);
}

function setupWeightLongPress(category) {
    const element = $(category + "-average");

    let pressTimer = null;
    let startX = 0;
    let startY = 0;

    function cancelPress() {
        clearTimeout(pressTimer);
        pressTimer = null;
    }

    element.addEventListener("pointerdown", event => {
        if (!event.isPrimary || event.button !== 0) return;

        cancelPress();

        startX = event.clientX;
        startY = event.clientY;

        pressTimer = setTimeout(() => {
            pressTimer = null;
            lockAverageWeight(category);
        }, 1000);
    });

    element.addEventListener("pointermove", event => {
        if (
            Math.abs(event.clientX - startX) > 10 ||
            Math.abs(event.clientY - startY) > 10
        ) {
            cancelPress();
        }
    });

    element.addEventListener("pointerup", cancelPress);
    element.addEventListener("pointerleave", cancelPress);
    element.addEventListener("pointercancel", cancelPress);

    element.addEventListener("contextmenu", event => {
        event.preventDefault();
    });
}
const AUTO_RETURN_OPTIONS=[0,2,5,10,15,30,60];
let autoReturnSeconds=10;
try{const raw=localStorage.getItem(STORAGE_KEY+"_AutoReturn");if(raw!==null&&AUTO_RETURN_OPTIONS.includes(Number(raw)))autoReturnSeconds=Number(raw);}catch(error){}
let lastScreenActivity=Date.now();
const screenPointers=new Set();
function noteScreenActivity(){lastScreenActivity=Date.now();}
function autoReturnDue(now,scrollY,blocked,interacting){
    return autoReturnSeconds>0&&scrollY>2&&!blocked&&!interacting&&now-lastScreenActivity>=autoReturnSeconds*1000;
}
function checkAutoReturn(){
    const blocked=!matchActive()||storageBusy||loadFailed||startupRecoveryPending||document.visibilityState!=="visible"||!!document.querySelector("dialog[open],#resume-match");
    const y=window.scrollY??window.pageYOffset??0;
    if(blocked||y<=2||screenPointers.size){noteScreenActivity();return;}
    if(autoReturnDue(Date.now(),y,blocked,screenPointers.size>0)){
        noteScreenActivity();
        window.scrollTo({top:0,behavior:"smooth"});
    }
}
function bindAutoReturn(){
    const setting=$("auto-return-seconds");setting.value=String(autoReturnSeconds);
    setting.addEventListener("change",()=>{
        const value=Number(setting.value);if(!AUTO_RETURN_OPTIONS.includes(value))return;
        autoReturnSeconds=value;noteScreenActivity();
        try{localStorage.setItem(STORAGE_KEY+"_AutoReturn",String(value));}catch(error){alert("Auto-return preference could not be saved; applies for this session only.");}
    });
    for(const event of ["scroll","wheel","keydown","click","pointermove"])window.addEventListener(event,noteScreenActivity,{passive:true});
    window.addEventListener("pointerdown",event=>{screenPointers.add(event.pointerId);noteScreenActivity();},{passive:true});
    for(const event of ["pointerup","pointercancel"])window.addEventListener(event,e=>{screenPointers.delete(e.pointerId);noteScreenActivity();},{passive:true});
    window.addEventListener("blur",()=>{screenPointers.clear();noteScreenActivity();});
    document.addEventListener("visibilitychange",()=>{screenPointers.clear();noteScreenActivity();});
    setInterval(checkAutoReturn,250);
}
function showResumeMatch() {
    if (!matchActive()) return;

    const fishCount = state.carp.length + state.silver.length;

    const weight =
    totalWeight(state.carp) +
    totalWeight(state.silver);

    const overlay = document.createElement("div");

    overlay.style.cssText = `
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,0.85);
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
    `;

    overlay.innerHTML = `
        <div style="
            background: #1c2935;
            border: 1px solid #405363;
            border-radius: 16px;
            padding: 24px;
            width: 100%;
            max-width: 360px;
            text-align: center;
            color: white;
        ">
            <h2>🎣 Match in progress</h2>

            <p>Your match has been recovered.</p>

            <p>Time remaining</p>

            <h1 id="resume-time" style="color:#ffd166;">
                --:--:--
            </h1>

            <p>Carp / F1s: ${state.carp.length}</p>
            <p>Silvers: ${state.silver.length}</p>
            <p>Total fish: ${fishCount}</p>
            <p>Lost fish: ${indicationList(state,"lostFish").length} · Missed bites: ${indicationList(state,"missedBites").length}</p>

            <h2>${formatWeight(weight)}</h2>

            <p>All match data retained.</p>

            <button id="resume-match" style="
                background: #218c4f;
                color: white;
                border: none;
                border-radius: 10px;
                padding: 18px;
                width: 100%;
                font-size: 20px;
                font-weight: bold;
                cursor: pointer;
            ">
                ▶ RESUME MATCH
            </button>
        </div>
    `;

    document.body.appendChild(overlay);

    function updateResumeTime() {
        const remaining =
            state.duration -
            (Date.now() - state.startTime);

        document.getElementById("resume-time")
            .textContent = formatTime(remaining);
    }

    updateResumeTime();

    const resumeTimer =
        setInterval(updateResumeTime, 1000);

    document.getElementById("resume-match")
        .addEventListener("click", () => {
            unlockTickAudio();
            requestWakeLock();
            clearInterval(resumeTimer);
            overlay.remove();
            updateDisplay();
        });
}

const BACKUP_STORES = ["matches","settings","exportQueue"];
const BACKUP_LIMIT = 256 * 1024 * 1024;
async function boundedBackupBlob(stream){const reader=stream.getReader(),chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>BACKUP_LIMIT)throw Error("Backup exceeds 256 MiB safety limit");chunks.push(value);}return new Blob(chunks);}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}}
async function decodeBackup(file){if(file.size>BACKUP_LIMIT)throw Error("Backup exceeds 256 MiB safety limit");const magic=new Uint8Array(await file.slice(0,2).arrayBuffer());if(magic[0]===31&&magic[1]===139){if(typeof DecompressionStream==="undefined")throw Error("Compressed backup requires a newer browser");return JSON.parse(await (await boundedBackupBlob(file.stream().pipeThrough(new DecompressionStream("gzip")))).text());}return JSON.parse(await file.text());}

function jsonData(value, depth=0) {
    if (depth > 50) return false;
    if (value === null || typeof value === "string" || typeof value === "boolean") return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) return value.every(v=>jsonData(v,depth+1));
    return typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype &&
        Object.keys(value).every(k=>!["__proto__","constructor","prototype"].includes(k) && jsonData(value[k],depth+1));
}
function sameData(a,b) {
    const canonical = v => Array.isArray(v) ? v.map(canonical) :
        v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])) : v;
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
function validTime(t) {
    return Number.isSafeInteger(t) && t >= 0 && t <= 8640000000000000;
}
function validBackupState(m) {
    if (!m || !jsonData(m) || Array.isArray(m) || (Object.hasOwn(m,"preparedMatch") || Object.hasOwn(m,"savedLocations") || Object.hasOwn(m,"savedMethods") || Object.hasOwn(m,"preferences"))) return false;
    if (!(m.startTime === null || validTime(m.startTime)) || !(m.endTime === null || validTime(m.endTime))) return false;
    if (m.endTime !== null && (m.startTime === null || m.endTime < m.startTime)) return false;
    if (!Number.isSafeInteger(m.duration) || m.duration <= 0) return false;
    if (!["carpAverage","silverAverage"].every(k=>Number.isFinite(m[k]) && m[k]>0)) return false;
    if (!["carpNextWeight","silverNextWeight"].every(k=>m[k]===null || Number.isFinite(m[k]) && m[k]>0)) return false;
    if (m.matchSetup !== undefined && !validPreparedMatch(m.matchSetup)) return false;
    if((m.weatherAlerts!==undefined&&!validAlertLog(m.weatherAlerts))||(m.predictionProfile!==undefined&&!validPrediction(m.predictionProfile))||!wxValid(m.weather)||!validResults(m)||(m.biteTimeActions!==undefined&&!validBiteTimeActions(m.biteTimeActions)))return false;
    return validIndications(m) && validBaitState(m) && validMethodState(m) && validRecastState(m) && validActionState(m) && validNetTactics(m) && ["carp","silver"].every(k=>Array.isArray(m[k]) && (m.startTime!==null || m[k].length===0) &&
        m[k].every(f=>f && validTime(f.time) && Number.isSafeInteger(f.weightOz) && f.weightOz>0));
}
function archiveState(m) {
    return {...m,matchId:new Date(m.startTime).toISOString(),archivedAt:Date.now(),dataVersion:1};
}
function validateBackup(b) {
    if (!b || !jsonData(b) || b.format !== "ProMatchClickerBackup" || b.version !== 1 ||
        !validTime(b.generatedAt) || !validBackupState(b.currentState) ||
        !(b.draft === null || validPreparedMatch(b.draft)) ||
        (b.savedLocations !== undefined && !validSavedLocations(b.savedLocations)) || (b.savedMethods!==undefined&&!validMethods(b.savedMethods)) || (b.preferences!==undefined&&!validPreferences(b.preferences))) throw Error("Invalid or unsupported backup format");
    if ((b.currentState.startTime !== null && b.currentState.endTime === null || resultsPending(b.currentState)) && b.draft !== null)
        throw Error("Backup contains both an active match and a prepared draft");
    for (const store of BACKUP_STORES) {
        const rows=b[store], key=store==="settings"?"key":"matchId";
        if (!Array.isArray(rows)) throw Error("Missing "+store);
        const seen=new Set();
        for (const row of rows) {
            if (!row || typeof row[key]!=="string" || !row[key] || seen.has(row[key])) throw Error("Invalid or duplicate "+store+" key");
            seen.add(row[key]);
            if (store==="matches" && (!validBackupState(row) || row.endTime===null || row.matchId!==new Date(row.startTime).toISOString() || resultsPending(row)&&(!resultsPending(b.currentState)||row.startTime!==b.currentState.startTime)))
                throw Error("Invalid archived match");
        }
    }
    if(b.devicePreferences!==undefined && (!b.devicePreferences || typeof b.devicePreferences.tickEnabled!=="boolean" || !AUTO_RETURN_OPTIONS.includes(b.devicePreferences.autoReturnSeconds)))throw Error("Invalid device preferences");
    return b;
}
function sameArchive(a,b) {
    const {archivedAt:ignoredA,...x}=a, {archivedAt:ignoredB,...y}=b;
    return sameData({lostFish:[],missedBites:[],hookBait:null,hookBaitChanges:[],method:null,recasts:[],recastStartedAt:null,recastAnchorOrder:null,...x},{lostFish:[],missedBites:[],hookBait:null,hookBaitChanges:[],method:null,recasts:[],recastStartedAt:null,recastAnchorOrder:null,...y});
}
// Plan additions without overwriting any existing database record or prepared match.
function planBackupRestore(b, existing, current, draft, locations=savedLocations,methods=savedMethods) {
    validateBackup(b);
    if (!validBackupState(current)) throw Error("Current state is invalid; restore stopped");
    if (current.startTime!==null && current.endTime===null || resultsPending(current)) throw Error("Finish and confirm the current match before restoring");
    if (draft!==null && b.draft!==null && !sameData(draft,b.draft)) throw Error("Prepared match conflict; restore stopped");
    const incomingActive=b.currentState.startTime!==null && b.currentState.endTime===null;
    const incomingPending=resultsPending(b.currentState);
    if ((incomingActive||incomingPending) && draft!==null) throw Error("Existing prepared match conflicts with restored active match");
    const additions={matches:[],settings:[],exportQueue:[]};
    for (const store of BACKUP_STORES) {
        const key=store==="settings"?"key":"matchId";
        const map=new Map(existing[store].map(row=>[row[key],row]));
        const rows=[...b[store]];
        if (store==="matches") {
            if (current.endTime!==null) rows.push(archiveState(current));
            if (b.currentState.endTime!==null) rows.push(archiveState(b.currentState));
        }
        for (const row of rows) {
            if (map.has(row[key])) {
                const equal=store==="matches"?sameArchive(map.get(row[key]),row):sameData(map.get(row[key]),row);
                if (!equal) throw Error("Conflicting "+store+" record: "+row[key]);
            } else {
                additions[store].push(row);
                map.set(row[key],row);
            }
        }
        if (store==="matches" && incomingActive && map.has(new Date(b.currentState.startTime).toISOString()))
            throw Error("Restored active match already exists as completed history");
    }
    // Keep the local completed match and its defaults unless restoring into an empty app
    // or explicitly recovering an unfinished match. Completed incoming matches are archived.
    const nextState=incomingActive || incomingPending || current.startTime===null ? b.currentState : current;
    return {additions,nextState,nextDraft:draft??b.draft,nextLocations:mergeLocations(locations,b.savedLocations??[]),nextMethods:mergeMethods(methods,b.savedMethods??[])};
}
function readBackupStores() {
    return new Promise((resolve,reject)=>{
        const tx=fishingDB.transaction(BACKUP_STORES,"readonly"), result={};
        tx.oncomplete=()=>resolve(result);
        tx.onabort=tx.onerror=()=>reject(tx.error||Error("Database read failed"));
        for(const name of BACKUP_STORES) {
            const request=tx.objectStore(name).getAll();
            request.onsuccess=()=>{result[name]=request.result;};
        }
    });
}
// Read and add within one transaction. A conflicting record aborts the entire DB import.
function mergeBackupStores(b,current,draft) {
    return new Promise((resolve,reject)=>{
        const tx=fishingDB.transaction(BACKUP_STORES,"readwrite");
        const existing={}; let pending=BACKUP_STORES.length, plan, failure;
        tx.oncomplete=()=>resolve(plan);
        tx.onabort=tx.onerror=()=>reject(failure||tx.error||Error("Database import failed"));
        for(const name of BACKUP_STORES) {
            const request=tx.objectStore(name).getAll();
            request.onsuccess=()=>{
                existing[name]=request.result;
                if(--pending!==0)return;
                try {
                    plan=planBackupRestore(b,existing,current,draft);
                    for(const store of BACKUP_STORES)
                        for(const row of plan.additions[store]) tx.objectStore(store).add(row);
                } catch(error) {failure=error;tx.abort();}
            };
        }
    });
}

function isClearableTest(match,includeLegacy=false){
    return match?.startTime!=null&&match.endTime!=null&&(match.matchSetup?.type==="test"||(includeLegacy&&match.matchSetup?.type==null));
}
function deleteTestArchives(ids){
    return new Promise((resolve,reject)=>{
        const tx=fishingDB.transaction(["matches","exportQueue"],"readwrite");
        tx.oncomplete=()=>resolve();
        tx.onabort=tx.onerror=()=>reject(tx.error||Error("Test history deletion failed"));
        for(const id of ids){tx.objectStore("matches").delete(id);tx.objectStore("exportQueue").delete(id);}
    });
}
async function clearTestHistory(){
    if(storageBusy||matchActive()||resultsPending()||loadFailed||startupRecoveryPending||localSaveFailed)return;
    setStorageBusy(true);
    let previous=null, committed=false;
    try{
        if(!fishingDB)await openFishingDB();
        await ensureArchived();
        const rows=await getAllMatchesFromDB();
        const legacy=rows.filter(m=>isClearableTest(m,true)&&!isClearableTest(m)).length;
        const includeLegacy=legacy>0&&confirm(legacy+" older match(es) have no match type. Include them ONLY if you know they were tests? Cancel keeps them.");
        const ids=rows.filter(m=>isClearableTest(m,includeLegacy)).map(m=>m.matchId);
        if(!ids.length){$("backup-status").textContent="No eligible test matches found. Other match records retained.";return;}
        if(!confirm("Permanently delete "+ids.length+" test match(es), including their recorded weather and queued exports? Competition and practice matches, saved venues and settings are retained. Make a full backup first. Press OK to delete."))return;
        if(isClearableTest(state,includeLegacy)){
            previous=state;state=newMatch();
            if(!saveState(false)){state=previous;previous=null;throw Error("Could not save cleared current match. History was not deleted.");}
        }
        await deleteTestArchives(ids);
        committed=true;archivePending=false;
        await updateDatabaseStatus();
        $("backup-status").textContent=ids.length+" test match(es) deleted. "+(rows.length-ids.length)+" other history record(s) retained.";
    }catch(error){
        if(previous&&!committed){state=previous;saveState(false);}
        alert("Clear test history stopped: "+error.message);
    }finally{setStorageBusy(false);}
}

async function createFullBackup(settingsOnly=false) {
    if(storageBusy || loadFailed || startupRecoveryPending)return;
    setStorageBusy(true);
    try {
        if(!fishingDB)await openFishingDB();
        const stores=settingsOnly?{matches:[],settings:[],exportQueue:[]}:await readBackupStores();
        if(!settingsOnly&&state.endTime!==null){const snapshot=archiveState(state),i=stores.matches.findIndex(m=>m.matchId===snapshot.matchId);if(i>=0&&resultsPending(stores.matches[i])&&snapshot.results?.status==="confirmed"){const {results:oldResults,...oldData}=stores.matches[i],{results:newResults,...newData}=snapshot;if(sameArchive(oldData,newData))stores.matches[i]=snapshot;}}
        const backup=validateBackup({format:"ProMatchClickerBackup",version:1,appVersion:"0.2.5 DEV R58",backupType:settingsOnly?"settings":"full",devicePreferences:{tickEnabled,autoReturnSeconds},generatedAt:Date.now(),
            currentState:settingsOnly?newMatch():state,draft:settingsOnly?null:preparedMatch,savedLocations,savedMethods,preferences:settingsOnly?{...preferences,rodSetup:emptyRodSetup()}:preferences,...stores});
        const content=JSON.stringify(backup);
        const raw=new Blob([content],{type:"application/json"});
        if(raw.size>BACKUP_LIMIT)throw Error("Backup exceeds 256 MiB safety limit");
        const compressed=typeof CompressionStream!=="undefined";
        const blob=compressed?await boundedBackupBlob(raw.stream().pipeThrough(new CompressionStream("gzip"))):raw;
        const url=URL.createObjectURL(blob),link=document.createElement("a");
        link.href=url;link.download="ProMatchClicker_DEV_"+(settingsOnly?"Settings_":"Backup_")+new Date(backup.generatedAt).toISOString().replace(/[:.]/g,"-")+(compressed?".json.gz":".json");
        document.body.appendChild(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
        $("backup-status").textContent=(settingsOnly?"Settings":"Full")+" backup: "+(blob.size/1048576).toFixed(2)+" MiB, "+stores.matches.length+" archived matches. Generated "+new Date(backup.generatedAt).toLocaleString()+". Check that the JSON file was saved to Files or Downloads.";
    } catch(error) {alert("Full backup not created: "+error.message);}
    finally {setStorageBusy(false);}
}
async function restoreFullBackup(file) {
    if(!file || storageBusy || matchActive() || resultsPending() || loadFailed || startupRecoveryPending || localSaveFailed)return;
    setStorageBusy(true);
    try {
        const backup=validateBackup(await decodeBackup(file));
        if(!confirm("Import this backup? Existing history will not be overwritten. Conflicting records stop the import. App settings from the backup will replace current preferences if present."))return;
        if(!fishingDB)await openFishingDB();
        const plan=await mergeBackupStores(backup,state,preparedMatch);
        const previous=state,previousDraft=preparedMatch,previousLocations=savedLocations,previousMethods=savedMethods,previousPreferences=preferences;
        if(backup.preferences!==undefined)preferences={...FACTORY_PREFS,...backup.preferences,windSettings:windUpgrade(backup.preferences.windSettings)};
        state=plan.nextState;preparedMatch=plan.nextDraft;savedLocations=plan.nextLocations;savedMethods=plan.nextMethods;
        if(!saveState(false)) {
            state=previous;preparedMatch=previousDraft;savedLocations=previousLocations;savedMethods=previousMethods;preferences=previousPreferences;
            throw Error("History import committed, but local match/draft could not be saved. Existing local state retained. Keep the backup and retry after storage recovers.");
        }
        archivePending=false;
        if(backup.devicePreferences){try{localStorage.setItem(STORAGE_KEY+"_TimerTick",backup.devicePreferences.tickEnabled?"on":"off");localStorage.setItem(STORAGE_KEY+"_AutoReturn",String(backup.devicePreferences.autoReturnSeconds));tickEnabled=backup.devicePreferences.tickEnabled;autoReturnSeconds=backup.devicePreferences.autoReturnSeconds;$("timer-tick-enabled").checked=tickEnabled;$("auto-return-seconds").value=String(autoReturnSeconds);}catch(error){alert("Match data restored, but device preferences could not be saved.");}}
        renderPreferences();wxRender();
        await updateDatabaseStatus();
        $("backup-status").textContent="Restore complete. "+plan.additions.matches.length+" history records added; existing records retained.";
        if(matchActive()) {
            $("settings-dialog").close();
            showResumeMatch();
        }
    } catch(error) {alert("Restore stopped: "+error.message);}
    finally {setStorageBusy(false);}
}

loadState();
installStorageControls();

archivePending = state.startTime !== null && state.endTime !== null;
setStorageBusy(true);
recoverStartup()
    .then(() => updateDatabaseStatus())
    .catch(error => {
        console.error("Database recovery failed:", error);
        const indicator = $("database-status");
        if (indicator) {
            indicator.textContent = "🔴 Database recovery failed";
            indicator.style.color = "#ef4444";
        }
    })
    .finally(() => {
        setStorageBusy(false);
        if (matchActive() && !startupRecoveryPending && !loadFailed) {showResumeMatch();wxRefresh(state,true);}
        else {requestWakeLock();if(preparedMatch)wxRefresh(preparedMatch);}
    });
$("start-match").addEventListener("click", startMatch);
$("hookbait-button").addEventListener("click",cycleHookBait);
$("method-button").addEventListener("click",cycleMethod);
$("feedbait-button").addEventListener("click",cycleFeedBait);
for(const k of NET_CATEGORIES)bindNetButton(k);
$("net-count-minus").addEventListener("click",()=>adjustNetCountDraft(-1));
$("net-count-plus").addEventListener("click",()=>adjustNetCountDraft(1));
$("net-count-save").addEventListener("click",saveNetCountDraft);
$("net-count-cancel").addEventListener("click",()=>$("net-count-dialog").close());
$("net-count-dialog").addEventListener("close",()=>{netCountDraft=null;});
$("recast-button").addEventListener("click",recordRecast);
$("feeder-drag-button").addEventListener("click",recordFeederDrag);
$("add-method-setup").addEventListener("click",()=>addCustomMethod("setup"));
for(const key of ["hookBaits","feedBaits"])$("add-"+key).addEventListener("click",()=>addCustomBait(key));
$("add-method-settings").addEventListener("click",()=>addCustomMethod("settings"));
$("timer-tick-enabled").checked=tickEnabled;
$("timer-tick-enabled").addEventListener("change",()=>{
    tickEnabled=$("timer-tick-enabled").checked;
    try {localStorage.setItem(STORAGE_KEY+"_TimerTick",tickEnabled?"on":"off");}catch(error){alert("Timer sound preference could not be saved; applies for this session only.");}
    if(tickEnabled)unlockTickAudio();
});

$("add-carp").addEventListener("click", () => {
    addCatch("carp");
});

$("add-silver").addEventListener("click", () => {
    addCatch("silver");
});

$("lost-fish-button").addEventListener("click",()=>addIndication("lostFish"));
$("missed-bite-button").addEventListener("click",()=>addIndication("missedBites"));
$("undo-last-action").addEventListener("click",undoLastAction);
$("empty-match-abort").addEventListener("click",()=>{$("empty-match-dialog").close();abortEmptyMatch();});
$("empty-match-end").addEventListener("click",()=>{$("empty-match-dialog").close();finishMatch();});
$("empty-match-cancel").addEventListener("click",()=>$("empty-match-dialog").close());


for(const category of NET_CATEGORIES)for(const [suffix,direction] of [["minus",-1],["plus",1]])bindNextWeightHold($(category+"-weight-"+suffix),category,direction);
// Activate long-press average weight locking
setupWeightLongPress("carp");
setupWeightLongPress("silver");
function openSetup() {
    if (matchActive() || resultsPending() || storageBusy || loadFailed || startupRecoveryPending) return;
    const p = preparedMatch || {type:"test",venue:"",lake:"",peg:"",duration:MATCH_DURATION,carpAverage:preferences.carpOz/16,silverAverage:preferences.silverOz/16,clarity:null};
    $("setup-type").value=p.type;
    const label=p.secondaryCategory||"Silverfish";$("setup-secondary-category").value=["Silverfish","Small Carp","Small Fish Mixed"].includes(label)?label:"Silverfish";renderSecondarySetup();
    setSetupValue("peg",p.peg===""?null:p.peg);
    fillLocationChoice("venue",savedLocations.map(v=>v.venue),p.venue);
    refreshLakeChoices(p.lake);
    $("setup-postcode").value=p.postcode??savedLocations.find(v=>locationKey(v.venue)===locationKey(p.venue))?.postcode??"";
    $("setup-date").value=p.matchDate??new Date().toISOString().slice(0,10);
    $("setup-start-time").value=p.plannedStart??"10:00";
    $("setup-remember-location").checked=true;
    setSetupValue("duration",p.duration/60000);
    setSetupValue("keepnet-limit",p.keepnetLimitLb??DEFAULT_KEEPNET_LIMIT);
    setSetupValue("carp",Math.min(1600,Math.max(1,Math.round(p.carpAverage*16))));
    setSetupValue("silver",Math.min(1600,Math.max(1,Math.round(p.silverAverage*16))));
    setSetupValue("clarity",p.clarity??null);
    setSetupValue("water-temp",p.waterTempC??null);
    setSetupValue("air-temp",p.airTempC??null);
    renderBaitChoices("hookBaits",p.hookBaits??[]);
    renderBaitChoices("feedBaits",p.feedBaits??[]);
    renderBaitChoices("methods",p.methods??[]);
    $("new-method-setup").value="";$("new-hookBaits").value="";$("new-feedBaits").value="";
    ++baitRecallGeneration;++weightRecallGeneration;$("bait-recall-status").textContent="";$("weight-recall-status").textContent="";
    $("setup-dialog").showModal();
    $("setup-heading").focus({preventScroll:true});$("setup-dialog").scrollTop=0;
    wxSetupChanged();
}
bindSetupControls();
$("setup-secondary-category").addEventListener("change",()=>{renderSecondarySetup();recallVenueWeights();});

bindAutoReturn();
bindPreferences();wxBind();wxRender();
$("timer-toggle").addEventListener("click",toggleTimerDisplay);
$("setup-type").addEventListener("change",()=>setSetupValue("duration",Number($("setup-duration").value)));
$("setup-form").addEventListener("submit",event=>{
    event.preventDefault();
    if (matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;
    const draft={secondaryCategory:setupSecondaryLabel(),postcode:wxPostcode($("setup-postcode").value),matchDate:$("setup-date").value,plannedStart:$("setup-start-time").value,type:$("setup-type").value,venue:readLocationChoice("venue"),lake:readLocationChoice("lake"),peg:$("setup-peg").value.trim(),duration:Number($("setup-duration").value)*60000,carpAverage:Number($("setup-carp").value)/16,silverAverage:Number($("setup-silver").value)/16,clarity:$("setup-clarity").value===""?null:Number($("setup-clarity").value),waterTempC:$("setup-water-temp").value===""?null:Number($("setup-water-temp").value),airTempC:$("setup-air-temp").value===""?null:Number($("setup-air-temp").value),hookBaits:readBaitChoices("hookBaits"),feedBaits:readBaitChoices("feedBaits"),methods:readBaitChoices("methods"),keepnetLimitLb:Number($("setup-keepnet-limit").value)};
    const gps=wxSetupGPSFor(draft);
    if (savePreparedMatch(draft,$("setup-remember-location").checked,gps)) {if(gps)wxSaveCatalog(preparedMatch,gps,gps.source==="postcode");$("setup-dialog").close();wxRefresh(preparedMatch,true);}
    else alert("Setup not saved. Your previous preparation is retained. Please retry.");
});
$("setup-venue").addEventListener("change",()=>{showNewLocation("venue");$("setup-postcode").value=savedLocations.find(v=>locationKey(v.venue)===locationKey(readLocationChoice("venue")))?.postcode??"";refreshLakeChoices();recallVenueBaits();});
$("setup-venue-new").addEventListener("input",()=>{refreshLakeChoices();++baitRecallGeneration;});
$("setup-venue-new").addEventListener("change",recallVenueBaits);
$("setup-lake").addEventListener("change",()=>{showNewLocation("lake");$("setup-lake").classList.toggle("awaiting-draw",!$("setup-lake").value);recallVenueBaits();});
$("setup-lake-new").addEventListener("input",()=>{++baitRecallGeneration;});
$("setup-lake-new").addEventListener("change",recallVenueBaits);
for(const key of ["hookBaits","feedBaits","methods"]){
    $("setup-"+key).addEventListener("click",event=>{
        if(event.target.closest(".bait-choice")){++baitRecallGeneration;$("bait-recall-status").textContent="Tactics selected manually.";}
    });
}
$("setup-dialog").addEventListener("close",()=>{++baitRecallGeneration;++weightRecallGeneration;});
$("cancel-setup").addEventListener("click",()=>$("setup-dialog").close());
$("edit-setup").addEventListener("click",openSetup);
$("settings-button").addEventListener("click",()=>{renderMethodLibrary();renderPreferences();$("new-method-settings").value="";$("settings-dialog").showModal();});
$("close-settings").addEventListener("click",()=>$("settings-dialog").close());
$("create-backup")?.addEventListener("click",()=>createFullBackup(false));
$("create-settings-backup")?.addEventListener("click",()=>createFullBackup(true));
$("clear-test-history").addEventListener("click",clearTestHistory);
$("restore-backup")?.addEventListener("change",event=>{
    const file=event.target.files[0];event.target.value="";restoreFullBackup(file);
});
$("end-match").addEventListener("click",()=>{if(matchActive())endMatch();else if(resultsPending())openMatchResults();else if(preparedMatch)startMatch();else openSetup();});
for(const id of ["result-own-lb","result-own-oz","result-other-position"])$(id).addEventListener("input",renderResultLink);
$("result-position").addEventListener("change",renderResultLink);
$("result-confirm").addEventListener("click",confirmMatchResults);
function readMatchReport(){return {notes:$("report-notes").value,draft:$("report-draft").value};}
function reportFacts(){const p=state.matchSetup??{},own=readResultWeight($("result-own-lb").value,$("result-own-oz").value),position=selectedResultPosition();return [p.venue&&"Venue: "+p.venue,p.lake&&"Lake: "+p.lake,p.peg&&"Peg: "+p.peg,"Recorded carp/F1s: "+state.carp.length,"Recorded "+secondaryLabel()+": "+state.silver.length,own!==null?"Confirmed weight: "+Math.floor(own/16)+" lb "+own%16+" oz":"Confirmed weight not entered",position!==null?"Finishing position: "+position:"Finishing position not entered"].filter(Boolean).join("\n");}
async function copyReportText(value){try{await navigator.clipboard.writeText(value);$("report-status").textContent="Copied. Ready to paste.";}catch(e){$("report-status").textContent="Clipboard unavailable. Select and copy the text manually.";}}
$("report-build").addEventListener("click",()=>{try{if($("report-draft").value&&!confirm("Replace the current report draft? Original notes are retained."))return;$("report-draft").value=(reportFacts()+"\n\n"+$("report-notes").value).slice(0,20000);$("report-status").textContent="Offline factual draft created. Edit before posting.";}catch(e){$("report-status").textContent=e.message;}});
$("report-copy").addEventListener("click",()=>copyReportText($("report-draft").value||$("report-notes").value));
$("result-later").addEventListener("click",()=>{if(($("report-notes").value||$("report-draft").value)&&!confirm("Unconfirmed report edits are not saved. Close anyway?"))return;$("match-results-dialog").close();});
$("export-match").addEventListener("click", ()=>exportMatchBundle());
$("export-all-matches").addEventListener("click", exportAllMatches);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        updateDisplay();
        requestWakeLock();
    }
});

updateDisplay();

setInterval(retryLocalSave, 5000);
setInterval(updateDisplay, 1000);
setInterval(updateTimer, 200);
// Automatically retry the screen wake lock
setInterval(() => {
    if (
        matchActive() &&
        document.visibilityState === "visible" &&
        (!wakeLock || wakeLock.released)
    ) {
        requestWakeLock();
    }
}, 5000);

// Restore wake lock following user interaction
document.addEventListener("click", () => {
    if(matchActive()&&tickEnabled&&(!tickContext||tickContext.state!=="running"))unlockTickAudio();
    if (
        matchActive() &&
        (!wakeLock || wakeLock.released)
    ) {
        requestWakeLock();
    }
});

// Retry when the app regains focus
window.addEventListener("focus", () => {
    if (matchActive()) {
        requestWakeLock();
    }
});
if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"})
        .then(reg=>{const status=$("app-update-status");const check=()=>{if(status)status.textContent="Checking for updates…";reg.update().then(()=>{if(status)status.textContent=reg.installing||reg.waiting?"Update downloading; reopen when ready.":"Update check complete. Reopen the app if a new version is available.";}).catch(()=>{if(status)status.textContent="Update check unavailable. Offline data retained.";});};$("check-app-update").addEventListener("click",check);reg.addEventListener("updatefound",()=>{const worker=reg.installing;if(worker)worker.addEventListener("statechange",()=>{if(status&&worker.state==="activated")status.textContent="Update ready. Close and reopen the app.";});});})
        .catch(error => {
            console.log("Offline setup pending.", error);
        });
}

let diaryMatches=[];
function diaryText(parent,tag,value,cls){const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;parent.appendChild(el);return el;}
function renderMatchDiary(){
 const list=$("match-diary-list"),venue=$("match-diary-venue").value;
 list.replaceChildren();
 const matches=diaryMatches.filter(m=>!venue||locationKey(m.matchSetup?.venue||"")===venue);
 $("match-diary-status").textContent=matches.length+" matches · Latest first";
 for(const m of matches){
  const p=m.matchSetup||{},r=m.results||{},card=document.createElement("article");list.appendChild(card);
  diaryText(card,"p",new Date(m.startTime).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"}));
  diaryText(card,"h3",p.venue||"Unknown venue");
  diaryText(card,"p",[p.lake,p.peg!=null&&p.peg!==""?"Peg "+p.peg:"",p.type].filter(Boolean).join(" · "));
  diaryText(card,"p",r.status==="confirmed"?formatWeight(r.ownOz/16):"Weight not confirmed","diary-weight");
  diaryText(card,"p",r.position?"Position: "+r.position:"Position not recorded");
  const details=document.createElement("details");card.appendChild(details);diaryText(details,"summary","Match details");
  const c=weightCorrection(m,r.ownOz??0),bt=biteTimeSeries(matchEvents(m),m.startTime,biteTimeWindow(m));
  const rows=[["Estimated weight",formatWeight(c.estimatedOz/16)],["Estimation error",r.status==="confirmed"&&r.ownOz>0?((c.estimatedOz/r.ownOz-1)*100).toFixed(1)+"%":"Not available"],["Carp / F1s",m.carp.length], [secondaryLabel(m),m.silver.length],["Lost fish",(m.lostFish||[]).length],["Missed bites",(m.missedBites||[]).length],["Duration",formatTime(m.endTime-m.startTime)],["Average bite time",bt.cumulative==null?"Not recorded":formatTime(bt.cumulative*1000)],["Estimated carp average",c.carpAverageOz==null?"—":formatWeight(c.carpAverageOz/16)],["Estimated secondary average",c.silverAverageOz==null?"—":formatWeight(c.silverAverageOz/16)],["Match rating",r.rating==null?"Not recorded":r.rating+"/10"]];
  for(const [label,value] of rows)diaryText(details,"p",label+": "+value);
  const fmtOz=v=>Number.isFinite(v)?Math.floor(v/16)+" lb "+Number((v%16).toFixed(2))+" oz":"Not recorded";
  diaryText(details,"h3","Recalculated average weights");
  const confirmed=r.status==="confirmed";
  for(const [label,value] of [["Overall confirmed average",confirmed?fmtOz(c.overallAverageOz):"Not recorded"],["Carp / F1s corrected average",confirmed?fmtOz(c.correctedCarpAverageOz):"Not recorded"],[secondaryLabel(m)+" corrected average",confirmed?fmtOz(c.correctedSilverAverageOz):"Not recorded"],["Weight correction",confirmed&&Number.isFinite(c.factor)?((c.factor-1)*100).toFixed(1)+"%":"Not recorded"]])diaryText(details,"p",label+": "+value);
  diaryText(details,"p","Category corrections are proportional estimates.");
  diaryText(details,"h3","Starting weather");
  const w=matchEvents(m).find(e=>e.type==="Starting_Tactics"&&e.time===m.startTime)?.weather;
  const manual=wxManual(m.weather,m.startTime);
  const hit=wxLatest(m.weather,w?.model??m.weather?.model,m.startTime),forecast=wxRow(hit?.m,m.startTime);
  const val=(v,u)=>Number.isFinite(v)?v+u:"Not recorded";
  const direction=w?.windDirection??forecast?.[4];
  const weatherRows=[["Forecast model",w?.model??(forecast?m.weather?.model:null)??"Not recorded"],["Forecast pressure",val(w?.forecastPressure??forecast?.[2]," hPa")],["Forecast air temperature",val(w?.forecastAir??forecast?.[1]," °C")],["Estimated water temperature",val(w?.forecastWater??forecast?.[10]," °C")],["Forecast wind direction",Number.isFinite(direction)?wxCompass(direction)+" ("+direction+"°)":"Not recorded"],["Forecast wind speed",val(w?.wind??forecast?.[3]," mph")],["Actual starting air temperature",val(m.matchSetup?.airTempC??manual.air," °C")],["Actual starting water temperature",val(m.matchSetup?.waterTempC??manual.water," °C")],["Actual starting pressure",val(manual.pressure," hPa")],["Starting FFI",w?.ffiScore??w?.ffiBand??"Not recorded"],["Starting FDI",w?.fdi??"Not recorded"]];
  for(const [label,value] of weatherRows)diaryText(details,"p",label+": "+value);
  diaryPerformanceChart(details,m);
  const pdf=diaryText(details,"button","Export PDF Report");pdf.type="button";pdf.addEventListener("click",()=>diaryExportPDF(m,details));
  const button=diaryText(details,"button","Export Match Data");button.type="button";button.disabled=matchActive()||resultsPending()||r.status!=="confirmed";button.addEventListener("click",()=>exportMatchBundle(m));
 }
}
async function openMatchDiary(){
 const dialog=$("match-diary-dialog"),select=$("match-diary-venue");
 if(storageBusy||dialog.open)return;
 $("match-diary-list").replaceChildren();$("match-diary-status").textContent="Loading…";select.replaceChildren(new Option("All",""));dialog.showModal();$("match-diary-title").focus({preventScroll:true});dialog.scrollTop=0;
 try{
  if(!fishingDB)await openFishingDB();
  const all=await getAllMatchesFromDB(),unique=new Map();
  for(const m of [...all,state])if(m&&validTime(m.startTime)&&validTime(m.endTime)&&m.endTime>=m.startTime&&["competition","practice"].includes(m.matchSetup?.type)){
   const old=unique.get(m.startTime);if(!old||old.results?.status!=="confirmed"||m.results?.status==="confirmed")unique.set(m.startTime,m);
  }
  diaryMatches=[...unique.values()].sort((a,b)=>b.startTime-a.startTime);
  const venues=new Map();for(const m of diaryMatches){const v=m.matchSetup?.venue;if(v)venues.set(locationKey(v),v);}
  for(const [key,name] of [...venues].sort((a,b)=>a[1].localeCompare(b[1])))select.add(new Option(name,key));
  renderMatchDiary();
 }catch(e){$("match-diary-status").textContent="Unable to read match history: "+e.message;}
}
$("match-diary-button").addEventListener("click",openMatchDiary);
$("match-diary-venue").addEventListener("change",renderMatchDiary);
$("match-diary-close").addEventListener("click",()=>$("match-diary-dialog").close());

function diaryChartData(m){
 const start=m.startTime,end=m.endTime,H=3600000,n=Math.max(1,Math.ceil((end-start)/H)),counts=Array(n).fill(0);
 for(const f of [...m.carp,...m.silver])if(f.time>=start&&f.time<=end)counts[Math.min(n-1,Math.floor((f.time-start)/H))]++;
 const events=matchEvents(m),model=events.find(e=>e.type==="Starting_Tactics")?.weather?.model??m.weather?.model;
 const layers=[{name:"Water temperature",unit:"°C",color:"#38bdf8",index:10,key:"water"},{name:"Air temperature",unit:"°C",color:"#fb923c",index:1,key:"air"},{name:"Pressure",unit:"hPa",color:"#c084fc",index:2,key:"pressure"},{name:"Wind speed",unit:"mph",color:"#eab308",index:3,key:null}];
 for(const l of layers){
  l.forecast=[];l.actual=[];
  for(let t=start;t<=end;t+=H){const row=wxRow(wxLatest(m.weather,model,t)?.m,t);l.forecast.push({t,v:row?.[l.index]});}
  if((end-start)%H){const row=wxRow(wxLatest(m.weather,model,end)?.m,end);l.forecast.push({t:end,v:row?.[l.index]});}
  if(l.key){const seen=new Map(),add=(t,v)=>{if(Number.isFinite(t)&&t>=start&&t<=end&&Number.isFinite(v))seen.set(t,v);};
   const initial=l.key==="air"?m.matchSetup?.airTempC:l.key==="water"?m.matchSetup?.waterTempC:null;add(start,initial);
   for(const r of m.weather?.manual??[])add(r[l.key+"At"]??r.at,r[l.key]);
   l.actual=[...seen].sort((a,b)=>a[0]-b[0]).map(([t,v])=>({t,v}));
  }
 }
 return {start,end,H,counts,layers};
}
function diaryPerformanceChart(parent,m){
 const section=document.createElement("section");section.className="diary-chart";parent.appendChild(section);diaryText(section,"h3","Match performance & weather");
 const d=diaryChartData(m),enabled=[true,true,true,true,true],controls=document.createElement("div");section.appendChild(controls);controls.className="diary-chart-controls";
 const names=["Fish caught per hour",...d.layers.map(l=>l.name)],colors=["#41966a",...d.layers.map(l=>l.color)],checks=[];
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 360 250");svg.setAttribute("role","img");svg.setAttribute("aria-label","Hourly catches and saved weather");section.appendChild(svg);
 const readout=diaryText(section,"p","Tap a bar or point for its value.");readout.setAttribute("aria-live","polite");
 const scales=diaryText(section,"p","");diaryText(section,"p","Dashed = forecast / estimated; solid = recorded. Independent scales; gaps mean no data. Partial final hour shows actual catch count.");
 function draw(){
  svg.replaceChildren();const ns="http://www.w3.org/2000/svg",left=32,right=348,top=20,bottom=210,span=Math.max(1,d.end-d.start),x=t=>left+(t-d.start)/span*(right-left);
  const node=(tag,attrs,txt)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(txt!=null)e.textContent=txt;svg.appendChild(e);return e;};
  const label=(x,y,t,extra={})=>node("text",{x,y,fill:"currentColor","font-size":10,...extra},t);
  const interactive=(e,txt)=>{e.setAttribute("tabindex","0");e.setAttribute("aria-label",txt);e.addEventListener("click",()=>readout.textContent=txt);e.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();readout.textContent=txt;}});};
  const time=t=>new Date(t).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});
  const max=Math.max(1,...d.counts);for(let i=0;i<=4;i++){const y=bottom-i*(bottom-top)/4;node("line",{x1:left,x2:right,y1:y,y2:y,stroke:"currentColor",opacity:.15});if(enabled[0])label(left-4,y+3,Number((max*i/4).toFixed(1)),{"text-anchor":"end"});}
  d.counts.forEach((v,i)=>{const a=d.start+i*d.H,b=Math.min(d.end,a+d.H),mid=(x(a)+x(b))/2,w=Math.max(1,(x(b)-x(a))*.7),height=v/max*(bottom-top);if(enabled[0]){const bar=node("rect",{x:mid-w/2,y:bottom-height,width:w,height:Math.max(1,height),fill:colors[0],opacity:.65,rx:2});interactive(bar,time(a)+"–"+time(b)+": "+v+" fish");label(mid,bottom-height-4,v,{"text-anchor":"middle"});}if(i%Math.max(1,Math.ceil(d.counts.length/6))===0)label(mid,228,time(a),{"text-anchor":"middle"});});
  const ranges=[];
  d.layers.forEach((l,i)=>{if(!enabled[i+1])return;const values=[...l.forecast,...l.actual].map(p=>p.v).filter(Number.isFinite);if(!values.length){ranges.push(l.name+": no data");return;}let lo=Math.min(...values),hi=Math.max(...values);if(lo===hi){lo-=.5;hi+=.5;}const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);ranges.push(l.name+": "+lo.toFixed(1)+"–"+hi.toFixed(1)+" "+l.unit);
   for(const [points,forecast] of [[l.forecast,true],[l.actual,false]]){let prev=null;for(const p of points){if(!Number.isFinite(p.v)){prev=null;continue;}if(prev)node("line",{x1:x(prev.t),y1:y(prev.v),x2:x(p.t),y2:y(p.v),stroke:l.color,"stroke-width":2,...(forecast?{"stroke-dasharray":"5 4"}:{})});const dot=node("circle",{cx:x(p.t),cy:y(p.v),r:4,fill:l.color,stroke:forecast?"#17212b":l.color,"stroke-width":1});interactive(dot,time(p.t)+" · "+l.name+": "+p.v+" "+l.unit+" ("+(forecast?"forecast / estimated":"recorded")+")");prev=p;}}
  });scales.textContent=ranges.join(" | ");
 }
 names.forEach((name,i)=>{const label=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.checked=true;checks.push(check);label.appendChild(check);const sw=document.createElement("span");sw.style.color=colors[i];sw.textContent="● "+name;label.appendChild(sw);controls.appendChild(label);check.addEventListener("change",()=>{enabled[i]=check.checked;draw();});});
 draw();
}

function diaryExportPDF(m,details){
 try{
 const d=diaryChartData(m),r=m.results||{},p=m.matchSetup||{},c=weightCorrection(m,r.ownOz??0),confirmed=r.status==="confirmed",events=matchEvents(m),enabled=[...details.querySelectorAll(".diary-chart-controls input")].map(x=>x.checked);
 const pages=[];let commands=[];
 const clean=s=>String(s??"Not recorded").normalize("NFKD").replace(/[^ -~]/g," ").replace(/([\\()])/g,"\\$1");
 const num=n=>Number(n.toFixed(2));
 const txt=(x,y,s,size=10,bold=false)=>commands.push("0.12 0.17 0.22 rg BT /"+(bold?"F2":"F1")+" "+size+" Tf "+num(x)+" "+num(y)+" Td ("+clean(s)+") Tj ET");
 const line=(x,y,X,Y,color="0.75 0.79 0.83",dash=false)=>commands.push(color+" RG 1 w "+(dash?"[4 3]":"[]")+" 0 d "+num(x)+" "+num(y)+" m "+num(X)+" "+num(Y)+" l S");
 const rect=(x,y,w,h,color)=>commands.push(color+" rg "+num(x)+" "+num(y)+" "+num(w)+" "+num(h)+" re f");
 const page=title=>{commands=[];pages.push(commands);rect(0,785,595,57,"0.09 0.17 0.24");commands.push("1 1 1 rg BT /F2 18 Tf 40 810 Td (ProMatchClicker | Match report) Tj ET");txt(40,755,title,17,true);txt(40,25,"ProMatchClicker DEV | "+new Date(m.startTime).toLocaleDateString("en-GB")+" | Page "+pages.length,9);};
 const weight=v=>Number.isFinite(v)?(v/16).toFixed(2)+" lb":"Not recorded";
 const val=(v,u)=>Number.isFinite(v)?v.toFixed(1)+" "+u:"Not recorded";
 const lost=(m.lostFish||[]).length,missed=(m.missedBites||[]).length,bt=biteTimeSeries(events,m.startTime,biteTimeWindow(m));
 const hourly=d.counts.map(()=>0),gaps=d.counts.map(()=>[]);let previous=m.startTime;
 for(const e of events.filter(e=>e.type==="Catch"&&e.time>=d.start&&e.time<=d.end)){const i=Math.min(hourly.length-1,Math.floor((e.time-d.start)/d.H));hourly[i]+=e.weightOz||0;gaps[i].push((e.time-previous)/60000);previous=e.time;}
 const avg=hourly.map((v,i)=>d.counts[i]?v/d.counts[i]/16:null),cum=hourly.map((v,i)=>hourly.slice(0,i+1).reduce((a,b)=>a+b,0)/16),gap=gaps.map(a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null);
 const time=t=>new Date(t).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});
 const peak=d.counts.indexOf(Math.max(...d.counts));
 page("Match summary");let y=725;
 const row=(k,v)=>{txt(40,y,k,10,true);txt(250,y,v,10);y-=23;};
 row("Venue",p.venue);row("Lake / peg",(p.lake||"-")+" / "+(p.peg??"-"));row("Date / time",new Date(d.start).toLocaleDateString("en-GB")+" "+time(d.start)+" - "+time(d.end));row("Duration",formatTime(d.end-d.start));row("Position / rating",(r.position??"-")+" / "+(r.rating??"-"));row("Confirmed weight",confirmed?weight(r.ownOz):"Not confirmed");row("Estimated weight",weight(c.estimatedOz));row("Estimation error",confirmed&&r.ownOz>0?((c.estimatedOz/r.ownOz-1)*100).toFixed(1)+"%":"Not recorded");row("Fish landed / lost / missed",c.count+" / "+lost+" / "+missed);row("Carp / "+secondaryLabel(m),m.carp.length+" / "+m.silver.length);row("Average bite time",bt.cumulative==null?"Not recorded":formatTime(bt.cumulative*1000));row("Original carp average",weight(c.carpAverageOz));row("Corrected carp average",confirmed?weight(c.correctedCarpAverageOz):"Not recorded");row("Original secondary average",weight(c.silverAverageOz));row("Corrected secondary average",confirmed?weight(c.correctedSilverAverageOz):"Not recorded");row("Overall confirmed average",confirmed?weight(c.overallAverageOz):"Not recorded");row("Potential weight (all lost carp)",confirmed&&Number.isFinite(c.correctedCarpAverageOz)?weight(r.ownOz+lost*c.correctedCarpAverageOz):"Not recorded");row("Most productive hour",time(d.start+peak*d.H)+" - "+d.counts[peak]+" fish");
 txt(40,y-5,"Category corrections are proportional estimates. Potential assumes all lost fish were",9);txt(40,y-19,"average carp and landing them would not displace other catches.",9);
 page("Starting conditions and catch performance");y=725;
 const w=events.find(e=>e.type==="Starting_Tactics")?.weather,manual=wxManual(m.weather,d.start);
 row("Forecast air",val(w?.forecastAir??d.layers[1].forecast[0]?.v,"C"));row("Estimated water",val(w?.forecastWater??d.layers[0].forecast[0]?.v,"C"));row("Forecast pressure",val(w?.forecastPressure??d.layers[2].forecast[0]?.v,"hPa"));row("Forecast wind",val(w?.wind??d.layers[3].forecast[0]?.v,"mph")+" "+(w?.windCompass??""));row("Actual air",val(p.airTempC??manual.air,"C"));row("Actual water",val(p.waterTempC??manual.water,"C"));row("Actual pressure",val(manual.pressure,"hPa"));row("Starting FFI / FDI",(w?.ffiScore??"-")+" / "+(w?.fdi??"-"));
 const chart=(title,values,top,height,color,bars=true)=>{txt(40,top,title,12,true);const left=70,right=550,bottom=top-height,high=Math.max(1,...values.filter(Number.isFinite)),width=(right-left)/values.length;for(let j=0;j<=4;j++){const yy=bottom+j*(height-25)/4;line(left,yy,right,yy);txt(40,yy-3,(high*j/4).toFixed(1),8);}let prev=null;values.forEach((v,i)=>{const x=left+(i+.5)*width;if(Number.isFinite(v)){const yy=bottom+v/high*(height-25);if(bars)rect(x-width*.3,bottom,width*.6,Math.max(.5,yy-bottom),color);else{if(prev)line(prev.x,prev.y,x,yy,color);rect(x-2,yy-2,4,4,color);prev={x,y:yy};}txt(x-8,yy+5,v.toFixed(1),8);}else prev=null;if(i%Math.max(1,Math.ceil(values.length/7))===0)txt(x-13,bottom-13,time(d.start+i*d.H),8);});};
 chart("Fish landed per match hour",d.counts,510,185,"0.20 0.55 0.36");chart("Estimated weight per hour (lb)",hourly.map(v=>v/16),280,185,"0.20 0.55 0.36");
 page("Weight and bite intervals");chart("Estimated average fish weight (lb)",avg,720,175,"0.20 0.55 0.36");chart("Cumulative estimated weight (lb)",cum,490,175,"0.20 0.55 0.36",false);chart("Mean time between landed fish (minutes)",gap,260,175,"0.20 0.55 0.36",false);txt(40,45,"First catch interval starts at match start; later intervals span consecutive catches.",9);
 page("Catch activity and environmental conditions");
 const left=65,right=550,top=680,bottom=340,span=Math.max(1,d.end-d.start),X=t=>left+(t-d.start)/span*(right-left),colors=["0.10 0.55 0.80","0.85 0.35 0.08","0.55 0.25 0.75","0.75 0.55 0.05"],max=Math.max(1,...d.counts);
 for(let j=0;j<=4;j++){const yy=bottom+j*(top-bottom)/4;line(left,yy,right,yy);if(enabled[0]!==false)txt(40,yy-3,(max*j/4).toFixed(1),8);}
 d.counts.forEach((v,i)=>{const a=X(d.start+i*d.H),b=X(Math.min(d.end,d.start+(i+1)*d.H));if(enabled[0]!==false)rect(a+(b-a)*.15,bottom,(b-a)*.7,v/max*(top-bottom),"0.72 0.85 0.75");if(i%Math.max(1,Math.ceil(d.counts.length/7))===0)txt(a,325,time(d.start+i*d.H),8);});
 y=290;d.layers.forEach((l,i)=>{if(enabled[i+1]===false)return;const values=[...l.forecast,...l.actual].map(p=>p.v).filter(Number.isFinite);if(!values.length){txt(40,y,l.name+": no data");y-=24;return;}let lo=Math.min(...values),hi=Math.max(...values);if(lo===hi){lo-=.5;hi+=.5;}const Y=v=>bottom+(v-lo)/(hi-lo)*(top-bottom);for(const [points,dashed] of [[l.forecast,true],[l.actual,false]]){let prev=null;for(const p of points){if(!Number.isFinite(p.v)){prev=null;continue;}if(prev)line(X(prev.t),Y(prev.v),X(p.t),Y(p.v),colors[i],dashed);rect(X(p.t)-2,Y(p.v)-2,4,4,colors[i]);prev=p;}}rect(40,y-2,10,10,colors[i]);txt(58,y,l.name+": "+lo.toFixed(1)+" to "+hi.toFixed(1)+" "+l.unit);y-=24;});
 txt(40,140,"Independent weather scales. Dashed = forecast/estimated; solid = recorded.",9);txt(40,125,"Partial final hour shows actual count, not an extrapolated hourly rate.",9);txt(40,110,"External logger readings are not included unless already entered in the app.",9);
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"],kids=[];
 for(const pg of pages){const id=objects.length+1,stream=pg.join("\n");kids.push(id+" 0 R");objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents "+(id+1)+" 0 R >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream");}
 objects[1]="<< /Type /Pages /Count "+kids.length+" /Kids ["+kids.join(" ")+"] >>";let pdf="%PDF-1.4\n",offsets=[0];objects.forEach((o,i)=>{offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+o+"\nendobj\n";});const xref=pdf.length;pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(v=>String(v).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 const url=URL.createObjectURL(new Blob([pdf],{type:"application/pdf"})),a=document.createElement("a");a.href=url;a.download="ProMatchClicker_Report_"+new Date(m.startTime).toISOString().slice(0,10)+".pdf";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }catch(e){alert("PDF export failed: "+e.message);}
}

// Independent fishing action anti-repeat protection (R58).
(function(){
 const ids=["add-carp","add-silver","lost-fish-button","missed-bite-button","recast-button","feeder-drag-button"], deadlines=new Map();
 const enabled=document.getElementById("repeat-protection"), seconds=document.getElementById("repeat-seconds");
 const read=(key,fallback)=>{try{return localStorage.getItem(key)??fallback;}catch(e){return fallback;}};
 const write=(key,value)=>{try{localStorage.setItem(key,value);}catch(e){}};
 enabled.value=read("pm-repeat-enabled","on")==="off"?"off":"on";
 seconds.value=String(Math.max(1,Math.min(10,Math.round(Number(read("pm-repeat-seconds","2"))||2))));
 const clear=()=>{deadlines.clear();ids.forEach(id=>document.getElementById(id).classList.remove("pm-repeat-locked"));};
 enabled.addEventListener("change",()=>{write("pm-repeat-enabled",enabled.value);clear();});
 seconds.addEventListener("change",()=>{write("pm-repeat-seconds",seconds.value);clear();});
 ids.forEach(id=>{
  const button=document.getElementById(id);
  button.addEventListener("click",event=>{
   if(enabled.value==="off"||button.disabled)return;
   const now=performance.now();
   if(now<(deadlines.get(id)??0)){event.preventDefault();event.stopImmediatePropagation();return;}
   const delay=Number(seconds.value)*1000, deadline=now+delay;
   deadlines.set(id,deadline);button.classList.add("pm-repeat-locked");
   setTimeout(()=>{if(deadlines.get(id)===deadline){deadlines.delete(id);button.classList.remove("pm-repeat-locked");}},delay);
  },true);
 });
})();
