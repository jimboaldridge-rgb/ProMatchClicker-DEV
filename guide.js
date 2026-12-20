/* Read-only simulator. Does not access match state, storage or the network. */
(() => {
    "use strict";
    const byId = id => document.getElementById(id);
    const water = byId("guide-water-start"), air = byId("guide-air-start");
    if (!water || !air) return;
    const estimate = (start, outside, hours) => outside + (start - outside) * Math.exp(-hours / 72);
    const y = temp => 162 - (temp + 10) * 3.2;
    const fmt = value => value.toFixed(1) + "°C";
    function render() {
        const start = Number(water.value), outside = Number(air.value);
        if (!Number.isFinite(start) || !Number.isFinite(outside)) return;
        byId("guide-water-value").textContent = start + "°C";
        byId("guide-air-value").textContent = outside + "°C";
        for (const hour of [24, 48, 72]) byId("guide-water-" + hour).textContent = fmt(estimate(start, outside, hour));
        byId("guide-air-line").setAttribute("d", "M36 " + y(outside) + "H316");
        const points = Array.from({length:145}, (_, hour) => (hour ? "L" : "M") + (36 + hour * 280 / 144).toFixed(2) + " " + y(estimate(start, outside, hour)).toFixed(2));
        byId("guide-water-line").setAttribute("d", points.join(" "));
    }
    water.addEventListener("input", render);
    air.addEventListener("input", render);
    byId("guide-sim-reset").addEventListener("click", () => { water.value = "8"; air.value = "2"; render(); });
    render();
})();

/* R21: offline PDF from every guide topic, including collapsed content. */
(() => {
    "use strict";
    const clean = value => String(value).replace(/\u00b0/g," deg ").replace(/\u00d7/g," x ").replace(/\u2192/g," -> ").replace(/\u2191/g,"Up").replace(/\u2193/g,"Down").replace(/[\u2212\u2013\u2014]/g,"-").replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u00b7/g," - ").replace(/[^\x20-\x7e]/g," ").replace(/\s+/g," ").trim();
    const escape = value => clean(value).replace(/[\\()]/g,"\\$&");
    function buildGuidePDF(topics,date,measure){
        const pages=[];let page=[],y=0;
        const write=(x,y,text,size=11,bold=false,color="0.12 0.17 0.23")=>page.push("BT /"+(bold?"F2":"F1")+" "+size+" Tf "+color+" rg 1 0 0 1 "+x+" "+y+" Tm ("+escape(text)+") Tj ET");
        const nextPage=()=>{
            if(page.length){write(44,29,"ProMatchClicker DEV | User guide",9);write(505,29,"Page "+(pages.length+1),9);pages.push(page.join("\n"));}
            page=[];write(44,803,"ProMatchClicker",21,true,"0.12 0.34 0.47");write(44,781,"Complete User Guide | v0.2.5 PREVIEW R21 | "+date,10);page.push("0.12 0.34 0.47 RG 44 769 m 551 769 l S");y=748;
        };
        const wrap=(text,size,bold)=>{
            const lines=[];let line="";
            for(const word of clean(text).split(" ")){
                const candidate=line?line+" "+word:word;
                if(line&&measure(candidate,size,bold)>500){lines.push(line);line=word;}else line=candidate;
            }
            if(line)lines.push(line);return lines;
        };
        nextPage();
        for(const [i,topic] of topics.entries()){
            if(y<110)nextPage();
            for(const line of wrap((i+1)+". "+topic.title,14,true)){write(44,y,line,14,true,"0.12 0.34 0.47");y-=19;}
            y-=4;
            for(const block of topic.blocks){
                for(const line of wrap(block,11,false)){if(y<55)nextPage();write(44,y,line);y-=15;}
                y-=7;
            }
            y-=8;
        }
        if(page.length){write(44,29,"ProMatchClicker DEV | User guide",9);write(505,29,"Page "+(pages.length+1),9);pages.push(page.join("\n"));}
        const objects=["<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
        const kids=[];
        for(const content of pages){const n=objects.length+1;kids.push(n+" 0 R");objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents "+(n+1)+" 0 R >>","<< /Length "+content.length+" >>\nstream\n"+content+"\nendstream");}
        objects[1]="<< /Type /Pages /Count "+pages.length+" /Kids ["+kids.join(" ")+"] >>";
        let pdf="%PDF-1.4\n";const offsets=[0];
        objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";});
        const xref=pdf.length;pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n";
        for(const offset of offsets.slice(1))pdf+=String(offset).padStart(10,"0")+" 00000 n \n";
        return pdf+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
    }
    function guideTopics(){
        return Array.from(document.querySelectorAll("#instructions-guide .guide-topic")).map(topic=>{
            const blocks=[];
            for(const node of topic.querySelector(".guide-content").children){
                if(node.matches(".guide-simulator")){
                    blocks.push("Interactive water temperature simulator (in the app). Explore a constant air temperature over six days. Change starting water and air temperatures with the sliders; the graph and 24, 48 and 72 hour estimates update. Reset example returns to 8 deg C water and 2 deg C air. This demonstration is independent of match data and settings.");
                }else if(node.matches(".guide-formula")){
                    blocks.push("New water = previous water + (air - previous water) x (1 - exp(-1/72)).");
                }else if(node.matches(".guide-key")){
                    blocks.push("Colour key: "+Array.from(node.children).map(el=>el.textContent).join(" | "));
                }else if(node.matches("dl")){
                    for(const term of node.querySelectorAll("dt"))blocks.push(term.textContent+": "+term.nextElementSibling.textContent);
                }else blocks.push(node.textContent);
            }
            return {title:topic.querySelector("summary").textContent,blocks};
        });
    }
    const button=document.getElementById("guide-export-pdf");
    if(!button)return;
    button.addEventListener("click",()=>{
        const status=document.getElementById("guide-pdf-status");
        try{
            const ctx=document.createElement("canvas").getContext("2d");
            const measure=(text,size,bold)=>{if(!ctx)return text.length*size*.65;ctx.font=(bold?"bold ":"")+size+"px Arial";return ctx.measureText(text).width;};
            const pdf=buildGuidePDF(guideTopics(),new Date().toLocaleDateString("en-GB"),measure);
            const blob=new Blob([pdf],{type:"application/pdf"});
            const url=URL.createObjectURL(blob),link=document.createElement("a");
            link.href=url;link.download="ProMatchClicker_DEV_R21_User_Guide.pdf";document.body.appendChild(link);link.click();link.remove();
            setTimeout(()=>URL.revokeObjectURL(url),60000);
            status.textContent="PDF generated. Check Files or Downloads, or use the PDF preview share menu.";
        }catch(error){status.textContent="PDF export failed: "+error.message;}
    });
})();
