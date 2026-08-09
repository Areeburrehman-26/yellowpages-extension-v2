const CATEGORIES = [
  // "Breakfast Restaurants",
  // "Chinese Restaurants",
  // "Cuban Restaurants",
  // "Italian Restaurants",
  // "Korean Restaurants",
  // "Mexican Restaurants",
  // "Seafood Restaurants",
  // "Sushi Bars",
  // "Thai Restaurants",
  // "Vegetarian Restaurants",
  // "Pizza Parlors",
  // "Fast Food Restaurants",
  // "Steak Houses",
  // "Family Style Restaurants",
  // "Barbecue Restaurants",
  // "Take Out Restaurants",
  // "Animal Shelters",
  // "Dog Training",
  // "Doggy Daycares",
  // "Emergency Vets",
  // "Kennels",
  // "Mobile Pet Grooming",
  // "Pet Boarding",
  // "Pet Cemeteries",
  // "Pet Grooming",
  // "Veterinary Clinics",
  // "Auto Body Shops",
  // "Auto Glass Repair",
  // "Auto Parts",
  // "Auto Repair",
  // "Car Detailing",
  // "Oil Change",
  // "Roadside Assistance",
  // "Tire Shops",
  // "Towing",
  // "Window Tinting",
  // "Barber Shops",
  // "Beauty Salons",
  // "Beauty Supplies",
  // "Days Spas",
  // "Facial Salons",
  // "Hair Removal",
  "Hair Supplies",
  "Hair Stylists",
  "Massage",
  "Nail Salons",
  "Ac Repair",
  "Appliance Repair",
  "Carpet Cleaning",
  "Electricians",
  "Garage Door Repair",
  "Moving Companies",
  "Pest Control Services",
  "Plumbers",
  "Self Storage",
  "Boat Insurance",
  "Business Insurance",
  "Car Insurance",
  "Dental Insurance",
  "Disability Insurance",
  "Flood Insurance",
  "Home Insurance",
  "Insurance",
  "Liability Insurance",
  "Life Insurance",
  "Attorneys",
  "Bail Bonds",
  "Bankruptcy Attorneys",
  "Car Accident Lawyer",
  "Divorce Attorneys",
  "Family Law Attorneys",
  "Lie Detector Tests",
  "Private Investigators",
  "Process Servers",
  "Stenographers",
  "Tax Attorneys",
  "Dentists",
  "Dermatologists",
  "Doctors",
  "Endocrinologists",
  "Gynecologists",
  "Hospitals",
  "Neurologists",
  "Ophthalmologists",
  "Optometrists",
  "Physical Therapy",
  "Podiatrists",
];

// No MAX_PAGES cap — run until blank page or no next button
const MAX_RETRIES = 3; // Retries per page on blank/CAPTCHA result
const CAPTCHA_WAIT_MS = 15000; // How long to wait when a CAPTCHA is detected

let running = false;
let tabId = null;

// ─── Storage helpers ─────────────────────────────────────────────────────────

async function loadCheckpoint() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      ["checkpoint", "results", "seenHashes", "skippedResults"],
      (data) => {
        resolve({
          checkpoint: data.checkpoint || {
            cityIndex: 0,
            categoryIndex: 0,
            pageNum: 1,
          },
          results: data.results || [],
          seenHashes: data.seenHashes || [],
          skippedResults: data.skippedResults || [],
        });
      },
    );
  });
}

async function saveCheckpoint(checkpoint, results, seenHashes, skippedResults) {
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { checkpoint, results, seenHashes, skippedResults },
      resolve,
    );
  });
}

// ─── Utilities ────────────────────────────────────────────────────────────────

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function randDelay(min, max) {
  return Math.floor(Math.random() * (max - min + 1) + min) * 1000;
}

// ─── Page helpers ─────────────────────────────────────────────────────────────

/**
 * Returns true when the current tab looks like a CAPTCHA / bot-check page.
 * Checks both the <title> and body text so silent CAPTCHAs are caught too.
 */
async function isCaptchaPage(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({
      title: document.title,
      bodyText: document.body?.innerText?.slice(0, 500) || "",
    }),
  });
  const haystack = `${result.title} ${result.bodyText}`.toLowerCase();
  return (
    haystack.includes("just a moment") ||
    haystack.includes("attention required") ||
    haystack.includes("enable javascript") ||
    haystack.includes("ddos protection") ||
    haystack.includes("verify you are human") ||
    haystack.includes("captcha")
  );
}

/**
 * Scrapes listings from the current tab.
 * Returns { data, hasNext, totalVisible }
 */
/**
 * Waits until the tab reaches 'complete' status or times out.
 * If the page doesn't finish loading within timeoutMs, it reloads once and waits again.
 * This fixes the silent failure where chrome.tabs.update resolves but the page never loads.
 */
async function waitForTabLoad(tabId, timeoutMs = 12000) {
  const loaded = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(false); // timed out
    }, timeoutMs);

    function listener(updatedTabId, changeInfo) {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve(true);
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });

  if (!loaded) {
    // Page didn't load — press Enter (reload) and wait once more
    await chrome.tabs.reload(tabId);
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }, timeoutMs);
      function listener(updatedTabId, changeInfo) {
        if (updatedTabId === tabId && changeInfo.status === "complete") {
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      }
      chrome.tabs.onUpdated.addListener(listener);
    });
  }
}

async function scrapePage(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      // Normalize a string: lowercase, collapse whitespace, strip punctuation
      // so minor formatting differences between page loads don't create new hashes
      function norm(s) {
        return (s || "")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      }

      const listings = document.querySelectorAll(".result");
      const data = [];
      listings.forEach((el) => {
        const name =
          el.querySelector("a.business-name")?.innerText?.trim() || null;
        if (!name) return;
        const phone = el.querySelector(".phone")?.innerText?.trim() || "N/A";
        const address =
          el.querySelector(".adr")?.innerText?.trim().replace(/\n/g, ", ") ||
          "N/A";
        // Stable dedupe key: prefer phone (most unique) else fall back to address.
        // Always normalize so whitespace/punctuation differences don't matter.
        const dedupeKey =
          phone !== "N/A"
            ? norm(name) + "|" + norm(phone)
            : norm(name) + "|" + norm(address);
        data.push({
          name,
          category: el.querySelector(".categories")?.innerText?.trim() || "N/A",
          phone,
          address,
          website:
            el.querySelector("a.track-visit-website")?.getAttribute("href") ||
            "N/A",
          _hash: dedupeKey,
        });
      });

      // YellowPages uses either of these selectors for the "Next" button
      const hasNext = !!(
        document.querySelector("a.next.ajax-page") ||
        document.querySelector('a[rel="next"]') ||
        document.querySelector(".pagination .next:not(.disabled)")
      );

      return { data, hasNext, totalVisible: listings.length };
    },
  });
  return result || { data: [], hasNext: false, totalVisible: 0 };
}

// ─── Core scrape loop ─────────────────────────────────────────────────────────

async function run(cities) {
  running = true;
  let { checkpoint, results, seenHashes, skippedResults } =
    await loadCheckpoint();
  const seenSet = new Set(seenHashes);

  // Capture resume position BEFORE the loop mutates checkpoint
  const initialCityIndex = checkpoint.cityIndex;
  const initialCategoryIndex = checkpoint.categoryIndex;
  const initialPageNum = checkpoint.pageNum;

  // Open (or reuse) a tab
  const tab = await chrome.tabs.create({
    url: "https://www.yellowpages.com",
    active: true,
  });
  tabId = tab.id;
  await sleep(2000);

  outer: for (let ci = checkpoint.cityIndex; ci < cities.length; ci++) {
    const city = cities[ci];
    checkpoint.cityIndex = ci;

    const startCati = ci === initialCityIndex ? initialCategoryIndex : 0;

    for (let cati = startCati; cati < CATEGORIES.length; cati++) {
      const category = CATEGORIES[cati];
      checkpoint.categoryIndex = cati;
      checkpoint.currentCategory = category;

      const startPage =
        ci === initialCityIndex && cati === initialCategoryIndex
          ? initialPageNum
          : 1;
      let pageNum = startPage;

      // baseUrl is captured after the form submit on page 1.
      // All subsequent pages just swap the &page= param on that real URL.
      // Restore from checkpoint when resuming mid-pagination.
      let baseUrl =
        ci === initialCityIndex && cati === initialCategoryIndex
          ? checkpoint.baseUrl || null
          : null;

      while (true) {
        if (!running) break outer;

        checkpoint.pageNum = pageNum;

        // ── Navigate ─────────────────────────────────────────────────────────
        if (pageNum === 1 || !baseUrl) {
          // Use the actual search form so YellowPages generates the canonical URL
          // (avoids all encoding issues — the browser handles it natively)
          await chrome.tabs.update(tabId, {
            url: "https://www.yellowpages.com",
          });
          await waitForTabLoad(tabId);
          await sleep(500);

          await chrome.scripting.executeScript({
            target: { tabId },
            func: (cat, loc) => {
              document.querySelector("#query").value = cat;
              document.querySelector("#location").value = loc;
              document.querySelector("#search-form").submit();
            },
            args: [category, city],
          });
          await waitForTabLoad(tabId);
          await sleep(randDelay(1, 2));

          // Capture the real URL that YellowPages redirected to after form submit
          const tabInfo = await chrome.tabs.get(tabId);
          baseUrl = tabInfo.url.replace(/[?&]page=\d+/, ""); // strip any existing page param
          checkpoint.baseUrl = baseUrl; // persist so we can resume mid-pagination
        } else {
          // Paginate using the real base URL captured from the form submit
          const url =
            baseUrl + (baseUrl.includes("?") ? "&" : "?") + `page=${pageNum}`;
          await chrome.tabs.update(tabId, { url });
          await waitForTabLoad(tabId);
          await sleep(randDelay(1, 2));
        }

        // ── CAPTCHA loop — keep retrying until page is clean ────────────────
        // No attempt limit for CAPTCHA: wait and resubmit until it clears.
        // CAPTCHA should never cause us to skip or move on.
        while (true) {
          if (!running) break outer;
          if (!(await isCaptchaPage(tabId))) break; // page is clean, proceed

          chrome.runtime
            .sendMessage({
              type: "STATUS_UPDATE",
              status: "running",
              log: `⚠️ CAPTCHA detected — waiting ${CAPTCHA_WAIT_MS / 1000}s then resubmitting Page ${pageNum}…`,
            })
            .catch(() => {});
          await sleep(CAPTCHA_WAIT_MS);

          // Resubmit search using the always-present search bar.
          // Set the page param on the form action so we resume on the correct page.
          await chrome.scripting.executeScript({
            target: { tabId },
            func: (cat, loc, pg) => {
              const q = document.querySelector(
                '#query, input[name="search_terms"]',
              );
              const l = document.querySelector(
                '#location, input[name="search_location"]',
              );
              const f = document.querySelector(
                '#search-form, form[action*="search"]',
              );
              if (q) q.value = cat;
              if (l) l.value = loc;
              if (f) {
                const base = (f.getAttribute("action") || "/search").split(
                  "?",
                )[0];
                f.setAttribute("action", pg > 1 ? `${base}?page=${pg}` : base);
                f.submit();
              }
            },
            args: [category, city, pageNum],
          });
          await waitForTabLoad(tabId);
          await sleep(randDelay(1, 2));
          // loop again to re-check if CAPTCHA is gone
        }

        // ── Blank-page retry — reload up to 3 times with delay ───────────────
        // Only move to next category after 3 consecutive blank reloads.
        // A single blank result could just be a render glitch.
        let pageData = await scrapePage(tabId);
        if (pageData.totalVisible === 0) {
          let confirmed = false;
          for (let blankAttempt = 1; blankAttempt <= 3; blankAttempt++) {
            chrome.runtime
              .sendMessage({
                type: "STATUS_UPDATE",
                status: "running",
                log: `⚠️ Blank page — reload ${blankAttempt}/3 (waiting 5s)…`,
              })
              .catch(() => {});
            await sleep(5000);
            await chrome.tabs.reload(tabId);
            await waitForTabLoad(tabId);
            await sleep(randDelay(1, 2));
            // Re-check CAPTCHA after each reload too
            while (await isCaptchaPage(tabId)) {
              chrome.runtime
                .sendMessage({
                  type: "STATUS_UPDATE",
                  status: "running",
                  log: `⚠️ CAPTCHA on reload — waiting ${CAPTCHA_WAIT_MS / 1000}s…`,
                })
                .catch(() => {});
              await sleep(CAPTCHA_WAIT_MS);
              await chrome.scripting.executeScript({
                target: { tabId },
                func: (cat, loc, pg) => {
                  const q = document.querySelector(
                    '#query, input[name="search_terms"]',
                  );
                  const l = document.querySelector(
                    '#location, input[name="search_location"]',
                  );
                  const f = document.querySelector(
                    '#search-form, form[action*="search"]',
                  );
                  if (q) q.value = cat;
                  if (l) l.value = loc;
                  if (f) {
                    const base = (f.getAttribute("action") || "/search").split(
                      "?",
                    )[0];
                    f.setAttribute(
                      "action",
                      pg > 1 ? `${base}?page=${pg}` : base,
                    );
                    f.submit();
                  }
                },
                args: [category, city, pageNum],
              });
              await waitForTabLoad(tabId);
              await sleep(randDelay(1, 2));
            }
            pageData = await scrapePage(tabId);
            if (pageData.totalVisible > 0) break; // not blank anymore, carry on
            if (blankAttempt === 3) confirmed = true; // truly blank after 3 reloads
          }
          if (confirmed) {
            chrome.runtime
              .sendMessage({
                type: "STATUS_UPDATE",
                status: "running",
                log: `⏭ Page ${pageNum} confirmed blank after 3 reloads — moving to next category`,
              })
              .catch(() => {});
            checkpoint.pageNum = 1;
            checkpoint.baseUrl = null;
            break; // exit the while(pageNum) loop → next category
          }
        }

        const { data, hasNext } = pageData;

        // ── Deduplicate & store ───────────────────────────────────────────────
        let newCount = 0;
        let skippedCount = 0;
        for (const biz of data) {
          // Use pre-computed normalized hash from scraper (name+phone or name+address)
          const hash = biz._hash;
          if (!seenSet.has(hash)) {
            seenSet.add(hash);
            const { _hash, ...bizClean } = biz;
            results.push({
              ...bizClean,
              sourceCity: city,
              sourceCategory: category,
            });
            newCount++;
          } else {
            skippedCount++;
            // Store the full record so it can be exported later
            const { _hash, ...bizClean } = biz;
            skippedResults.push({
              ...bizClean,
              sourceCity: city,
              sourceCategory: category,
            });
          }
        }

        // Accumulate skipped total so GET_STATUS can surface it
        checkpoint.skipped = (checkpoint.skipped || 0) + skippedCount;

        await saveCheckpoint(checkpoint, results, [...seenSet], skippedResults);

        chrome.runtime
          .sendMessage({
            type: "STATUS_UPDATE",
            status: "running",
            records: results.length,
            skipped: checkpoint.skipped,
            city: ci,
            category,
            page: pageNum,
            log: `${category} | ${city} | Page ${pageNum} → ${newCount} new, ${skippedCount} skipped`,
          })
          .catch(() => {});

        if (!hasNext) {
          checkpoint.pageNum = 1;
          break;
        }

        pageNum++;
        await sleep(randDelay(3, 7));
      }

      checkpoint.baseUrl = null; // clear for next category
      await sleep(randDelay(2, 5));
    }

    checkpoint.categoryIndex = 0;

    // Close the tab and open a fresh one for the next city.
    // This clears cookies/session state that can cause YellowPages to serve
    // cached or wrong-location results when the search location changes.
    if (ci + 1 < cities.length && running) {
      try {
        await chrome.tabs.remove(tabId);
      } catch (_) {}
      await sleep(1000);
      const newTab = await chrome.tabs.create({
        url: "https://www.yellowpages.com",
        active: true,
      });
      tabId = newTab.id;
      await waitForTabLoad(tabId);
      await sleep(randDelay(1, 2));
    }
  }

  running = false;
  chrome.runtime
    .sendMessage({ type: "STATUS_UPDATE", status: "finished" })
    .catch(() => {});
}

// ─── Message listener ─────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "START") {
    if (!running) run(msg.cities);
    sendResponse({ ok: true });
  }
  if (msg.type === "STOP") {
    running = false;
    sendResponse({ ok: true });
  }
  if (msg.type === "GET_STATUS") {
    chrome.storage.local.get(["checkpoint", "results"], (data) => {
      sendResponse({
        running,
        records: (data.results || []).length,
        checkpoint: data.checkpoint || {},
      });
    });
    return true;
  }
  if (msg.type === "EXPORT") {
    chrome.storage.local.get(["results"], (data) => {
      sendResponse({ results: data.results || [] });
    });
    return true;
  }
  if (msg.type === "EXPORT_SKIPPED") {
    chrome.storage.local.get(["skippedResults"], (data) => {
      sendResponse({ results: data.skippedResults || [] });
    });
    return true;
  }
  if (msg.type === "IMPORT") {
    // Merge imported records into storage so future runs skip already-seen entries.
    chrome.storage.local.get(["results", "seenHashes"], (data) => {
      const existing = data.results || [];
      const existingSet = new Set(data.seenHashes || []);
      const imported = Array.isArray(msg.records) ? msg.records : [];
      let newHashes = 0;

      const merged = [...existing];
      function normImport(s) {
        return (s || "")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      }
      for (const rec of imported) {
        if (!rec.name) continue;
        // Match the same hash logic used during scraping
        const phone = rec.phone && rec.phone !== "N/A" ? rec.phone : null;
        const hash = phone
          ? normImport(rec.name) + "|" + normImport(phone)
          : normImport(rec.name) + "|" + normImport(rec.address || "N/A");
        if (!existingSet.has(hash)) {
          existingSet.add(hash);
          merged.push(rec);
          newHashes++;
        }
      }

      chrome.storage.local.set(
        { results: merged, seenHashes: [...existingSet] },
        () => sendResponse({ ok: true, loaded: imported.length, newHashes }),
      );
    });
    return true;
  }
});
