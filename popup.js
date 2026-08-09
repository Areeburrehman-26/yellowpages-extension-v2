const cities = [
  "New York City, NY",
  "Los Angeles, CA",
  "Chicago, IL",
  "Houston, TX",
  "Phoenix, AZ",
  "Philadelphia, PA",
  "San Antonio, TX",
  "San Diego, CA",
  "Dallas, TX",
  "San Jose, CA",
  "Austin, TX",
  "Jacksonville, FL",
  "Fort Worth, TX",
  "Columbus, OH",
  "Charlotte, NC",
  "Indianapolis, IN",
  "San Francisco, CA",
  "Seattle, WA",
  "Denver, CO",
  "Nashville, TN",
  "Oklahoma City, OK",
  "El Paso, TX",
  "Washington, DC",
  "Las Vegas, NV",
  "Louisville, KY",
  "Memphis, TN",
  "Portland, OR",
  "Baltimore, MD",
  "Milwaukee, WI",
  "Albuquerque, NM",
  "Tucson, AZ",
  "Fresno, CA",
  "Sacramento, CA",
  "Mesa, AZ",
  "Kansas City, MO",
  "Atlanta, GA",
  "Omaha, NE",
  "Colorado Springs, CO",
  "Raleigh, NC",
  "Long Beach, CA",
  "Virginia Beach, VA",
  "Minneapolis, MN",
  "Tampa, FL",
  "New Orleans, LA",
  "Arlington, TX",
  "Bakersfield, CA",
  "Honolulu, HI",
  "Anaheim, CA",
  "Aurora, CO",
  "Santa Ana, CA",
  "Corpus Christi, TX",
  "Riverside, CA",
  "Lexington, KY",
  "St. Louis, MO",
  "Pittsburgh, PA",
  "Stockton, CA",
  "Anchorage, AK",
  "Cincinnati, OH",
  "St. Paul, MN",
  "Greensboro, NC",
  "Toledo, OH",
  "Newark, NJ",
  "Plano, TX",
  "Henderson, NV",
  "Orlando, FL",
  "Lincoln, NE",
  "Jersey City, NJ",
  "Chandler, AZ",
  "Fort Wayne, IN",
  "St. Petersburg, FL",
  "Laredo, TX",
  "Madison, WI",
  "Durham, NC",
  "Lubbock, TX",
  "Winston-Salem, NC",
  "Garland, TX",
  "Glendale, AZ",
  "Hialeah, FL",
  "Reno, NV",
  "Baton Rouge, LA",
  "Irvine, CA",
  "Chesapeake, VA",
  "Irving, TX",
  "Scottsdale, AZ",
  "North Las Vegas, NV",
  "Fremont, CA",
  "Gilbert, AZ",
  "San Bernardino, CA",
  "Birmingham, AL",
  "Rochester, NY",
  "Richmond, VA",
  "Spokane, WA",
  "Des Moines, IA",
  "Montgomery, AL",
  "Modesto, CA",
  "Fayetteville, NC",
  "Tacoma, WA",
  "Shreveport, LA",
  "Akron, OH",
  "Buffalo, NY",
];

const logs = [];

// ─── Toast helper ─────────────────────────────────────────────────────────────

let toastTimer = null;
function showToast(msg, durationMs = 3000) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), durationMs);
}

// ─── HTML escape ──────────────────────────────────────────────────────────────

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ─── UI update ────────────────────────────────────────────────────────────────

function updateUI(data) {
  if (!data) return;

  const isRunning = !!data.running;
  const status = data.status || (isRunning ? "running" : "idle");

  const badge = document.getElementById("state-badge");
  badge.textContent = status;
  badge.className =
    "badge-" +
    (isRunning ? "running" : status === "finished" ? "finished" : "idle");

  if (data.records !== undefined)
    document.getElementById("records").textContent = data.records;
  if (data.skipped !== undefined)
    document.getElementById("skipped").textContent = data.skipped;

  // Accept both flat fields (live push) and nested checkpoint (poll response)
  if (data.city !== undefined)
    document.getElementById("city").textContent = data.city;
  if (data.category !== undefined)
    document.getElementById("category").textContent = data.category;
  if (data.page !== undefined)
    document.getElementById("page").textContent = data.page;

  const cp = data.checkpoint || {};
  if (cp.cityIndex !== undefined)
    document.getElementById("city").textContent = cp.cityIndex;
  if (cp.currentCategory)
    document.getElementById("category").textContent = cp.currentCategory;
  if (cp.pageNum !== undefined)
    document.getElementById("page").textContent = cp.pageNum;
  if (cp.skipped !== undefined)
    document.getElementById("skipped").textContent = cp.skipped;

  if (data.log) {
    logs.push(data.log);
    if (logs.length > 50) logs.shift();
    const logBox = document.getElementById("log-box");
    logBox.innerHTML = logs
      .map((l) => `<div class="log-line">${escapeHtml(l)}</div>`)
      .join("");
    logBox.scrollTop = logBox.scrollHeight;
  }

  document.getElementById("startBtn").disabled = isRunning;
  document.getElementById("stopBtn").disabled = !isRunning;
}

// ─── Polling ──────────────────────────────────────────────────────────────────

function pollStatus() {
  chrome.runtime.sendMessage({ type: "GET_STATUS" }, (data) => {
    if (chrome.runtime.lastError) return;
    updateUI(data);
  });
}

const pollInterval = setInterval(pollStatus, 2000);
window.addEventListener("unload", () => clearInterval(pollInterval));

// ─── Start / Stop ─────────────────────────────────────────────────────────────

document.getElementById("startBtn").addEventListener("click", () => {
  document.getElementById("startBtn").disabled = true;
  document.getElementById("stopBtn").disabled = false;
  document.getElementById("state-badge").textContent = "running";
  document.getElementById("state-badge").className = "badge-running";

  chrome.runtime.sendMessage({ type: "START", cities }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) pollStatus();
  });
});

document.getElementById("stopBtn").addEventListener("click", () => {
  document.getElementById("startBtn").disabled = false;
  document.getElementById("stopBtn").disabled = true;
  document.getElementById("state-badge").textContent = "idle";
  document.getElementById("state-badge").className = "badge-idle";

  chrome.runtime.sendMessage({ type: "STOP" }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) pollStatus();
  });
});

// ─── Export ───────────────────────────────────────────────────────────────────

document.getElementById("exportBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "EXPORT" }, (data) => {
    if (!data?.results?.length) {
      showToast("⚠️ No results to export yet.");
      return;
    }
    const blob = new Blob([JSON.stringify(data.results, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "yellowpages_results.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`✅ Exported ${data.results.length} records`);
  });
});

// ─── Import ───────────────────────────────────────────────────────────────────
//
// How it works:
//   1. User picks a previously exported yellowpages_results.json
//   2. We read every record and rebuild the seenHashes set from name|address
//   3. We also merge the records themselves into storage so the count is correct
//   4. Background will load seenHashes on next START and skip anything already seen
//
document.getElementById("importBtn").addEventListener("click", () => {
  document.getElementById("importFile").click();
});

document.getElementById("importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  // Reset so the same file can be re-imported if needed
  e.target.value = "";

  let parsed;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch {
    showToast("❌ Invalid JSON file", 4000);
    return;
  }

  if (!Array.isArray(parsed)) {
    showToast("❌ JSON must be an array of records", 4000);
    return;
  }

  // Send to background to merge into storage
  chrome.runtime.sendMessage({ type: "IMPORT", records: parsed }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) {
      showToast("❌ Import failed — try again", 4000);
      return;
    }
    showToast(
      `✅ Imported ${resp.loaded} records — ${resp.newHashes} new hashes added`,
    );
    pollStatus();
  });
});

// ─── Export Skipped ──────────────────────────────────────────────────────────

document.getElementById("exportSkippedBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "EXPORT_SKIPPED" }, (data) => {
    if (!data?.results?.length) {
      showToast("⚠️ No skipped records yet.");
      return;
    }
    const blob = new Blob([JSON.stringify(data.results, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "yellowpages_skipped.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`✅ Exported ${data.results.length} skipped records`);
  });
});

// ─── Live push from background ────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "STATUS_UPDATE") updateUI(msg);
});

// ─── Initial sync ─────────────────────────────────────────────────────────────

pollStatus();
