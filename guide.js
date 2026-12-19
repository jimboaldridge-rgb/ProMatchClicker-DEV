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
