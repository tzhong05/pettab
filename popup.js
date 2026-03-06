

function fmtTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function moodFromHunger(h) {
  if (h >= 70) return "😸";
  if (h >= 40) return "🐱";
  if (h >= 15) return "😿";
  return "🥺";
}

async function load() {
  const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  if (!res?.ok) return;

  const st = res.state;
  document.getElementById("today").textContent = fmtTime(st.todaySeconds || 0);
  document.getElementById("food").textContent = String(st.food ?? 0);
  document.getElementById("hunger").textContent = `${st.pet?.hunger ?? 0}%`;
  document.getElementById("level").textContent = String(st.pet?.level ?? 1);
  document.getElementById("mood").textContent = moodFromHunger(st.pet?.hunger ?? 0);

  const toggleBtn = document.getElementById("toggle");
  toggleBtn.textContent = st.pet?.visible ? "Hide" : "Show";
}

async function setVisible(visible) {
  await chrome.runtime.sendMessage({ type: "SET_VISIBLE", visible });
  await load();
}

async function feed() {
  const err = document.getElementById("err");
  err.textContent = "";
  const res = await chrome.runtime.sendMessage({ type: "FEED" });
  if (!res?.ok) {
    err.textContent = res?.error || "Feed failed";
  }
  await load();
}



document.getElementById("toggle").addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  const visible = !!res?.state?.pet?.visible;
  await setVisible(!visible);
});

document.getElementById("feed").addEventListener("click", feed);

let timerId = null;
let loading = false; // 防止并发 load()

function fmtTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function moodFromHunger(h) {
  if (h >= 70) return "😸";
  if (h >= 40) return "🐱";
  if (h >= 15) return "😿";
  return "🥺";
}

async function load() {
  if (loading) return;
  loading = true;

  try {
    const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
    if (!res?.ok) return;

    const st = res.state;
    document.getElementById("today").textContent = fmtTime(st.todaySeconds || 0);
    document.getElementById("food").textContent = String(st.food ?? 0);
    document.getElementById("hunger").textContent = `${st.pet?.hunger ?? 0}%`;
    document.getElementById("level").textContent = String(st.pet?.level ?? 1);
    document.getElementById("mood").textContent = moodFromHunger(st.pet?.hunger ?? 0);

    const toggleBtn = document.getElementById("toggle");
    toggleBtn.textContent = st.pet?.visible ? "Hide" : "Show";
  } finally {
    loading = false;
  }
}

async function setVisible(visible) {
  await chrome.runtime.sendMessage({ type: "SET_VISIBLE", visible });
  await load();
}

async function feed() {
  const err = document.getElementById("err");
  err.textContent = "";
  const res = await chrome.runtime.sendMessage({ type: "FEED" });
  if (!res?.ok) {
    err.textContent = res?.error || "Feed failed";
  }
  await load();
}

document.getElementById("toggle").addEventListener("click", async () => {
  const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  const visible = !!res?.state?.pet?.visible;
  await setVisible(!visible);
});

document.getElementById("feed").addEventListener("click", feed);

// ✅ 开始自动刷新（打开 popup 后持续更新）
function startAutoRefresh() {
  // 先立即刷新一次
  load();

  // 每 500ms 刷一次（你也可以改成 1000ms 更省电）
  timerId = setInterval(() => {
    load().catch(() => {});
  }, 500);
}

// ✅ popup 关闭时清理
window.addEventListener("unload", () => {
  if (timerId) clearInterval(timerId);
  timerId = null;
});

startAutoRefresh();

//console.log("state", st.todaySeconds);