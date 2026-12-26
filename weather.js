/* R10 experimental weather collection. No validated feeding probability. */
const WX_MODELS={ukmo_seamless:"UKMO",ecmwf_ifs025:"ECMWF IFS 0.25°",icon_seamless:"ICON",gfs_seamless:"GFS"};
const WX_FIELDS=["temperature_2m","pressure_msl","wind_speed_10m","wind_direction_10m","wind_gusts_10m","cloud_cover","rain","relative_humidity_2m","shortwave_radiation"];
const WX_MODES=["forecast","actual","combined"];
const WX_MODE_LABELS={forecast:"Forecast",actual:"Actual",combined:"Combined"};
const WX_VERSION="air-ema-72h-v0.2";
const WX_LEGACY_VERSION="air-ema-72h-v0.1";
const FFI_VERSION="ffi-60-30-10-v0.1";
const WX_LIMIT=1400000;
let wxBusy=false,wxMessage="",wxCandidate=null,wxDraft={},wxDraftMode="forecast",wxLastAttempt=0,wxQueued=null;
const wxNum=v=>Number.isFinite(v)?v:null;
const wxRound=v=>Math.round(v*10)/10;
const wxPostcode=v=>String(v??"").trim().toUpperCase().replace(/\s+/g," ");
function wxCoords(c){return !!c&&Number.isFinite(c.lat)&&Math.abs(c.lat)<=90&&Number.isFinite(c.lon)&&Math.abs(c.lon)<=180;}
function wxDistance(a,b){if(!wxCoords(a)||!wxCoords(b))return Infinity;const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlon=(b.lon-a.lon)*rad;return 12742000*Math.asin(Math.min(1,Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2)));}
function wxLocationValid(v){return (!v.postcode||typeof v.postcode==="string"&&v.postcode.length<=12)&&(!v.coords||wxCoords(v.coords))&&(!v.lakeCoords||Array.isArray(v.lakeCoords)&&v.lakeCoords.every(l=>typeof l.lake==="string"&&l.lake.length<=120&&wxCoords(l.coords)));}
function wxDateValid(v){return v==null||v===""||typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));}
function wxValid(w){return w==null||typeof w==="object"&&wxLocationValid(w)&&WX_MODES.includes(w.mode)&&Object.hasOwn(WX_MODELS,w.model)&&Array.isArray(w.batches)&&w.batches.length<=100&&Array.isArray(w.manual)&&w.manual.length<=1000&&w.batches.every(b=>validTime(b.at)&&wxCoords(b.coords)&&(b.windProfile===undefined||windProfileValid(b.windProfile))&&Array.isArray(b.models)&&b.models.every(m=>Object.hasOwn(WX_MODELS,m.id)&&Array.isArray(m.rows)&&m.rows.length<=600&&m.rows.every(r=>Array.isArray(r)&&(r.length===11||r.length===12&&(r[11]===null||Number.isFinite(r[11])&&r[11]>=0&&r[11]<=100))&&validTime(r[0])&&r.slice(1).every(v=>v===null||Number.isFinite(v)))))&&w.manual.every(m=>validTime(m.at)&&["pressure","air","water"].every(k=>m[k]===null||Number.isFinite(m[k])&&validTime(m[k+"At"])));}
function wxNew(p){const v=savedLocations.find(x=>locationKey(x.venue)===locationKey(p.venue));const postcode=wxPostcode(p.postcode??v?.postcode);const same=postcode===wxPostcode(v?.postcode);return {postcode,coords:same?(v?.lakeCoords?.find(l=>locationKey(l.lake)===locationKey(p.lake))?.coords??v?.coords??null):null,mode:preferences.weatherMode??"forecast",model:preferences.weatherModel??"ukmo_seamless",batches:[],manual:[]};}
function wxContext(){return matchActive()?state:preparedMatch;}
function wxSetup(ctx){return ctx===state?state.matchSetup:ctx;}
function wxEnsure(ctx){if(!ctx)return null;return ctx.weather??(ctx.weather=wxNew(wxSetup(ctx)??{venue:"",lake:""}));}
function wxLatest(w,id,t=Infinity){for(let i=(w?.batches?.length??0)-1;i>=0;i--){const b=w.batches[i];if(b.at>t||wxCoords(w.coords)&&wxDistance(w.coords,b.coords)>500)continue;const m=b.models.find(x=>x.id===id);if(m)return {b,m};}return null;}
function wxRow(m,t){if(!m?.rows?.length)return null;const h=Math.floor(t/3600000)*3600000;return m.rows.find(r=>r[0]===h)??null;}
function wxManual(w,t=Infinity){return [...(w?.manual??[])].reverse().find(m=>m.at<=t)??{pressure:null,air:null,water:null};}
function wxTarget(ctx){if(ctx===state)return Date.now();const date=ctx?.matchDate,now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");return date&&date!==today?Date.parse(date+"T12:00:00Z"):Date.now();}
function wxReading(w,t,manualAllowed=preferences.manualPressure,asOf=Date.now(),manualAsOf=asOf){
    const hit=wxLatest(w,w?.model,asOf),r=wxRow(hit?.m,t),m=wxManual(w,manualAsOf);
    const values={pressure:r?.[2]??null,air:r?.[1]??null,water:r?.[10]??null},sources={pressure:values.pressure===null?"missing":"forecast",air:values.air===null?"missing":"forecast",water:values.water===null?"missing":"estimated"};
    if(w&&w.mode!=="forecast")for(const [k,i] of [["pressure",2],["air",1],["water",10]]){
        if(k==="pressure"&&!manualAllowed||m[k]==null)continue;
        const baseline=wxRow(hit?.m,m[k+"At"])?.[i];
        if(w.mode==="combined"&&Number.isFinite(baseline)&&Number.isFinite(values[k])){values[k]=wxRound(values[k]+m[k]-baseline);sources[k]="calibrated";}
        else {values[k]=m[k];sources[k]="measured";}
    }
    return {values,sources,hit,r,manual:m};
}
function wxCompass(deg){return Number.isFinite(deg)?["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"][Math.round(((deg%360+360)%360)/22.5)%16]:"";}
function wxFFI(q,w,ctx,t,p=preferences){
    const v=q.values.water;if(!Number.isFinite(v))return {score:null,trend:null,clarity:null,trendSource:"missing",weight:0};
    const clamp=x=>Math.max(0,Math.min(100,x));
    const peak=Math.max(p.ffiWarm+1,(p.ffiWarm+p.ffiHigh)/2),hot=Math.max(peak+1,p.ffiHigh);
    const temp=clamp(v<p.ffiCold?40*v/Math.max(1,p.ffiCold):v<p.ffiWarm?40+30*(v-p.ffiCold)/(p.ffiWarm-p.ffiCold):v<=peak?70+30*(v-p.ffiWarm)/(peak-p.ffiWarm):100-60*(v-peak)/(hot-peak));
    let trend=null,trendSource="missing";
    if(w?.mode!=="forecast"&&q.sources.water==="measured"){
        const now=q.manual.waterAt,old=(w?.manual??[]).filter(m=>Number.isFinite(m.water)&&Number.isFinite(m.waterAt)&&now-m.waterAt>=3600000&&now-m.waterAt<=172800000).sort((a,b)=>Math.abs(now-a.waterAt-86400000)-Math.abs(now-b.waterAt-86400000))[0];
        if(old){trend=(v-old.water)*86400000/(now-old.waterAt);trendSource="measured";}
    }
    if(trend===null){const before=wxRow(q.hit?.m,t-86400000)?.[10];if(Number.isFinite(before)&&Number.isFinite(q.r?.[10])){trend=q.r[10]-before;trendSource="estimated";}}
    const clarity=wxSetup(ctx)?.clarity??null;
    let sum=temp*60,weight=60;
    if(trend!==null){sum+=clamp(50+25*trend)*30;weight+=30;}
    if(Number.isInteger(clarity)&&clarity>=1&&clarity<=10){sum+=(100-10*Math.abs(clarity-5))*10;weight+=10;}
    return {score:Math.round(sum/weight),trend:trend===null?null:wxRound(trend),clarity,trendSource,weight};
}
function wxFFIArrow(q,w,ctx,t,ffi,asOf=Date.now()){
    if(ffi.score===null||!w)return "";
    const earlier=t-1800000,oldQ=wxReading(w,earlier,preferences.manualPressure,asOf,Math.min(asOf,earlier));
    const old=wxFFI(oldQ,w,ctx,earlier);
    if(old.score===null||old.weight!==ffi.weight||old.trendSource!==ffi.trendSource||oldQ.sources.water!==q.sources.water)return "";
    return ffi.score>old.score?"↑":ffi.score<old.score?"↓":"→";
}
function wxSnapshot(t=Date.now()){
    const w=state.weather;if(!w)return null;const q=wxReading(w,t,preferences.manualPressure,t);
    const p=q.values.pressure,a=q.values.air,v=q.values.water;
    const indication=weatherIndication(p??preferences.fdiMidLow,v??preferences.ffiCold),ffi=wxFFI(q,w,state,t);
    const wp=windProfile(state,t),ws=windScores(q.r?.[3],q.r?.[4],wp);
    return {windSpeedScore:ws.speed,windDirectionScore:ws.direction,windSeason:wp.season,windSeasonMode:wp.mode,windScoreVersion:wp.version,windColorsEnabled:wp.enabled,mode:w.mode,model:w.model,download:q.hit?.b.at??null,valid:q.r?.[0]??null,pressure:p,air:a,water:v,pressureSource:q.sources.pressure,airSource:q.sources.air,waterSource:q.sources.water,manualPressureEnabled:preferences.manualPressure,ffiBand:v===null?null:indication.temperatureBand,fdi:p===null?null:indication.depth,online:navigator.onLine!==false,cached:!q.hit||navigator.onLine===false||t-q.hit.b.at>1200000,forecastLat:q.hit?.b.coords.lat??null,forecastLon:q.hit?.b.coords.lon??null,matchLat:w.coords?.lat??null,matchLon:w.coords?.lon??null,actualAirAt:q.manual.airAt??null,actualWaterAt:q.manual.waterAt??null,actualPressureAt:q.manual.pressureAt??null,forecastAir:q.r?.[1]??null,forecastPressure:q.r?.[2]??null,forecastWater:q.r?.[10]??null,wind:q.r?.[3]??null,windDirection:q.r?.[4]??null,algorithm:q.hit?.m.waterVersion??WX_LEGACY_VERSION,windCompass:wxCompass(q.r?.[4]),ffiScore:ffi.score,ffiVersion:FFI_VERSION,ffiTrend:ffi.trend,ffiTrendSource:ffi.trendSource,ffiClarity:ffi.clarity,ffiWeight:ffi.weight,waterHistory:q.hit?.m.waterHistory??"model-only"};
}
function wxRender(){
    const ctx=wxContext(),w=ctx?.weather,t=wxTarget(ctx),q=wxReading(w,t),v=q.values;
    for(const [k,id,unit] of [["pressure","pressure-reading"," hPa"],["air","air-reading"," °C"],["water","water-reading"," °C"]])$(id).textContent=k[0].toUpperCase()+" "+(v[k]===null?"--":v[k].toFixed(1))+unit;
    const estimated=v.water!==null&&["estimated","calibrated"].includes(q.sources.water);$("water-estimated-marker").hidden=!estimated;
    $("water-reading").setAttribute("aria-label",v.water===null?"Water temperature unavailable":v.water.toFixed(1)+" degrees Celsius"+(estimated?" estimated":" measured"));
    const label=$("weather-test-label");label.hidden=false;label.textContent=(w?.mode??preferences.weatherMode??"forecast").toUpperCase();
    const ind=weatherIndication(v.pressure??preferences.fdiMidLow,v.water??preferences.ffiCold);
    const ffi=wxFFI(q,w,ctx,t),arrow=wxFFIArrow(q,w,ctx,t,ffi),el=$("ffi-preview");el.textContent=ffi.score===null?"--":ffi.score+"%"+(arrow?" "+arrow:"");
    el.setAttribute("aria-label",ffi.score===null?"FFI unavailable":"FFI "+ffi.score+" percent, "+({"↑":"improving","↓":"declining","→":"stable"}[arrow]??"trend unavailable"));
    $("ffi-preview").style.color=v.water===null?"#9ca3af":ind.feedingColor;
    $("fdi-preview").textContent=v.pressure===null?"--":ind.depth;
    $("fdi-preview").style.color=v.pressure===null?"#9ca3af":ind.depthColor;
    windRender(q.r?.[3],q.r?.[4],ctx,t);
    if($("weather-dialog").open)wxRenderDialog(false);
    if($("match-forecast-dialog").open)wxRenderMatchForecast();
}
function wxRenderDialog(edit=true){
    const ctx=wxContext(),w=ctx?.weather,q=wxReading(w,wxTarget(ctx)),r=q.r;
    $("match-forecast-button").hidden=!matchActive();
    $("wx-model-value").textContent=WX_MODELS[w?.model??preferences.weatherModel];
    for(const id of ["wx-model-prev","wx-model-next"])$(id).disabled=storageBusy||loadFailed||startupRecoveryPending;
    $("weather-validity").textContent=(q.hit?WX_MODELS[w.model]+" · downloaded "+new Date(q.hit.b.at).toLocaleString()+" · valid "+(r?new Date(r[0]).toLocaleString():"unavailable")+(navigator.onLine===false||Date.now()-q.hit.b.at>1200000?" · cached":""):"No forecast available")+" · "+wxMessage;
    $("wx-detail").textContent=r?["Air "+(r[1]??"—")+"°C","Pressure "+(r[2]??"—")+" hPa","Estimated water "+(r[10]??"—")+"°C","Wind "+(r[3]??"—")+" mph / "+(wxCompass(r[4])||"—"),"Gust "+(r[5]??"—")+" mph","Cloud "+(r[6]??"—")+"%","Rain "+(r[7]??"—")+" mm","Humidity "+(r[8]??"—")+"%","Solar "+(r[9]??"—")+" W/m²"].join(" · "):"Forecast unavailable. No example values are used.";
    if(r&&r[10]===null)$("wx-detail").textContent+=" · Water estimate needs at least 24 consecutive hours of air data. Refresh when online.";
    if(r&&r[10]!==null)$("wx-detail").textContent+=" · Water history: "+(q.hit?.m.waterHistory??"model-only")+" (experimental)";
    $("wx-gps-accept").hidden=!wxCandidate||wxCandidate.ctx!==ctx;
    if(wxCandidate&&wxCandidate.ctx===ctx)$("weather-validity").textContent+=" · GPS confirmation pending";
    if(q.hit&&w.coords&&wxDistance(q.hit.b.coords,w.coords)>100)$("weather-validity").textContent+=" · Forecast uses earlier coordinates";
    $("wx-refresh").disabled=!ctx||wxBusy||storageBusy||loadFailed;
    if(!edit)return;
    $("wx-mode-value").textContent=WX_MODE_LABELS[wxDraftMode];
    for(const id of ["wx-mode-prev","wx-mode-next"])$(id).disabled=!ctx||storageBusy||loadFailed||startupRecoveryPending;
    for(const [key,min,max,unit] of WEATHER_STEPS){
        const disabled=!ctx||key==="pressure"&&!preferences.manualPressure,v=wxDraft[key]??null,id="weather-"+key;
        $(id+"-value").textContent=v===null?"—":v.toFixed(1)+unit;
        $(id+"-minus").disabled=disabled||v!==null&&v<=min;
        $(id+"-plus").disabled=disabled||v!==null&&v>=max;
        $(id+"-clear").disabled=disabled||v===null;
    }
    $("manual-pressure-status").textContent=preferences.manualPressure?"Enter only a measured sea-level corrected pressure.":"Manual pressure disabled in Settings.";
    $("weather-save").disabled=!ctx||storageBusy||loadFailed;
}
async function wxJSON(url){const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);try{const res=await fetch(url,{signal:c.signal,cache:"no-store"});if(!res.ok)throw Error("HTTP "+res.status);return await res.json();}finally{clearTimeout(timer);}}
function wxHistorySeed(history,first,cutoff){
    let estimate=null,count=0;
    for(let t=first-14*86400000;t<first&&t<cutoff;t+=3600000){
        const air=wxNum(history?.get(t));if(air===null){estimate=null;count=0;}else{estimate=estimate===null?air:estimate+(air-estimate)*(1-Math.exp(-1/72));count++;}
    }
    return first<=cutoff&&count>=24?estimate:null;
}
function wxRows(data,seed,history=null,cutoff=Infinity){
    const h=data.hourly;if(!h||!Array.isArray(h.time)||h.time.length>600)throw Error("Invalid hourly forecast");
    let estimate=null,count=0,last=null;
    return h.time.map((s,i)=>{
        const t=s*1000;if(!validTime(t)||last!==null&&t!==last+3600000)throw Error("Invalid forecast times");
        const vals=WX_FIELDS.map(k=>wxNum(h[k]?.[i])),air=vals[0];
        if(i===0){const initial=seed??wxHistorySeed(history,t,cutoff);if(initial!=null){estimate=initial;count=24;}}
        const input=air??(t<cutoff?wxNum(history?.get(t)):null);
        if(input!==null){estimate=estimate===null?input:estimate+(input-estimate)*(1-Math.exp(-1/72));count++;}else{estimate=null;count=0;}
        last=t;const probability=wxNum(h.precipitation_probability?.[i]);return [t,...vals,count>=24?wxRound(estimate):null,probability!==null&&probability>=0&&probability<=100?probability:null];
    });
}
function wxPersist(ctx,previous){if(ctx!==wxContext())return false;if(saveState(false))return true;ctx.weather=previous;wxMessage="Weather storage limit/error — previous data retained.";saveState(false);return false;}
function wxSaveCatalog(ctx,c,postcodeOnly=false){
    const p=wxSetup(ctx);if(!p||p.type==="test"&&ctx===state||p.rememberLocation===false)return;
    const i=savedLocations.findIndex(v=>locationKey(v.venue)===locationKey(p.venue));if(i<0)return;
    const old=savedLocations,entry={...old[i]};
    if(postcodeOnly){entry.postcode=ctx.weather.postcode;entry.coords=c;}
    else if(p.lake){entry.lakeCoords=[...(entry.lakeCoords??[]).filter(l=>locationKey(l.lake)!==locationKey(p.lake)),{lake:p.lake,coords:c}];}
    else entry.coords=c;
    savedLocations=old.map((v,j)=>j===i?entry:v);if(!saveState(false)){savedLocations=old;saveState(false);}
}
async function wxRefresh(ctx=wxContext(),force=false){
    if(!ctx||ctx!==wxContext()||loadFailed||storageBusy||startupRecoveryPending)return;
    if(wxBusy){if(force)wxQueued=ctx;return;}
    if(!force&&Date.now()-wxLastAttempt<900000)return;
    if(navigator.onLine===false){wxMessage="Offline — using saved forecast where available.";wxRender();return;}
    const w=wxEnsure(ctx);if(!w)return;wxBusy=true;wxLastAttempt=Date.now();wxMessage="Downloading forecasts…";wxRender();
    try{
        let c=w.coords;
        if(!wxCoords(c)&&w.postcode){
            const d=await wxJSON("https://api.postcodes.io/postcodes/"+encodeURIComponent(w.postcode));
            c={lat:d.result?.latitude,lon:d.result?.longitude,source:"postcode"};
            if(!wxCoords(c))throw Error("Postcode not found");
            if(ctx!==wxContext())return;
            const prev=ctx.weather;if(wxCoords(prev.coords)){c=prev.coords;}else{ctx.weather={...prev,coords:c};if(!wxPersist(ctx,prev))return;wxSaveCatalog(ctx,c,true);}
        }
        if(!wxCoords(c))throw Error("Add a venue postcode or confirm GPS location");
        const start=Date.now(),prior=ctx.weather,cutoff=Math.floor(start/3600000)*3600000;
        let historyPromise=null;
        const history=()=>historyPromise??(historyPromise=(async()=>{try{
            const query=new URLSearchParams({latitude:String(c.lat),longitude:String(c.lon),hourly:"temperature_2m",models:"best_match",timezone:"GMT",timeformat:"unixtime",past_days:"14",forecast_days:"1"});
            const d=await wxJSON("https://api.open-meteo.com/v1/forecast?"+query);
            return new Map((d.hourly?.time??[]).map((t,i)=>[t*1000,wxNum(d.hourly.temperature_2m?.[i])]));
        }catch{return new Map();}})());
        const results=await Promise.all(Object.keys(WX_MODELS).map(async id=>{
            try{
                const prev=wxLatest(prior,id),same=prev&&wxDistance(prev.b.coords,c)<500;
                const dayStart=Math.floor(start/86400000)*86400000,seedCandidate=same?wxRow(prev.m,dayStart-86400000-3600000)?.[10]:null;
                const query=new URLSearchParams({latitude:String(c.lat),longitude:String(c.lon),models:id,hourly:[...WX_FIELDS,"precipitation_probability"].join(","),wind_speed_unit:"mph",timezone:"GMT",timeformat:"unixtime",past_days:seedCandidate!=null?"1":"14",forecast_days:ctx===state?"3":"7"});
                let d;try{d=await wxJSON("https://api.open-meteo.com/v1/forecast?"+query);}catch(e){if(query.get("past_days")==="0")throw e;query.set("past_days","0");d=await wxJSON("https://api.open-meteo.com/v1/forecast?"+query);}
                const first=d.hourly?.time?.[0]*1000,seed=same?wxRow(prev.m,first-3600000)?.[10]:null;
                let rows=wxRows(d,seed),waterHistory=seed!=null?"model + saved seed":"model-only";
                const target=Math.floor(wxTarget(ctx)/3600000)*3600000;
                if(rows.some(r=>r[0]>=cutoff&&r[0]<=Math.max(target,cutoff+86400000)&&r[1]!==null&&r[10]===null)){
                    const hist=await history();
                    if(hist.size){rows=wxRows(d,seed,hist,cutoff);waterHistory+=" + best_match historical gap fill";}
                }
                if(!rows.some(r=>r[1]!==null&&r[2]!==null))throw Error("No usable forecast");
                return {id,rows,gridLat:wxNum(d.latitude),gridLon:wxNum(d.longitude),waterVersion:WX_VERSION,waterHistory};
            }catch(e){return {id,error:String(e.message).slice(0,160)};}
        }));
        if(ctx!==wxContext())return;
        const batch={at:Date.now(),requestedAt:start,coords:c,windProfile:windProfile(ctx),models:results.filter(m=>m.rows),errors:results.filter(m=>m.error)};
        const previous=ctx.weather,next={...previous,batches:[...previous.batches,batch]};
        if(JSON.stringify(next).length>WX_LIMIT||next.batches.length>100){wxMessage="Weather archive limit reached — saved forecasts retained.";return;}
        ctx.weather=next;if(!wxPersist(ctx,previous))return;
        wxMessage=batch.models.length+" / 4 models downloaded"+(batch.errors.length?" · unavailable: "+batch.errors.map(e=>WX_MODELS[e.id]).join(", "):"");
    }catch(e){wxMessage="Weather unavailable: "+e.message+" · saved data retained.";}
    finally{wxBusy=false;wxRender();const queued=wxQueued;wxQueued=null;if(queued===wxContext()&&queued)setTimeout(()=>wxRefresh(queued,true),0);}
}
function wxAcceptGPS(ctx,c){
    if(ctx!==wxContext()||!wxCoords(c))return;
    const w=wxEnsure(ctx),prev=w;ctx.weather={...w,coords:c};
    if(!wxPersist(ctx,prev))return;
    wxSaveCatalog(ctx,c);wxCandidate=null;wxRefresh(ctx,true);
}
/* R20: postcode is the venue reference; device GPS is requested separately. */
let wxSetupGeneration=0,wxSetupFix=null,wxSetupVenue=null,wxSetupStatus="",wxSetupPostcode="",wxSetupPending=false,wxSetupDelay=null,wxSetupLookup=null;
function wxSetupSelection(){return {venue:readLocationChoice("venue"),lake:readLocationChoice("lake"),postcode:wxPostcode($("setup-postcode").value)};}
function wxPostcodeKey(value){return wxPostcode(value).replace(/\s/g,"");}
function wxValidPostcode(value){return /^(?:GIR0AA|[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2})$/.test(wxPostcodeKey(value));}
function wxSetupKnown(p){
    const key=wxPostcodeKey(p.postcode);
    if(key&&key===wxSetupPostcode&&wxCoords(wxSetupVenue))return wxSetupVenue;
    const entry=savedLocations.find(v=>locationKey(v.venue)===locationKey(p.venue)&&wxPostcodeKey(v.postcode)===key);
    if(entry&&wxCoords(entry.coords)&&entry.coords.source==="postcode")return entry.coords;
    return null;
}
function wxSetupGPSFor(p){
    const known=wxSetupKnown(p);
    return wxCoords(known)&&wxDistance(known,wxSetupFix)<=500?wxSetupFix:known;
}
function wxDeviceGPS(done){
    if(!navigator.geolocation){done(null);return;}
    try{navigator.geolocation.getCurrentPosition(pos=>{
        const c={lat:pos.coords.latitude,lon:pos.coords.longitude,accuracy:pos.coords.accuracy,source:"gps",at:Date.now()};
        done(wxCoords(c)&&Number.isFinite(c.accuracy)&&c.accuracy<=100?c:null);
    },()=>done(null),{enableHighAccuracy:true,timeout:12000,maximumAge:0});}catch{done(null);}
}
async function wxResolvePostcode(postcode){
    const d=await wxJSON("https://api.postcodes.io/postcodes/"+encodeURIComponent(wxPostcodeKey(postcode)));
    const c={lat:d.result?.latitude,lon:d.result?.longitude,source:"postcode"};
    if(!wxCoords(c))throw Error("Postcode not found");return c;
}
function wxRenderSetupGPS(){
    if(!$("setup-dialog").open)return;
    const p=wxSetupSelection(),valid=wxValidPostcode(p.postcode),el=$("setup-gps-status");
    $("setup-weather-button").hidden=!valid;
    el.textContent=!valid?"Enter a venue postcode to check location.":(wxSetupStatus||"Checking venue location…")+(wxCoords(wxSetupFix)?wxDistance(wxSetupKnown(p),wxSetupFix)<=500?" Device GPS acquired near venue.":" Device GPS acquired; venue weather uses postcode.":"");
    el.classList.toggle("gps-ready",valid&&wxCoords(wxSetupKnown(p)));
}
function wxSetupChanged(){
    if(!$("setup-dialog").open)return;
    const p=wxSetupSelection(),key=wxValidPostcode(p.postcode)?wxPostcodeKey(p.postcode):"";
    if(key===wxSetupPostcode){wxRenderSetupGPS();return;}
    clearTimeout(wxSetupDelay);const generation=++wxSetupGeneration;
    wxSetupPostcode=key;wxSetupFix=null;wxSetupVenue=null;wxSetupLookup=null;wxSetupPending=false;wxSetupStatus="";
    wxRenderSetupGPS();if(!key)return;
    wxSetupDelay=setTimeout(()=>{
        if(generation!==wxSetupGeneration||!$("setup-dialog").open)return;
        wxSetupPending=true;wxSetupStatus="Checking venue postcode and GPS…";wxRenderSetupGPS();
        const current=()=>generation===wxSetupGeneration&&$("setup-dialog").open;
        wxDeviceGPS(c=>{if(!current())return;wxSetupFix=c;wxRenderSetupGPS();});
        const known=wxSetupKnown(p);
        wxSetupLookup=(wxCoords(known)?Promise.resolve(known):wxResolvePostcode(p.postcode)).then(c=>{
            if(current()){wxSetupVenue=c;wxSetupStatus="Venue postcode located. GPS is refreshed at match start.";wxSetupPending=false;wxRenderSetupGPS();}return c;
        }).catch(()=>{if(current()){wxSetupStatus="Postcode location unavailable. Setup can continue offline.";wxSetupPending=false;wxRenderSetupGPS();}return null;});
    },350);
}
function wxStart(){
    if(!matchActive())return;
    const match=state,original=match.weather?.coords;
    wxDeviceGPS(c=>{
        if(state!==match||!matchActive())return;
        if(wxCoords(c)){
            const prev=wxEnsure(match);match.weather={...prev,coords:c};
            if(wxPersist(match,prev)&&wxDistance(original,c)<=500)wxSaveCatalog(match,c);
        }
        wxRefresh(match,true);
    });
}
/* Venue weather preview: independent of current device GPS and match records. */
const WX_PREVIEW_CACHE="PMCDEV_venue_weather_preview_v1";
let wxPreviewGeneration=0;
function wxPreviewKey(postcode,model){return wxPostcodeKey(postcode)+"|"+model;}
function wxPreviewRead(key){
    try{const entries=JSON.parse(localStorage.getItem(WX_PREVIEW_CACHE)||"{}"),v=entries[key];
        return v&&Number.isFinite(v.at)&&wxCoords(v.coords)&&Array.isArray(v.rows)&&v.rows.length<=600&&v.rows.every(r=>Array.isArray(r)&&(r.length===4||r.length===12)&&Number.isFinite(r[0])&&r.slice(1).every(n=>n===null||Number.isFinite(n)))?v:null;
    }catch{return null;}
}
function wxPreviewSave(key,value){
    try{const entries=JSON.parse(localStorage.getItem(WX_PREVIEW_CACHE)||"{}");entries[key]=value;
        localStorage.setItem(WX_PREVIEW_CACHE,JSON.stringify(Object.fromEntries(Object.entries(entries).sort((a,b)=>b[1].at-a[1].at).slice(0,12))));return true;
    }catch{return false;}
}
function wxPreviewRows(data,now,history=null){
    const end=Math.floor(now/3600000)*3600000;
    const rows=wxRows(data,null,history,end).filter(r=>r[0]>=end-72*3600000&&r[0]<=end);
    const byTime=new Map(rows.map(r=>[r[0],[r[0],r[2],r[1],r[10]]]));
    return Array.from({length:73},(_,i)=>{const t=end-(72-i)*3600000;return byTime.get(t)??[t,null,null,null];});
}
function wxPreviewChart(id,rows,series,unit,window=null){
    const svg=$(id),ns="http://www.w3.org/2000/svg";svg.replaceChildren();
    const add=(tag,attrs,label)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(label!==undefined)n.textContent=label;svg.appendChild(n);return n;};
    const values=rows.flatMap(r=>series.map(s=>r[s.index])).filter(Number.isFinite);
    if(!values.length){add("text",{x:160,y:65,"text-anchor":"middle",fill:"#aab7c4","font-size":12},"No data available");return;}
    let min=Math.min(...values),max=Math.max(...values);const pad=Math.max(unit==="hPa"?1:.5,(max-min)*.08);min-=pad;max+=pad;if(unit==="%"){min=0;max=100;}
    const X=i=>window?39+272*(rows[i][0]-window.start)/(window.end-window.start):39+i*272/Math.max(1,rows.length-1),Y=v=>12+(max-v)*94/(max-min);
    for(let i=0;i<(unit==="%"?5:4);i++){const v=max-i*(max-min)/(unit==="%"?4:3),y=Y(v);add("line",{x1:39,x2:311,y1:y,y2:y,stroke:"#344454","stroke-dasharray":"3 3"});add("text",{x:35,y:y+3,"text-anchor":"end",fill:"#aab7c4","font-size":9},v.toFixed(unit==="hPa"||unit==="%"?0:1));}
    for(const s of series){let path="",last=false;rows.forEach((r,i)=>{const v=r[s.index];if(!Number.isFinite(v)){last=false;return;}path+=(last?" L":" M")+X(i).toFixed(2)+" "+Y(v).toFixed(2);last=true;});if(path)add("path",{d:path,fill:"none",stroke:s.color,"stroke-width":2,"stroke-linejoin":"round"});rows.forEach((r,i)=>{if(Number.isFinite(r[s.index])&&!Number.isFinite(rows[i-1]?.[s.index])&&!Number.isFinite(rows[i+1]?.[s.index]))add("circle",{cx:X(i),cy:Y(r[s.index]),r:2,fill:s.color});});}
    if(window){
        const tx=t=>39+272*(t-window.start)/(window.end-window.start),fmt=t=>new Date(t).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});
        for(let i=0;i<=4;i++){const t=window.start+(window.end-window.start)*i/4;add("text",{x:tx(t),y:123,fill:"#aab7c4","font-size":9,"text-anchor":i===0?"start":i===4?"end":"middle"},fmt(t));}
        if(window.now>=window.start&&window.now<=window.end)add("line",{x1:tx(window.now),x2:tx(window.now),y1:9,y2:107,stroke:"#f8fafc","stroke-width":1.5,"stroke-dasharray":"3 3"});
    }else for(const [i,label] of [[0,"−72h"],[24,"−48h"],[48,"−24h"],[72,"End"]])add("text",{x:X(i),y:123,fill:"#aab7c4","font-size":9,"text-anchor":i===0?"start":i===72?"end":"middle"},label);
}
let setupWeatherMode="match",setupWeatherValue=null,setupWeatherModel=null,setupWeatherNotice="",setupWeatherWindow=null;
function wxPlannedWindow(date,time,duration){const start=new Date(date+"T"+time).getTime();return Number.isFinite(start)&&Number.isFinite(duration)&&duration>0?{start,end:start+duration}:null;}
function wxRainColumns(id,rows,index,window){const svg=$(id),ns="http://www.w3.org/2000/svg";svg.replaceChildren();const add=(tag,attrs,label)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(label!==undefined)n.textContent=label;svg.appendChild(n);};const x=t=>39+272*(t-window.start)/(window.end-window.start),y=v=>106-v*.94;for(const v of [0,25,50,75,100]){add("line",{x1:39,x2:311,y1:y(v),y2:y(v),stroke:"#344454","stroke-dasharray":"3 3"});add("text",{x:35,y:y(v)+3,"text-anchor":"end",fill:"#aab7c4","font-size":9},v+"%");}let count=0;for(let i=0;i<rows.length-1;i++){const v=rows[i][index];if(!Number.isFinite(v))continue;count++;const left=x(rows[i][0]),right=x(rows[i+1][0]),width=Math.max(.5,right-left-1);add("rect",{x:left+.5,y:y(v),width,height:Math.max(v===0?1:0,106-y(v)),fill:"#60a5fa"});if(width>=22)add("text",{x:(left+right)/2,y:Math.max(8,y(v)-3),"text-anchor":"middle",fill:"#e2e8f0","font-size":8},Math.round(v)+"%");}if(!count)add("text",{x:175,y:60,"text-anchor":"middle",fill:"#aab7c4","font-size":11},"No data available");for(let i=0;i<=4;i++){const t=window.start+(window.end-window.start)*i/4;add("text",{x:x(t),y:123,fill:"#aab7c4","font-size":9,"text-anchor":i===0?"start":i===4?"end":"middle"},new Date(t).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"}));}if(window.now>=window.start&&window.now<=window.end)add("line",{x1:x(window.now),x2:x(window.now),y1:9,y2:107,stroke:"#f8fafc","stroke-width":1.5,"stroke-dasharray":"3 3"});}
function wxPrevailingWind(rows){const bins=Array(16).fill(0);let total=0;for(let i=0;i<rows.length-1;i++){const d=rows[i][6],dt=rows[i+1][0]-rows[i][0];if(!Number.isFinite(d)||dt<=0||rows[i][5]===0)continue;bins[Math.round(((d%360+360)%360)/22.5)%16]+=dt;total+=dt;}if(!total)return null;const max=Math.max(...bins),ties=bins.filter(v=>v===max).length;return {deg:bins.indexOf(max)*22.5,share:Math.round(max/total*100),ties};}
function wxRenderPrevailingWind(rows){const p=wxPrevailingWind(rows),arrow=$("setup-wind-arrow"),label=$("setup-wind-direction");arrow.style.display=p&&p.ties===1?"":"none";if(p&&p.ties===1)arrow.setAttribute("transform","rotate("+((p.deg+180)%360)+" 80 80)");label.textContent=!p?"Unavailable":p.ties>1?"Variable — no single prevailing direction":wxCompass(p.deg)+" · "+p.deg+"° · Wind from "+wxCompass(p.deg)+" ("+p.share+"% of available period)";}
function wxPreviewRender(value,model,notice){setupWeatherValue=value;setupWeatherModel=model;setupWeatherNotice=notice;const planned=setupWeatherWindow;if(!planned)return;const start=setupWeatherMode==="history"?planned.start-72*3600000:planned.start,end=setupWeatherMode==="history"?planned.start:planned.end,window={start,end,now:Date.now()};const rows=wxMatchForecastRows(value,start,end);$("setup-weather-title").textContent=setupWeatherMode==="history"?"Previous 3 Days":"Match Forecast";for(const k of ["history","match"])$("setup-weather-"+k).setAttribute("aria-pressed",String(k===setupWeatherMode));$("setup-weather-status").textContent=notice+(value?" · "+WX_MODELS[model]+" · downloaded "+new Date(value.at).toLocaleString("en-GB"):"");$("setup-weather-period").textContent=new Date(start).toLocaleString("en-GB")+" – "+new Date(end).toLocaleString("en-GB");wxPreviewChart("setup-pressure-chart",rows,[{index:1,color:"#ffd166"}],"hPa",window);wxPreviewChart("setup-temperature-chart",rows,[{index:2,color:"#fb923c"},{index:3,color:"#60a5fa"}],"°C",window);wxRainColumns("setup-rain-chart",rows,4,window);wxPreviewChart("setup-wind-chart",rows,[{index:5,color:"#86efac"}],"mph",window);wxRenderPrevailingWind(rows);const summary=(i,u)=>{const first=rows[0]?.[i],last=rows.at(-1)?.[i];return Number.isFinite(last)?last.toFixed(1)+u+(Number.isFinite(first)?" ("+(last-first>=0?"+":"")+(last-first).toFixed(1)+u+" change)":""):"Unavailable";};$("setup-weather-pressure").textContent=summary(1," hPa");$("setup-weather-air").textContent=summary(2,"°C");$("setup-weather-water").textContent=summary(3,"°C");}
async function wxOpenSetupWeather(){const p=wxSetupSelection();if(!wxValidPostcode(p.postcode))return;const planned=wxPlannedWindow($("setup-date").value,$("setup-start-time").value,Number($("setup-duration").value)*60000);if(!planned){alert("Select a valid match date, start time and duration.");return;}setupWeatherWindow=planned;setupWeatherMode="match";const generation=++wxPreviewGeneration,model=preparedMatch&&wxPostcodeKey(preparedMatch.postcode)===wxPostcodeKey(p.postcode)?preparedMatch.weather?.model??preferences.weatherModel:preferences.weatherModel,key=wxPreviewKey(p.postcode,model)+"|r38",cached=wxPreviewRead(key),dialog=$("setup-weather-dialog");dialog.showModal();$("setup-weather-title").focus({preventScroll:true});dialog.scrollTop=0;wxPreviewRender(cached,model,cached?"Cached data — refreshing…":"Downloading venue weather…");const current=()=>generation===wxPreviewGeneration&&dialog.open;if(navigator.onLine===false){wxPreviewRender(cached,model,cached?"Offline — cached data":"Offline — no cached data");return;}try{const coords=wxSetupKnown(p)??await wxSetupLookup??await wxResolvePostcode(p.postcode);if(!wxCoords(coords))throw Error("Venue postcode unavailable");const query=new URLSearchParams({latitude:String(coords.lat),longitude:String(coords.lon),models:model,hourly:[...WX_FIELDS,"precipitation_probability"].join(","),wind_speed_unit:"mph",timezone:"GMT",timeformat:"unixtime",past_days:"14",forecast_days:"7"});const data=await wxJSON("https://api.open-meteo.com/v1/forecast?"+query),at=Date.now();let rows=wxRows(data,null,null,at);if(rows.some(r=>r[10]===null)){try{const q=new URLSearchParams({latitude:String(coords.lat),longitude:String(coords.lon),models:"best_match",hourly:"temperature_2m",timezone:"GMT",timeformat:"unixtime",past_days:"14",forecast_days:"7"});const d=await wxJSON("https://api.open-meteo.com/v1/forecast?"+q),history=new Map((d.hourly?.time??[]).map((t,i)=>[t*1000,wxNum(d.hourly.temperature_2m?.[i])]));rows=wxRows(data,null,history,at);}catch{}}const value={at,coords,rows};const saved=wxPreviewSave(key,value);if(current())wxPreviewRender(value,model,saved?"Model forecast and history":"Model data — cache not saved");}catch(e){if(current())wxPreviewRender(cached,model,"Weather unavailable: "+e.message+(cached?" — cached data":""));}}
function wxMatchForecastRows(model,start,end){
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
    const times=[start];for(let t=(Math.floor(start/3600000)+1)*3600000;t<end&&times.length<600;t+=3600000)times.push(t);times.push(end);
    return times.map(t=>{const r=wxRow(model,t);return [t,r?.[2]??null,r?.[1]??null,r?.[10]??null,r?.[11]??null,r?.[3]??null,r?.[4]??null];});
}
function wxRenderMatchForecast(){
    const dialog=$("match-forecast-dialog");if(!dialog.open)return;
    const start=state.startTime,end=start+state.duration,model=state.weather?.model??preferences.weatherModel,hit=wxLatest(state.weather,model),rows=wxMatchForecastRows(hit?.m,start,end);
    const window={start,end,now:Date.now()},fmt=t=>new Date(t).toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
    $("match-forecast-period").textContent=fmt(start)+" – "+fmt(end);
    $("match-forecast-status").textContent=WX_MODELS[model]+(hit?" · downloaded "+fmt(hit.b.at)+(navigator.onLine===false?" · offline cache":" · saved forecast"):" · no forecast downloaded")+(wxBusy?" · refreshing…":"");
    wxPreviewChart("match-pressure-chart",rows,[{index:1,color:"#ffd166"}],"hPa",window);
    wxPreviewChart("match-temperature-chart",rows,[{index:2,color:"#fb923c"},{index:3,color:"#60a5fa"}],"°C",window);
    wxRainColumns("match-rain-chart",rows,4,window);
    $("match-forecast-refresh").disabled=!matchActive()||wxBusy||storageBusy||loadFailed||navigator.onLine===false;
}
function wxOpenMatchForecast(){
    if(!matchActive())return;
    $("match-forecast-dialog").showModal();wxRenderMatchForecast();
}
function wxOpen(){
    const ctx=wxContext(),w=ctx?wxEnsure(ctx):null;wxDraft={...wxManual(w)};wxDraftMode=w?.mode??preferences.weatherMode??"forecast";
    if(!preferences.manualPressure)wxDraft.pressure=null;
    $("weather-dialog").showModal();$("weather-dialog").scrollTop=0;$("weather-heading").focus({preventScroll:true});wxRenderDialog();
}
function wxApply(clear=false){
    const ctx=wxContext();if(!ctx||storageBusy||loadFailed)return;
    const w=wxEnsure(ctx),prev=w,now=Date.now(),old=wxManual(w);
    const m={at:now};for(const k of ["pressure","air","water"]){const v=clear||k==="pressure"&&!preferences.manualPressure?null:wxDraft[k]??null;m[k]=v;m[k+"At"]=v===null?null:v===old[k]?old[k+"At"]??now:now;}
    if(w.manual.length>=1000){alert("Manual weather log limit reached.");return;}
    if(!clear&&["pressure","air","water"].some(k=>m[k]!=null&&m[k]!==old[k])&&!confirm("Confirm that the entered values are actual measurements from your instruments, not suggested forecast values."))return;
    ctx.weather={...w,mode:wxDraftMode,manual:[...w.manual,m]};
    if(wxPersist(ctx,prev)){$("weather-dialog").close();wxRender();}
}
function wxSelectModel(model){
    if(!Object.hasOwn(WX_MODELS,model)||storageBusy||loadFailed||startupRecoveryPending)return false;
    const ctx=wxContext(),previous=preferences,old=ctx?.weather;
    preferences={...preferences,weatherModel:model};
    if(ctx){const w=wxEnsure(ctx);ctx.weather={...w,model};}
    if(!saveState()){preferences=previous;if(ctx){if(old===undefined)delete ctx.weather;else ctx.weather=old;}renderPreferences();wxRender();return false;}
    renderPreferences();wxRender();return true;
}
function wxCycleModel(direction){
    const ids=Object.keys(WX_MODELS),current=wxContext()?.weather?.model??preferences.weatherModel;
    return wxSelectModel(ids[(ids.indexOf(current)+direction+ids.length)%ids.length]);
}
function wxBind(){
    $("weather-panel").addEventListener("click",wxOpen);
    for(const [suffix,direction] of [["prev",-1],["next",1]])$("wx-mode-"+suffix).addEventListener("click",()=>{
        if(!wxContext()||storageBusy||loadFailed||startupRecoveryPending)return;
        wxDraftMode=WX_MODES[(WX_MODES.indexOf(wxDraftMode)+direction+WX_MODES.length)%WX_MODES.length];wxRenderDialog();
    });
    for(const id of ["setup-venue","setup-lake","setup-venue-new","setup-lake-new","setup-postcode"])for(const event of ["change","input"])$(id).addEventListener(event,()=>{queueMicrotask(wxSetupChanged);});
    $("setup-dialog").addEventListener("close",()=>{++wxSetupGeneration;clearTimeout(wxSetupDelay);wxSetupPostcode="";wxSetupFix=null;wxSetupVenue=null;wxSetupLookup=null;wxSetupPending=false;});
    $("setup-weather-button").addEventListener("click",wxOpenSetupWeather);for(const k of ["history","match"])$("setup-weather-"+k).addEventListener("click",()=>{setupWeatherMode=k;wxPreviewRender(setupWeatherValue,setupWeatherModel,setupWeatherNotice);});
    $("match-forecast-button").addEventListener("click",wxOpenMatchForecast);
    $("match-forecast-close").addEventListener("click",()=>$("match-forecast-dialog").close());
    $("match-forecast-refresh").addEventListener("click",()=>wxRefresh(state,true));
    $("setup-weather-close").addEventListener("click",()=>$("setup-weather-dialog").close());
    $("setup-weather-dialog").addEventListener("close",()=>{++wxPreviewGeneration;});
    $("wx-model-prev").addEventListener("click",()=>wxCycleModel(-1));$("wx-model-next").addEventListener("click",()=>wxCycleModel(1));
    $("wx-refresh").addEventListener("click",()=>wxRefresh(wxContext(),true));
    $("wx-gps-accept").addEventListener("click",()=>{if(wxCandidate&&wxCandidate.ctx===wxContext()&&confirm("Use this GPS location for the match and remember it for this lake?"))wxAcceptGPS(wxCandidate.ctx,wxCandidate.c);});
    for(const [key,min,max] of WEATHER_STEPS){
        for(const [suffix,direction] of [["minus",-1],["plus",1]])$("weather-"+key+"-"+suffix).addEventListener("click",()=>{
            if(key==="pressure"&&!preferences.manualPressure)return;
            const v=wxDraft[key],suggestion=wxReading(wxContext()?.weather,wxTarget(wxContext())).values[key];
            wxDraft[key]=v==null?wxRound(Math.max(min,Math.min(max,suggestion??(key==="pressure"?1013.2:10)))):wxRound(Math.max(min,Math.min(max,v+direction*.1)));wxRenderDialog();
        });
        $("weather-"+key+"-clear").addEventListener("click",()=>{wxDraft[key]=null;wxRenderDialog();});
    }
    $("weather-save").addEventListener("click",()=>wxApply());$("weather-reset").addEventListener("click",()=>wxApply(true));$("weather-cancel").addEventListener("click",()=>$("weather-dialog").close());
    $("wx-primary-prev").addEventListener("click",()=>wxCycleModel(-1));$("wx-primary-next").addEventListener("click",()=>wxCycleModel(1));
    $("wx-default-mode").addEventListener("change",()=>applyPreferences({...preferences,weatherMode:$("wx-default-mode").value}));
    $("export-weather").addEventListener("click",()=>wxExport([state]));
    $("export-all-weather").addEventListener("click",async()=>{if(matchActive()||resultsPending()||storageBusy)return;try{await ensureArchived();wxExport(await getAllMatchesFromDB());}catch(e){alert("Weather history export failed: "+e.message);}});
    window.addEventListener("online",()=>wxRefresh(wxContext(),true));
    setInterval(()=>{if(matchActive())wxRefresh(state);},60000);
}
const WX_EVENT_COLUMNS=["Weather_Mode","Weather_Model","Weather_Download_UTC","Weather_Valid_UTC","Pressure_hPa","Air_C","Water_C","Pressure_Source","Air_Source","Water_Source","FFI_Temperature_Band","FDI_Provisional","Manual_Pressure_Enabled","Network_Hint","Water_Model","Cached_Forecast","Forecast_Latitude","Forecast_Longitude","Match_Latitude","Match_Longitude","Actual_Air_Measured_UTC","Actual_Water_Measured_UTC","Actual_Pressure_Measured_UTC","Forecast_Air_C","Forecast_Pressure_hPa","Forecast_Water_C","Wind_mph","Wind_deg","Wind_Compass","FFI_Score_pct","FFI_Model","FFI_Water_Trend_C_per_24h","FFI_Trend_Source","FFI_Clarity","FFI_Available_Weight_pct","Water_History_Source","Wind_Speed_Score","Wind_Direction_Score","Wind_Season","Wind_Season_Mode","Wind_Score_Version","Wind_Colours_Enabled"];
function wxISO(t){return t==null?"":new Date(t).toISOString();}
function wxCSVCell(v){return typeof v==="number"&&Number.isFinite(v)?String(v):csvText(v);}
function wxEventCSV(event,match=null){const w=event?.weather;if(!w){const row=WX_EVENT_COLUMNS.map(()=>"");if(match?.weather){row[0]=csvText(match.weather.mode);row[1]=csvText(match.weather.model);}return row;}return [w.mode,w.model,wxISO(w.download),wxISO(w.valid),w.pressure??"",w.air??"",w.water??"",w.pressureSource,w.airSource,w.waterSource,w.ffiBand??"",w.fdi??"",w.manualPressureEnabled,w.online?"online_hint":"offline",w.algorithm,w.cached??"",w.forecastLat,w.forecastLon,w.matchLat,w.matchLon,wxISO(w.actualAirAt),wxISO(w.actualWaterAt),wxISO(w.actualPressureAt),w.forecastAir,w.forecastPressure,w.forecastWater,w.wind,w.windDirection,w.windCompass??wxCompass(w.windDirection),w.ffiScore,w.ffiVersion,w.ffiTrend,w.ffiTrendSource,w.ffiClarity,w.ffiWeight,w.waterHistory,w.windSpeedScore,w.windDirectionScore,w.windSeason,w.windSeasonMode,w.windScoreVersion,w.windColorsEnabled].map(wxCSVCell);}
function windForecastCSV(r,p){if(!windProfileValid(p))return Array(6).fill("");const s=windScores(r[3],r[4],p);return [s.speed,s.direction,p.season,p.mode,p.version,p.enabled];}
function wxExport(matches,returnText=false){
    if(matchActive()||storageBusy)return;
    const cols=["Match_ID","Record_Type","Download_or_Measurement_UTC","Valid_UTC","Model","Latitude","Longitude","Grid_Latitude","Grid_Longitude","Air_C","Pressure_hPa","Wind_mph","Wind_deg","Gust_mph","Cloud_pct","Rain_mm","Humidity_pct","Solar_W_m2","Estimated_Water_C","Water_Model","Error","Actual_Air_C","Actual_Pressure_hPa","Actual_Water_C","Air_Measured_UTC","Pressure_Measured_UTC","Water_Measured_UTC","Wind_Compass","Water_History_Source","Wind_Speed_Score","Wind_Direction_Score","Wind_Season","Wind_Season_Mode","Wind_Score_Version","Wind_Colours_Enabled","Precipitation_Probability_Pct"];
    const rows=[cols.join(",")];const push=r=>rows.push([...r,...Array(Math.max(0,cols.length-r.length)).fill("")].map(wxCSVCell).join(","));
    for(const m of matches){if(m.startTime==null||m.endTime==null||!m.weather)continue;const id=wxISO(m.startTime),w=m.weather;
        for(const b of w.batches){for(const model of b.models)for(const r of model.rows)push([id,"Forecast",wxISO(b.at),wxISO(r[0]),model.id,b.coords.lat,b.coords.lon,model.gridLat,model.gridLon,...r.slice(1,11),model.waterVersion??WX_LEGACY_VERSION,...Array(7).fill(""),wxCompass(r[4]),model.waterHistory??"model-only",...windForecastCSV(r,b.windProfile),r[11]??""]);for(const e of b.errors??[])push([id,"Unavailable",wxISO(b.at),"",e.id,b.coords.lat,b.coords.lon,...Array(13).fill(""),e.error]);}
        for(const a of w.manual)push([id,"Manual",wxISO(a.at),...Array(18).fill(""),a.air,a.pressure,a.water,wxISO(a.airAt),wxISO(a.pressureAt),wxISO(a.waterAt)]);
    }
    if(returnText)return rows.join("\r\n");
    if(rows.length===1){alert("No completed weather data to export.");return;}
    const url=URL.createObjectURL(new Blob([rows.join("\r\n")],{type:"text/csv;charset=utf-8;"})),link=document.createElement("a");link.href=url;link.download=STORAGE_KEY+"_Weather_"+new Date().toISOString().replace(/[:.]/g,"-")+".csv";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
