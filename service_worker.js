// service_worker.js (MV3)

console.log("SW loaded", new Date().toISOString());

// ---- Config ----
const TICK_MS = 1000; // 1s
const FOOD_PER_SECONDS = 600; // 10 minutes -> +1 food
const HUNGER_DECAY_PER_MIN = 1; // hunger -1 per minute (when visible & active)

// ---- Helpers ----
function todayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

async function getState() {
  const key = todayKey();
  const data = await chrome.storage.local.get(["state"]);
  const state = data.state || {};

  // Initialize per-day bucket
  if (!state.day || state.day !== key) {
    state.day = key;
    state.todaySeconds = 0;
    state.food = state.food ?? 0;
    state.pet = state.pet ?? { hunger: 80, level: 1, xp: 0, visible: true };
    // optional: reset daily counters
    state._foodAccSeconds = 0;
  }

  // Initialize missing fields
  state._foodAccSeconds = state._foodAccSeconds ?? 0;
  state.totalSeconds = state.totalSeconds ?? 0;
  state.food = state.food ?? 0;
  state.pet = state.pet ?? { hunger: 80, level: 1, xp: 0, visible: true };
  state.pet.hunger = clamp(state.pet.hunger ?? 80, 0, 100);
  state.pet.level = state.pet.level ?? 1;
  state.pet.xp = state.pet.xp ?? 0;
  state.pet.visible = state.pet.visible ?? true;

  return state;
}

function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x));
}

async function setState(state) {
  await chrome.storage.local.set({ state });
}

async function getActiveTabId() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs?.[0]?.id ?? null;
}

async function broadcastToActiveTab(payload) {
  const tabId = await getActiveTabId();
  if (!tabId) return;
  try {
    await chrome.tabs.sendMessage(tabId, payload);
  } catch (_) {
    // Content script might not be ready on some pages (Chrome Web Store, extensions page, etc.)
  }
}

function getIdleStateSafe(detectionSeconds = 60) {
  return new Promise((resolve) => {
    try {
      if (!chrome.idle || !chrome.idle.queryState) return resolve("active");
      chrome.idle.queryState(detectionSeconds, (state) => resolve(state || "active"));
    } catch {
      resolve("active");
    }
  });
}

let lastTick = Date.now();

async function tick() {
  //console.log("tick v2", Date.now());
  //console.log("tick", Date.now()); //
  const now = Date.now();
  const dtMs = now - lastTick;
  lastTick = now;

  // Only count when user is active (not idle/locked)
  let idleState = "active";
    if (chrome.idle?.queryState) {
    idleState = await chrome.idle.queryState(60);
    }
    if (idleState !== "active") return;

  const tabId = await getActiveTabId();
  if (!tabId) return;

  // Avoid counting internal pages like chrome://
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const url = tab?.url || "";
  if (url.startsWith("chrome://") || url.startsWith("chrome-extension://")) return;

  const state = await getState();
  const dtSec = Math.max(0, Math.round(dtMs / 1000));

  // Count time
  state.todaySeconds += dtSec;
  state.totalSeconds += dtSec;

  // Food accumulation
  state._foodAccSeconds += dtSec;
  while (state._foodAccSeconds >= FOOD_PER_SECONDS) {
    state._foodAccSeconds -= FOOD_PER_SECONDS;
    state.food += 1;
    state.pet.xp += 5;
  }

  // Hunger decay (only if visible)
  if (state.pet.visible) {
    const decay = (dtSec / 60) * HUNGER_DECAY_PER_MIN;
    state.pet.hunger = clamp(state.pet.hunger - decay, 0, 100);
  }

  // Level up (simple)
  const needXp = 50 + (state.pet.level - 1) * 30;
  while (state.pet.xp >= needXp) {
    state.pet.xp -= needXp;
    state.pet.level += 1;
    state.pet.hunger = clamp(state.pet.hunger + 10, 0, 100);
  }

  await setState(state);

  // Notify active tab to update pet UI
  await broadcastToActiveTab({ type: "PETTAB_STATE", state: publicState(state) });
}

function publicState(state) {
  return {
    day: state.day,
    todaySeconds: state.todaySeconds,
    totalSeconds: state.totalSeconds,
    food: state.food,
    pet: {
      hunger: Math.round(state.pet.hunger),
      level: state.pet.level,
      xp: Math.round(state.pet.xp),
      visible: state.pet.visible
    }
  };
}

// ---- Message handlers (from popup/content) ----
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const state = await getState();

    if (msg?.type === "GET_STATE") {
      sendResponse({ ok: true, state: publicState(state) });
      return;
    }

    if (msg?.type === "SET_VISIBLE") {
      state.pet.visible = !!msg.visible;
      await setState(state);
      await broadcastToActiveTab({ type: "PETTAB_STATE", state: publicState(state) });
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === "FEED") {
      const cost = 1;
      if (state.food >= cost) {
        state.food -= cost;
        state.pet.hunger = clamp(state.pet.hunger + 15, 0, 100);
        state.pet.xp += 2;
        await setState(state);
        await broadcastToActiveTab({ type: "PETTAB_STATE", state: publicState(state) });
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: "Not enough food" });
      }
      return;
    }

    sendResponse({ ok: false, error: "Unknown message" });
  })();

  // Keep channel open for async response
  return true;
});

// ---- Start ticker ----
chrome.runtime.onInstalled.addListener(() => {
  lastTick = Date.now();
});

setInterval(tick, TICK_MS);