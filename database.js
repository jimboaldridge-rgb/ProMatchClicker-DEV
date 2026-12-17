const DB_NAME = "ProMatchClickerDevDB";
const DB_VERSION = 1;

let fishingDB = null;

function openFishingDB() {
    return new Promise((resolve, reject) => {

        const request = indexedDB.open(
            DB_NAME,
            DB_VERSION
        );

        request.onupgradeneeded = event => {

            const db = event.target.result;

            if (!db.objectStoreNames.contains("matches")) {
                db.createObjectStore("matches", {
                    keyPath: "matchId"
                });
            }

            if (!db.objectStoreNames.contains("settings")) {
                db.createObjectStore("settings", {
                    keyPath: "key"
                });
            }

            if (!db.objectStoreNames.contains("exportQueue")) {
                db.createObjectStore("exportQueue", {
                    keyPath: "matchId"
                });
            }
        };

        request.onsuccess = event => {
            fishingDB = event.target.result;
            console.log("Fishing database ready");
            resolve(fishingDB);
        };

        request.onerror = () => {
            console.error(
                "Database error:",
                request.error
            );

            reject(request.error);
        };
    });
}
async function updateDatabaseStatus() {

    const indicator =
        document.getElementById("database-status");

    if (!indicator) return;

    try {

        const matches = await getAllMatchesFromDB();

        const count = matches.length;

        indicator.textContent =
            "🟢 Database ready — " +
            count +
            (count === 1
                ? " match stored"
                : " matches stored");

        indicator.style.color = "#4ade80";

    } catch (error) {

        indicator.textContent =
            "🔴 Database unavailable";

        indicator.style.color = "#ef4444";

        console.error("Database status error:", error);
    }
}
function saveMatchToDB(match) {
    return new Promise((resolve, reject) => {

        if (!fishingDB) {
            reject(new Error("Database not ready"));
            return;
        }

        const transaction = fishingDB.transaction(
            "matches",
            "readwrite"
        );

        const store = transaction.objectStore("matches");

        transaction.oncomplete = () => {
            console.log("Match saved:", match.matchId);
            resolve(match.matchId);
        };

        transaction.onerror = () => {
            reject(transaction.error);
        };

        transaction.onabort = () => {
            reject(transaction.error);
        };

        store.put(match);
    });
}

function getAllMatchesFromDB() {
    return new Promise((resolve, reject) => {

        if (!fishingDB) {
            reject(new Error("Database not ready"));
            return;
        }

        const transaction = fishingDB.transaction(
            "matches",
            "readonly"
        );

        const store = transaction.objectStore("matches");

        const request = store.getAll();

        request.onsuccess = () => {
            resolve(request.result);
        };

        request.onerror = () => {
            reject(request.error);
        };
    });
}
