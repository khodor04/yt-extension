const WAIT_MS = 1200;
const MAX_SCROLL_ROUNDS = 30;
const YT_API_STORAGE_KEY = "youtubeApiKey";
const OPENAI_API_STORAGE_KEY = "openaiApiKey";

let yvaPanel = null;
let yvaLauncher = null;
let yvaCollapsed = false;
let lastAnalysis = null;
let lastAiText = "";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseNumberWithSuffix(text) {
  if (!text) return null;
  const cleaned = text.replace(/,/g, "").trim();
  const match = cleaned.match(/([\d.]+)\s*([KMB])?/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (Number.isNaN(value)) return null;
  const suffix = (match[2] || "").toUpperCase();
  const multipliers = { K: 1e3, M: 1e6, B: 1e9 };
  return value * (multipliers[suffix] || 1);
}

function parseViews(text) {
  if (!text) return null;
  const normalized = text.toLowerCase();
  if (!normalized.includes("view")) return null;
  return parseNumberWithSuffix(normalized);
}

function parseSubscriberFromText(text) {
  if (!text) return null;
  const normalized = text.toLowerCase().replace(/,/g, "");
  const match = normalized.match(/([\d.]+\s*[kmb]?)\s*(subscribers?|subs?)/i);
  if (!match) return null;
  return parseNumberWithSuffix(match[1]);
}

function parsePostedDate(metaRows, fallbackText) {
  const direct = metaRows.find((t) => {
    const n = t.toLowerCase();
    return n.includes("ago") || n.includes("streamed") || n.includes("premiered");
  });
  if (direct) return direct;

  const match = (fallbackText || "").match(
    /(\d+\s+(second|minute|hour|day|week|month|year)s?\s+ago|streamed\s+\d+\s+(minute|hour|day|week|month|year)s?\s+ago|premiered\s+\d+\s+(minute|hour|day|week|month|year)s?\s+ago)/i
  );
  return match ? match[0] : null;
}

function normalizeVideoUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url, window.location.origin);
    if (u.pathname === "/watch") {
      const v = u.searchParams.get("v");
      return v ? `${u.origin}/watch?v=${v}` : null;
    }
    if (u.pathname.startsWith("/shorts/")) {
      const id = u.pathname.split("/")[2];
      return id ? `${u.origin}/shorts/${id}` : null;
    }
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

function getVideoIdFromUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url, window.location.origin);
    if (u.pathname === "/watch") return u.searchParams.get("v");
    if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/")[2] || null;
    return null;
  } catch {
    return null;
  }
}

function cleanChannelTitle(text) {
  if (!text) return null;
  return text.replace(/\s*-\s*youtube\s*$/i, "").trim() || null;
}

function getChannelName() {
  const selectors = [
    "#channel-name #text",
    "ytd-channel-name #text",
    "#owner #channel-name a",
    "ytd-c4-tabbed-header-renderer #channel-name",
    "yt-dynamic-text-view-model .yt-core-attributed-string"
  ];

  for (const selector of selectors) {
    const el = document.querySelector(selector);
    const text = el?.textContent?.trim();
    if (text) return text;
  }

  const metaName = document.querySelector('meta[itemprop="name"]')?.getAttribute("content");
  if (metaName) return cleanChannelTitle(metaName);
  const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute("content");
  if (ogTitle) return cleanChannelTitle(ogTitle);
  return cleanChannelTitle(document.title);
}

function getSubscriberCount() {
  const candidates = [
    "#subscriber-count",
    "#owner-sub-count",
    "yt-formatted-string#owner-sub-count",
    "#channel-header-container #subscriber-count",
    "ytd-c4-tabbed-header-renderer #subscriber-count"
  ];

  for (const selector of candidates) {
    const el = document.querySelector(selector);
    const count = parseSubscriberFromText(el?.textContent || "");
    if (count) return Math.round(count);
  }

  const bodyFallback = parseSubscriberFromText(document.body?.innerText || "");
  return bodyFallback ? Math.round(bodyFallback) : null;
}

function collectVideoCards() {
  const selectors = ["ytd-rich-item-renderer", "ytd-grid-video-renderer", "ytd-video-renderer"];
  const cards = [];
  selectors.forEach((selector) => document.querySelectorAll(selector).forEach((node) => cards.push(node)));

  const unique = new Set();
  const videos = [];

  for (const card of cards) {
    const titleEl = card.querySelector("#video-title");
    const title = titleEl?.textContent?.trim();
    const rawHref = titleEl?.href || card.querySelector("a#thumbnail")?.href || null;
    const videoUrl = normalizeVideoUrl(rawHref);
    const videoId = getVideoIdFromUrl(videoUrl);

    const metaRows = [...card.querySelectorAll("#metadata-line span")].map((n) => n.textContent?.trim() || "");
    const fallbackText = card.textContent || "";
    const viewText = metaRows.find((t) => t.toLowerCase().includes("view")) || fallbackText;
    const postDate = parsePostedDate(metaRows, fallbackText);
    const views = parseViews(viewText);

    if (!title || !videoId || !videoUrl || views == null) continue;
    if (unique.has(videoId)) continue;
    unique.add(videoId);

    videos.push({ videoId, videoUrl, title, views: Math.round(views), postDate });
  }

  return videos;
}

function injectStyles() {
  if (document.getElementById("yva-style")) return;

  const style = document.createElement("style");
  style.id = "yva-style";
  style.textContent = `
    .yva-viral-badge { display:inline-block; margin-top:4px; margin-left:6px; padding:2px 6px; border-radius:999px; font-size:11px; font-weight:600; line-height:1.3; font-family: Arial, sans-serif; }
    .yva-viral-yes { color:#0b5d1e; background:#b9f6c6; border:1px solid #88e59f; }
    .yva-viral-no { color:#4a4a4a; background:#efefef; border:1px solid #ddd; }

    #yva-panel { position:fixed; right:16px; top:72px; width:430px; max-height:82vh; z-index:2147483646; background:#fff; border:1px solid #d7d7d7; border-radius:14px; box-shadow:0 16px 36px rgba(0,0,0,0.24); overflow:hidden; font-family: Arial, sans-serif; color:#111; }
    #yva-panel * { box-sizing:border-box; }
    #yva-head { display:flex; justify-content:space-between; align-items:center; padding:10px 12px; background:#d9480f; color:#fff; }
    #yva-title { font-size:14px; font-weight:700; }
    #yva-head-right { display:flex; gap:6px; }
    .yva-head-btn { border:0; border-radius:7px; background:rgba(255,255,255,0.22); color:#fff; font-size:12px; padding:3px 8px; cursor:pointer; }

    #yva-tabs { display:flex; gap:6px; padding:8px 10px; background:#fff; border-bottom:1px solid #ececec; }
    .yva-tab { border:1px solid #ddd; background:#f6f6f6; color:#333; border-radius:999px; font-size:12px; padding:4px 10px; cursor:pointer; }
    .yva-tab.active { background:#111; color:#fff; border-color:#111; }

    #yva-body { padding:10px; background:#f8f8f8; overflow:auto; max-height:calc(82vh - 98px); }
    .yva-pane { display:none; }
    .yva-pane.active { display:block; }

    #yva-status { font-size:12px; margin-bottom:8px; background:#fff; border:1px solid #e5e5e5; border-radius:8px; padding:8px; }
    .yva-group { background:#fff; border:1px solid #e5e5e5; border-radius:10px; padding:8px; margin-bottom:8px; }
    .yva-label { font-size:11px; color:#444; margin-bottom:4px; font-weight:600; }
    .yva-row { display:flex; gap:6px; margin-bottom:6px; }
    .yva-row:last-child { margin-bottom:0; }
    .yva-input, .yva-select, .yva-btn { border:1px solid #cfcfcf; border-radius:8px; font-size:12px; padding:7px 8px; }
    .yva-input, .yva-select { width:100%; min-width:0; background:#fff; }
    .yva-btn { cursor:pointer; background:#fff; white-space:nowrap; }
    .yva-btn-primary { background:#1864ab; border-color:#1864ab; color:#fff; }
    .yva-btn-ai { background:#7b2cbf; border-color:#7b2cbf; color:#fff; }
    .yva-btn-dark { background:#343a40; border-color:#343a40; color:#fff; }

    #yva-stats-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px; }
    .yva-stat { background:#fff; border:1px solid #e5e5e5; border-radius:10px; padding:8px; }
    .yva-stat-k { font-size:11px; color:#555; }
    .yva-stat-v { font-size:18px; font-weight:700; margin-top:2px; }

    #yva-top-list { background:#fff; border:1px solid #e5e5e5; border-radius:10px; overflow:auto; max-height:280px; }
    .yva-item { border-bottom:1px solid #efefef; padding:8px; }
    .yva-item:last-child { border-bottom:0; }
    .yva-item-title { font-size:12px; font-weight:600; margin-bottom:4px; color:#111; }
    .yva-item-meta { font-size:11px; color:#444; display:flex; gap:8px; flex-wrap:wrap; }

    #yva-ai-output, #yva-diag-output { margin:0; white-space:pre-wrap; font-size:11px; max-height:300px; overflow:auto; background:#0f1115; color:#c6f6d5; border:1px solid #1f2937; border-radius:8px; padding:8px; }

    #yva-launcher { position:fixed; right:0; top:45vh; z-index:2147483646; border:0; background:#d9480f; color:#fff; padding:11px 9px; border-radius:10px 0 0 10px; cursor:pointer; font-size:12px; box-shadow:0 8px 20px rgba(0,0,0,0.2); }
  `;
  document.head.appendChild(style);
}

function applyViralBadges(videos) {
  injectStyles();
  const byId = new Map(videos.map((v) => [v.videoId, v]));
  const selectors = ["ytd-rich-item-renderer", "ytd-grid-video-renderer", "ytd-video-renderer"];

  selectors.forEach((selector) => {
    document.querySelectorAll(selector).forEach((card) => {
      card.querySelectorAll(".yva-viral-badge").forEach((n) => n.remove());
      const titleEl = card.querySelector("#video-title");
      const rawHref = titleEl?.href || card.querySelector("a#thumbnail")?.href || null;
      const videoId = getVideoIdFromUrl(normalizeVideoUrl(rawHref));
      if (!videoId) return;

      const video = byId.get(videoId);
      if (!video) return;

      const badge = document.createElement("span");
      const isViral = video.viralStatus === "Viral";
      badge.className = `yva-viral-badge ${isViral ? "yva-viral-yes" : "yva-viral-no"}`;
      badge.textContent = isViral ? "Viral" : "Not Viral";
      badge.title = isViral ? `Triggered: ${video.why_viral}` : "Below viral rules";

      const metadata = card.querySelector("#metadata-line");
      if (metadata) metadata.appendChild(badge);
      else (card.querySelector("#meta") || card).appendChild(badge);
    });
  });
}

async function autoScrollForMoreVideos() {
  let prevHeight = -1;
  for (let i = 0; i < MAX_SCROLL_ROUNDS; i += 1) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await sleep(WAIT_MS);
    const currentHeight = document.documentElement.scrollHeight;
    if (currentHeight === prevHeight) break;
    prevHeight = currentHeight;
  }
  window.scrollTo(0, 0);
}

async function scrapeChannelPage() {
  await autoScrollForMoreVideos();
  const videos = collectVideoCards();
  if (!videos.length) {
    return { ok: false, error: "No videos found. Open the channel Videos tab and try again." };
  }

  return {
    ok: true,
    data: {
      channelName: getChannelName(),
      subscriberCount: getSubscriberCount(),
      videos
    }
  };
}

function setPanelStatus(message) {
  const el = document.getElementById("yva-status");
  if (el) el.textContent = message;
}

function activatePane(paneId) {
  const panes = ["yva-controls-pane", "yva-results-pane", "yva-ai-pane", "yva-diag-pane"];
  panes.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("active", id === paneId);
  });

  document.querySelectorAll(".yva-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-pane") === paneId);
  });
}

function renderResults(result) {
  const grid = document.getElementById("yva-stats-grid");
  const list = document.getElementById("yva-top-list");
  const diag = document.getElementById("yva-diag-output");
  if (!grid || !list || !diag) return;

  const avgEvergreen = Math.round((result.videos || []).reduce((s, v) => s + (v.evergreenScore || 0), 0) / Math.max(1, (result.videos || []).length));
  grid.innerHTML = `
    <div class="yva-stat"><div class="yva-stat-k">Videos</div><div class="yva-stat-v">${result.totals.totalVideos}</div></div>
    <div class="yva-stat"><div class="yva-stat-k">Benchmark</div><div class="yva-stat-v">${Math.round(result.benchmarkViews).toLocaleString()}</div></div>
    <div class="yva-stat"><div class="yva-stat-k">Viral (Benchmark)</div><div class="yva-stat-v">${result.totals.viralByBenchmark}</div></div>
    <div class="yva-stat"><div class="yva-stat-k">Avg Evergreen</div><div class="yva-stat-v">${avgEvergreen}</div></div>
  `;

  const top = [...(result.videos || [])].sort((a, b) => b.views - a.views).slice(0, 60);
  list.innerHTML = top.map((v) => `
    <div class="yva-item">
      <div class="yva-item-title">${v.title}</div>
      <div class="yva-item-meta">
        <span>Views: ${Number(v.views || 0).toLocaleString()}</span>
        <span>VPD: ${Number(v.viewsPerDay || 0).toLocaleString()}</span>
        <span>Evergreen: ${v.evergreenScore ?? "-"}</span>
        <span>Status: ${v.viralStatus}</span>
      </div>
    </div>
  `).join("");

  diag.textContent = JSON.stringify(result.diagnostics || {}, null, 2);
}

async function saveKey(keyName, value) {
  await chrome.storage.local.set({ [keyName]: value.trim() });
}

async function getStoredKey(keyName) {
  const data = await chrome.storage.local.get(keyName);
  return data?.[keyName] || "";
}

async function runAnalysisFromPanel() {
  setPanelStatus("Scraping and analyzing...");

  const benchmarkMode = document.getElementById("yva-benchmark")?.value || "avg2";
  const recencyWindowDays = Math.max(7, Number(document.getElementById("yva-recency")?.value || 90));

  const scrape = await scrapeChannelPage();
  if (!scrape.ok) {
    setPanelStatus(scrape.error || "Scrape failed.");
    return;
  }

  const analyzed = await chrome.runtime.sendMessage({
    type: "ANALYZE_SCRAPED",
    scrapedData: scrape.data,
    options: { benchmarkMode, recencyWindowDays }
  });

  if (!analyzed?.ok) {
    setPanelStatus(analyzed?.error || "Background analysis failed.");
    return;
  }

  lastAnalysis = analyzed.data;
  renderResults(lastAnalysis);
  applyViralBadges(lastAnalysis.videos || []);
  activatePane("yva-results-pane");
  setPanelStatus("Analysis complete.");
}

async function testYouTubeApiFromPanel() {
  setPanelStatus("Testing YouTube API key...");
  const result = await chrome.runtime.sendMessage({ type: "TEST_YT_API" });
  const msg = result?.diagnostics?.message || "No response";
  setPanelStatus(result?.ok ? `YT API OK: ${msg}` : `YT API FAIL: ${msg}`);

  const diag = document.getElementById("yva-diag-output");
  if (diag) diag.textContent = JSON.stringify(result?.diagnostics || {}, null, 2);
  activatePane("yva-diag-pane");
}

function extractResponseText(payload) {
  if (payload.output_text) return payload.output_text;
  const parts = [];
  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) parts.push(content.text);
    }
  }
  return parts.join("\n");
}

async function generateAiIdeasFromPanel() {
  if (!lastAnalysis) {
    setPanelStatus("Run analysis first.");
    return;
  }

  const openaiKey = (await getStoredKey(OPENAI_API_STORAGE_KEY)).trim();
  if (!openaiKey) {
    setPanelStatus("OpenAI key missing.");
    return;
  }

  setPanelStatus("Generating AI ideas...");

  const context = {
    channel: {
      name: lastAnalysis.channelName,
      subscribers: lastAnalysis.subscriberCount,
      benchmarkViews: lastAnalysis.benchmarkViews,
      totals: lastAnalysis.totals
    },
    topViralVideos: (lastAnalysis.videos || []).filter((v) => v.viralStatus === "Viral").slice(0, 20),
    commentsTrends: lastAnalysis.commentsInsights?.topKeywords || []
  };

  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${openaiKey}`
    },
    body: JSON.stringify({
      model: "gpt-4.1-mini",
      input: [
        { role: "system", content: "You are a YouTube strategist. Return concise JSON only." },
        { role: "user", content: `Generate 8 evergreen video ideas with title and hook from this data: ${JSON.stringify(context)}` }
      ],
      max_output_tokens: 900
    })
  });

  if (!res.ok) {
    setPanelStatus(`AI failed (${res.status}).`);
    return;
  }

  const payload = await res.json();
  lastAiText = extractResponseText(payload) || JSON.stringify(payload, null, 2);

  const aiOut = document.getElementById("yva-ai-output");
  if (aiOut) aiOut.textContent = lastAiText;

  activatePane("yva-ai-pane");
  setPanelStatus("AI ideas ready.");
}

async function buildPanel() {
  if (yvaPanel) return;

  injectStyles();

  yvaPanel = document.createElement("div");
  yvaPanel.id = "yva-panel";
  yvaPanel.innerHTML = `
    <div id="yva-head">
      <span id="yva-title">YT Viral Analyzer</span>
      <div id="yva-head-right">
        <button id="yva-collapse" class="yva-head-btn">▾</button>
        <button id="yva-close" class="yva-head-btn">✕</button>
      </div>
    </div>
    <div id="yva-tabs">
      <button class="yva-tab active" data-pane="yva-controls-pane">Controls</button>
      <button class="yva-tab" data-pane="yva-results-pane">Results</button>
      <button class="yva-tab" data-pane="yva-ai-pane">AI</button>
      <button class="yva-tab" data-pane="yva-diag-pane">Diagnostics</button>
    </div>
    <div id="yva-body">
      <div id="yva-status">Ready. Open channel Videos tab, then Analyze.</div>

      <div id="yva-controls-pane" class="yva-pane active">
        <div class="yva-group">
          <div class="yva-label">YouTube API Key</div>
          <div class="yva-row">
            <input id="yva-yt-key" class="yva-input" type="password" placeholder="Enter YouTube API key" />
            <button id="yva-save-yt" class="yva-btn">Save</button>
          </div>
        </div>

        <div class="yva-group">
          <div class="yva-label">OpenAI API Key</div>
          <div class="yva-row">
            <input id="yva-openai-key" class="yva-input" type="password" placeholder="Enter OpenAI API key" />
            <button id="yva-save-openai" class="yva-btn">Save</button>
          </div>
        </div>

        <div class="yva-group">
          <div class="yva-label">Benchmark Settings</div>
          <div class="yva-row">
            <select id="yva-benchmark" class="yva-select">
              <option value="avg2" selected>Average x 2</option>
              <option value="p75">75th percentile</option>
              <option value="p90">90th percentile</option>
              <option value="recency_weighted">Recency weighted x 2</option>
            </select>
            <input id="yva-recency" class="yva-input" type="number" min="7" value="90" placeholder="Recency days" />
          </div>
        </div>

        <div class="yva-group">
          <div class="yva-row">
            <button id="yva-test" class="yva-btn">Test YT Key</button>
            <button id="yva-analyze" class="yva-btn yva-btn-primary">Analyze Channel</button>
          </div>
          <div class="yva-row">
            <button id="yva-ai" class="yva-btn yva-btn-ai">Generate AI Ideas</button>
          </div>
        </div>
      </div>

      <div id="yva-results-pane" class="yva-pane">
        <div id="yva-stats-grid"></div>
        <div id="yva-top-list"></div>
      </div>

      <div id="yva-ai-pane" class="yva-pane">
        <pre id="yva-ai-output">[]</pre>
      </div>

      <div id="yva-diag-pane" class="yva-pane">
        <pre id="yva-diag-output">{}</pre>
      </div>
    </div>
  `;

  document.body.appendChild(yvaPanel);

  yvaLauncher = document.createElement("button");
  yvaLauncher.id = "yva-launcher";
  yvaLauncher.textContent = "◀";
  yvaLauncher.style.display = "none";
  document.body.appendChild(yvaLauncher);

  document.getElementById("yva-close")?.addEventListener("click", () => {
    yvaPanel.style.display = "none";
    yvaLauncher.style.display = "block";
  });

  yvaLauncher.addEventListener("click", () => {
    yvaPanel.style.display = "block";
    yvaLauncher.style.display = "none";
  });

  document.getElementById("yva-collapse")?.addEventListener("click", () => {
    yvaCollapsed = !yvaCollapsed;
    const body = document.getElementById("yva-body");
    const tabs = document.getElementById("yva-tabs");
    const btn = document.getElementById("yva-collapse");
    if (!body || !btn || !tabs) return;
    body.style.display = yvaCollapsed ? "none" : "block";
    tabs.style.display = yvaCollapsed ? "none" : "flex";
    btn.textContent = yvaCollapsed ? "▸" : "▾";
  });

  document.querySelectorAll(".yva-tab").forEach((btn) => {
    btn.addEventListener("click", () => activatePane(btn.getAttribute("data-pane")));
  });

  document.getElementById("yva-save-yt")?.addEventListener("click", async () => {
    const key = document.getElementById("yva-yt-key")?.value || "";
    await saveKey(YT_API_STORAGE_KEY, key);
    setPanelStatus(key ? "YouTube API key saved." : "YouTube API key cleared.");
  });

  document.getElementById("yva-save-openai")?.addEventListener("click", async () => {
    const key = document.getElementById("yva-openai-key")?.value || "";
    await saveKey(OPENAI_API_STORAGE_KEY, key);
    setPanelStatus(key ? "OpenAI API key saved." : "OpenAI API key cleared.");
  });

  document.getElementById("yva-test")?.addEventListener("click", testYouTubeApiFromPanel);
  document.getElementById("yva-analyze")?.addEventListener("click", runAnalysisFromPanel);
  document.getElementById("yva-ai")?.addEventListener("click", generateAiIdeasFromPanel);

  const ytKey = await getStoredKey(YT_API_STORAGE_KEY);
  const openaiKey = await getStoredKey(OPENAI_API_STORAGE_KEY);
  const ytInput = document.getElementById("yva-yt-key");
  const openaiInput = document.getElementById("yva-openai-key");
  if (ytInput) ytInput.value = ytKey;
  if (openaiInput) openaiInput.value = openaiKey;
}

async function togglePanel() {
  await buildPanel();
  if (!yvaPanel || !yvaLauncher) return;

  const hidden = yvaPanel.style.display === "none";
  if (hidden) {
    yvaPanel.style.display = "block";
    yvaLauncher.style.display = "none";
  } else {
    yvaPanel.style.display = "none";
    yvaLauncher.style.display = "block";
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "TOGGLE_ANALYZER_PANEL") {
    togglePanel().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg?.type === "SCRAPE_CHANNEL") {
    scrapeChannelPage()
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Scrape failed." }));
    return true;
  }

  if (msg?.type === "APPLY_BADGES") {
    applyViralBadges(msg.videos || []);
    sendResponse({ ok: true });
  }
});
