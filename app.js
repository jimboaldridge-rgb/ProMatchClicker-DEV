const STORAGE_KEY = "ProMatchClicker_DEV_v1";
const MATCH_DURATION = 5 * 60 * 60 * 1000;

const $ = id => document.getElementById(id);

function newMatch() {
    return {
        startTime: null,
        endTime: null,
        duration: MATCH_DURATION,

        carpAverage: 2,
        silverAverage: 0.1,

        carpNextWeight: null,
        silverNextWeight: null,

        carp: [],
        silver: []
    };
}
let state = newMatch();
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
    if (!matches.some(match => match.matchId === snapshot.matchId)) await saveMatchToDB(snapshot);
    archivePending = false;
    await updateDatabaseStatus();
}

function loadState() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);

        if (saved) {
            state = JSON.parse(saved);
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
            JSON.stringify(state)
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
function updateDisplay() {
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

    $("carp-count").textContent = carpCount;
    $("silver-count").textContent = silverCount;

    $("carp-weight").textContent =
        formatWeight(carpWeight);

    $("silver-weight").textContent =
        formatWeight(silverWeight);

    $("combined-weight").textContent =
        formatWeight(carpWeight + silverWeight);

    $("total-fish").textContent =
        `${carpCount + silverCount} Fish`;

    $("carp-last").textContent =
        sinceLast(state.carp);

    $("silver-last").textContent =
        sinceLast(state.silver);

    $("carp-interval").textContent =
        averageInterval(state.carp);

    $("silver-interval").textContent =
        averageInterval(state.silver);

    let remaining = state.duration;

    if (state.startTime !== null) {
        remaining =
            state.duration -
            (referenceTime() - state.startTime);
    }

    $("timer").textContent = formatTime(remaining);

    $("start-match").textContent =
        matchActive() ? "Match Running" : "Start Match";

    $("start-match").disabled = matchActive() || storageBusy || loadFailed || startupRecoveryPending;

    $("add-carp").disabled = !matchActive() || storageBusy || loadFailed || startupRecoveryPending;
    $("add-silver").disabled = !matchActive() || storageBusy || loadFailed || startupRecoveryPending;

    $("undo-carp").disabled =
        !matchActive() || storageBusy || loadFailed || startupRecoveryPending || carpCount === 0;

    $("undo-silver").disabled =
        !matchActive() || storageBusy || loadFailed || startupRecoveryPending || silverCount === 0;

    $("end-match").disabled = !matchActive() || storageBusy || loadFailed || startupRecoveryPending;
$("export-match").disabled =
    state.endTime === null || storageBusy;

$("export-all-matches").disabled =
    matchActive() || storageBusy;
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
    } else if (state.endTime !== null) {
        $("app-status").textContent =
            "Match completed — export your results";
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
    if (matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;
    setStorageBusy(true);
    try {
        if (state.endTime !== null) {
            await ensureArchived();
            if (!confirm("Previous match saved to history. Start a new match?")) return;
        }
        const previous = state;
        state = newMatch();
        state.carpAverage = previous.carpAverage;
        state.silverAverage = previous.silverAverage;
        state.startTime = Date.now();
        if (!saveState()) {
            state = previous;
            return;
        }
        requestWakeLock();
    } catch (error) {
        archivePending = state.endTime !== null;
        console.error("Match protection error:", error);
        alert("Unable to archive previous match. Existing data retained; export the current match and retry.");
    } finally {
        setStorageBusy(false);
    }
}

function addCatch(category) {
    if (!matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;

    const averageKey = category + "Average";
    const nextWeightKey = category + "NextWeight";

    const weightOz = Math.round(
        (state[nextWeightKey] ?? state[averageKey]) * 16
    );

    state[category].push({
        time: Date.now(),
        weightOz: weightOz
    });

    // Reset next fish weight to the default average
    state[nextWeightKey] = null;

    saveState();
    updateDisplay();
}

function undoCatch(category) {
    if (!matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;

    state[category].pop();

    saveState();
    updateDisplay();
}

async function endMatch() {
    if (!matchActive() || storageBusy || loadFailed || startupRecoveryPending) return;
    if (!confirm("Are you sure you want to end the match?")) return;
    setStorageBusy(true);
    state.endTime = Date.now();
    archivePending = true;
    saveState();
    releaseWakeLock();
    try {
        await ensureArchived();
    } catch (error) {
        console.error("Match archive failed:", error);
        alert("History backup failed. Keep the app open if local saving also failed. Export the current match or retry Export All.");
    } finally {
        setStorageBusy(false);
    }
}

function exportCSV(emergency = false) {
    emergency = emergency === true;
    if (storageBusy || (matchActive() && !(emergency && localSaveFailed))) return;
    if (state.startTime === null) {
        alert("No match data to export.");
        return;
    }

    const catches = [
    ...state.carp.map(fish => ({
        time: fish.time,
        category: "Carp/F1",
        weight: fish.weightOz / 16
    })),
    ...state.silver.map(fish => ({
        time: fish.time,
        category: "Silver",
        weight: fish.weightOz / 16
    }))
].sort((a, b) => a.time - b.time);

    const rows = [
        [
            "Match_Start",
            "Match_End",
            "Catch_Number",
            "Catch_Timestamp",
            "Category",
            "Estimated_Weight_lb",
            "Elapsed_Seconds"
        ].join(",")
    ];

    catches.forEach((fish, index) => {
        rows.push([
            new Date(state.startTime).toISOString(),
            state.endTime
                ? new Date(state.endTime).toISOString()
                : "",
            index + 1,
            new Date(fish.time).toISOString(),
            fish.category,
            fish.weight,
            Math.floor(
                (fish.time - state.startTime) / 1000
            )
        ].join(","));
    });

    const blob = new Blob(
        [rows.join("\r\n")],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        (emergency ? "ProMatchClicker_DEV_Emergency_" : "ProMatchClicker_DEV_") +
        new Date(state.startTime)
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

    if (matchActive()) {
        alert("Please finish your current match before exporting.");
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
            "Record_Type"
        ].join(",")];

        matches.forEach(match => {

            const catches = [
                ...match.carp.map(fish => ({
                    ...fish,
                    category: "Carp/F1"
                })),
                ...match.silver.map(fish => ({
                    ...fish,
                    category: "Silver"
                }))
            ].sort((a, b) => a.time - b.time);

            const totalOz = catches.reduce(
                (total, fish) => total + fish.weightOz,
                0
            );

            const common = [
                match.matchId,
                new Date(match.startTime).toISOString(),
                new Date(match.endTime).toISOString(),
                Math.floor(
                    (match.endTime - match.startTime) / 1000
                )
            ];

            rows.push([
                ...common,
                "", "", "", "", "", "",
                catches.length,
                totalOz / 16,
                "Match_Summary"
            ].join(","));

            catches.forEach((fish, index) => {

                rows.push([
                    ...common,
                    index + 1,
                    new Date(fish.time).toISOString(),
                    fish.category,
                    fish.weightOz / 16,
                    fish.weightOz,
                    Math.floor(
                        (fish.time - match.startTime) / 1000
                    ),
                    catches.length,
                    totalOz / 16,
                    "Catch"
                ].join(","));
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
    if (storageBusy || loadFailed || startupRecoveryPending) return;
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

    state[nextWeightKey] =
        newOz === averageOz ? null : newOz / 16;

    saveState();
    updateDisplay();
}
function lockAverageWeight(category) {
    if (storageBusy || loadFailed || startupRecoveryPending) return;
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
            requestWakeLock();
            clearInterval(resumeTimer);
            overlay.remove();
            updateDisplay();
        });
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
        if (matchActive() && !startupRecoveryPending && !loadFailed) showResumeMatch();
        else requestWakeLock();
    });
$("start-match").addEventListener("click", startMatch);

$("add-carp").addEventListener("click", () => {
    addCatch("carp");
});

$("add-silver").addEventListener("click", () => {
    addCatch("silver");
});

$("undo-carp").addEventListener("click", () => {
    undoCatch("carp");
});

$("undo-silver").addEventListener("click", () => {
    undoCatch("silver");
});

$("carp-weight-minus").addEventListener("click", () => {
    adjustWeight("carp", -1);
});

$("carp-weight-plus").addEventListener("click", () => {
    adjustWeight("carp", 1);
});

$("silver-weight-minus").addEventListener("click", () => {
    adjustWeight("silver", -1);
});

$("silver-weight-plus").addEventListener("click", () => {
    adjustWeight("silver", 1);
});
// Activate long-press average weight locking
setupWeightLongPress("carp");
setupWeightLongPress("silver");
$("end-match").addEventListener("click", endMatch);
$("export-match").addEventListener("click", exportCSV);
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
    navigator.serviceWorker.register("./sw.js")
        .catch(error => {
            console.log("Offline setup pending.", error);
        });
}
