// content_script.js
const ROOT_ID = "pettab-root";

// 你每个状态的帧数（会自动跳过缺失帧：比如只有 1~7）
const FRAME_MAX = 8;

// 动画速度（每秒多少帧）
const FPS = 5;

// 播放周期：idle 每5秒播一轮；sad 每10秒播一轮
const LOOP_INTERVAL_MS = {
  idle: 5000,
  sad: 10000,
};

// hunger规则：>=50 idle，否则 sad
function moodFromHunger(h) {
  return (h >= 50) ? "idle" : "sad";
}

const FRAMES = {
  idle: [],
  sad: [],
  happy: [],
};

let currentMood = "idle";
let hungerValue = 100;

// 播放控制
let playing = false;        // 当前是否在播放某轮动画
let playingState = null;    // idle/sad/happy
let frameTimer = null;      // setInterval 句柄
let lastLoopAt = { idle: 0, sad: 0 }; // 上次自动播的时间戳

function ensureRoot() {
  let root = document.getElementById(ROOT_ID);
  if (root) return root;

  root = document.createElement("div");
  root.id = ROOT_ID;

  root.innerHTML = `
    <div id="pettab-pet" role="button" aria-label="PetTab Pet" title="PetTab">
      <img id="pettab-sprite" alt="Pet" />
      <div id="pettab-bar">
        <div id="pettab-bar-fill"></div>
      </div>
    </div>
  `;

  document.documentElement.appendChild(root);

  const pet = root.querySelector("#pettab-pet");
  const img = root.querySelector("#pettab-sprite");

  makeDraggable(pet);

  // 点击触发 happy：只播一轮
  pet.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!FRAMES.happy.length) return;

    // 如果正在播放别的，直接打断，优先 happy
    await playHappyOnce(img);
  });

  // 默认显示 idle 第一帧（如果还没加载frames，后续加载完会更新）
  return root;
}

function setVisible(visible) {
  const root = ensureRoot();
  root.style.display = visible ? "block" : "none";
}

/* ---------------- Frames loading (自动跳过缺失帧) ---------------- */

function frameUrl(state, idx) {
  // idx 从 1 开始
  return chrome.runtime.getURL(`assets/${state}/${idx}.png`);
}

async function preloadState(state) {
  const urls = [];
  for (let i = 1; i <= FRAME_MAX; i++) urls.push(frameUrl(state, i));

  // 并发探测哪些能加载成功
  const okUrls = await Promise.all(urls.map((u) => {
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve(u);
      im.onerror = () => resolve(null);
      im.src = u;
    });
  }));

  FRAMES[state] = okUrls.filter(Boolean);

  if (!FRAMES[state].length) {
    console.warn(`[PetTab] No frames found for state=${state}. Check assets/${state}/1.png...`);
  } else {
    console.log(`[PetTab] Loaded ${FRAMES[state].length} frames for ${state}`);
  }
}

async function preloadAllFrames() {
  await Promise.all([preloadState("idle"), preloadState("sad"), preloadState("happy")]);

  // 预加载后，立即显示当前 mood 的第一帧
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  const img = root.querySelector("#pettab-sprite");
  showFirstFrame(img, currentMood);
}

/* ---------------- Rendering / State update ---------------- */

function updateUI(state) {
  const root = ensureRoot();
  const img = root.querySelector("#pettab-sprite");
  const fill = root.querySelector("#pettab-bar-fill");

  hungerValue = state?.pet?.hunger ?? 0;
  fill.style.width = `${hungerValue}%`;

  currentMood = moodFromHunger(hungerValue);

  // 如果没有在播放（尤其 happy），保证静态帧能对上当前 mood
  if (!playing) showFirstFrame(img, currentMood);
}

function showFirstFrame(imgEl, state) {
  const frames = FRAMES[state];
  if (!frames || frames.length === 0) return;
  imgEl.src = frames[0];
}

/* ---------------- Animation engine ---------------- */

function stopPlayback() {
  if (frameTimer) clearInterval(frameTimer);
  frameTimer = null;
  playing = false;
  playingState = null;
}

function playOnce(imgEl, state) {
  const frames = FRAMES[state];
  if (!frames || frames.length === 0) return Promise.resolve(false);

  stopPlayback();
  playing = true;
  playingState = state;

  return new Promise((resolve) => {
    let i = 0;
    const frameMs = Math.max(20, Math.floor(1000 / FPS));

    // 先显示第一帧
    imgEl.src = frames[0];

    frameTimer = setInterval(() => {
      i++;
      if (i >= frames.length) {
        // 播完一轮
        stopPlayback();
        resolve(true);
        return;
      }
      imgEl.src = frames[i];
    }, frameMs);
  });
}

async function playHappyOnce(imgEl) {
  // happy 播一轮
  await playOnce(imgEl, "happy");
  // 播完回到当前 mood 的第一帧
  showFirstFrame(imgEl, currentMood);
}

async function playMoodLoopIfDue(imgEl) {
  // happy 播放中则不打断
  if (playing && playingState === "happy") return;

  const mood = currentMood;
  if (mood !== "idle" && mood !== "sad") return;
  const frames = FRAMES[mood];
  if (!frames || frames.length === 0) return;

  const now = Date.now();
  const interval = LOOP_INTERVAL_MS[mood];
  if (!interval) return;

  // 到点才播一轮
  if (now - (lastLoopAt[mood] || 0) >= interval) {
    lastLoopAt[mood] = now;
    await playOnce(imgEl, mood);
    // mood 播完一轮后显示该 mood 第一帧（停住）
    showFirstFrame(imgEl, mood);
  }
}

/* ---------------- Drag ---------------- */

function makeDraggable(el) {
  let isDown = false;
  let startX = 0, startY = 0;
  let startLeft = 0, startTop = 0;

  el.style.left = "auto";
  el.style.top = "auto";
  el.style.right = "20px";
  el.style.bottom = "20px";

  el.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    isDown = true;
    el.classList.add("dragging");

    const rect = el.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    startLeft = rect.left;
    startTop = rect.top;

    el.style.left = `${startLeft}px`;
    el.style.top = `${startTop}px`;
    el.style.right = "auto";
    el.style.bottom = "auto";

    e.preventDefault();
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDown) return;

    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    let newLeft = startLeft + dx;
    let newTop = startTop + dy;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el.getBoundingClientRect();

    newLeft = Math.max(0, Math.min(vw - rect.width, newLeft));
    newTop = Math.max(0, Math.min(vh - rect.height, newTop));

    el.style.left = `${newLeft}px`;
    el.style.top = `${newTop}px`;
  });

  window.addEventListener("mouseup", () => {
    if (!isDown) return;
    isDown = false;
    el.classList.remove("dragging");
  });
}

/* ---------------- Messages & init ---------------- */

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "PETTAB_STATE") {
    const st = msg.state;
    setVisible(!!st?.pet?.visible);
    updateUI(st);
  }
});

(async function init() {
  const root = ensureRoot();

  // 先加载 frames（加载完会自动显示当前 mood 第一帧）
  preloadAllFrames().catch(() => {});

  // 启动循环调度器：每 250ms 检查是否到点需要播一轮
  setInterval(() => {
    const r = document.getElementById(ROOT_ID);
    if (!r) return;
    const img = r.querySelector("#pettab-sprite");
    if (!img) return;
    playMoodLoopIfDue(img).catch(() => {});
  }, 250);

  // 拉一次状态
  try {
    const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
    if (res?.ok) {
      setVisible(!!res.state?.pet?.visible);
      updateUI(res.state);
    }
  } catch (_) {}
})();