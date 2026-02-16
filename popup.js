const statusEl = document.getElementById("status");
const analyzeBtn = document.getElementById("analyzeBtn");
const aiAnalyzeBtn = document.getElementById("aiAnalyzeBtn");
const saveApiBtn = document.getElementById("saveApiBtn");
const testApiBtn = document.getElementById("testApiBtn");
const saveOpenAiBtn = document.getElementById("saveOpenAiBtn");

const apiKeyInput = document.getElementById("apiKeyInput");
const openaiKeyInput = document.getElementById("openaiKeyInput");
const benchmarkModeSelect = document.getElementById("benchmarkModeSelect");
const recencyDaysInput = document.getElementById("recencyDaysInput");
const aiModeSelect = document.getElementById("aiModeSelect");

const filterSearch = document.getElementById("filterSearch");
const filterViralStatus = document.getElementById("filterViralStatus");
const filterWhyViral = document.getElementById("filterWhyViral");
const filterMinViewsPerDay = document.getElementById("filterMinViewsPerDay");
const filterPublishWindowDays = document.getElementById("filterPublishWindowDays");
const filterTopicKeyword = document.getElementById("filterTopicKeyword");

const summaryEl = document.getElementById("summary");
const tabsEl = document.getElementById("tabs");
const outputEl = document.getElementById("output");
const filterSummaryEl = document.getElementById("filterSummary");

const commentsSummaryEl = document.getElementById("commentsSummary");
const commentsOutputEl = document.getElementById("commentsOutput");
const diagnosticsSummaryEl = document.getElementById("diagnosticsSummary");
const diagnosticsOutputEl = document.getElementById("diagnosticsOutput");
const historySummaryEl = document.getElementById("historySummary");
const historyOutputEl = document.getElementById("historyOutput");
const aiSummaryEl = document.getElementById("aiSummary");
const aiOutputEl = document.getElementById("aiOutput");
const optimizerOutputEl = document.getElementById("optimizerOutput");

const ideaIndexInput = document.getElementById("ideaIndexInput");
const titleStyleSelect = document.getElementById("titleStyleSelect");
const optimizeTitleBtn = document.getElementById("optimizeTitleBtn");

const videosPanelEl = document.getElementById("videosPanel");
const commentsPanelEl = document.getElementById("commentsPanel");
const diagnosticsPanelEl = document.getElementById("diagnosticsPanel");
const historyPanelEl = document.getElementById("historyPanel");
const aiPanelEl = document.getElementById("aiPanel");

const copyBtn = document.getElementById("copyBtn");
const csvBtn = document.getElementById("csvBtn");
const commentsCsvBtn = document.getElementById("commentsCsvBtn");
const aiCsvBtn = document.getElementById("aiCsvBtn");
const fullJsonBtn = document.getElementById("fullJsonBtn");

const YT_API_STORAGE_KEY = "youtubeApiKey";
const OPENAI_API_STORAGE_KEY = "openaiApiKey";
const AI_MODE_STORAGE_KEY = "aiIdeaMode";
const BENCHMARK_MODE_STORAGE_KEY = "benchmarkMode";
const RECENCY_DAYS_STORAGE_KEY = "recencyDays";

let lastResult = null;
let lastAiResult = null;
let lastOptimizerResult = null;
let filteredVideos = [];
let targetTabId = null;

function setStatus(message) {
  statusEl.textContent = message;
}

function parseTargetTabIdFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("tabId");
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function resolveTargetTabId() {
  if (Number.isFinite(targetTabId)) return targetTabId;

  const urlTabId = parseTargetTabIdFromUrl();
  if (Number.isFinite(urlTabId)) {
    targetTabId = urlTabId;
    return targetTabId;
  }

  const tabs = await chrome.tabs.query({ currentWindow: true });
  const ytTab = tabs.find((t) => typeof t.url === "string" && t.url.startsWith("https://www.youtube.com/"));
  if (ytTab?.id) {
    targetTabId = ytTab.id;
    return targetTabId;
  }

  return null;
}

function toCsvRow(cells) {
  return cells
    .map((cell) => {
      const value = cell == null ? "" : String(cell);
      const escaped = value.replace(/"/g, '""');
      return `"${escaped}"`;
    })
    .join(",");
}

function downloadFile(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function daysSince(dateStr) {
  if (!dateStr) return null;
  const t = Date.parse(dateStr);
  if (Number.isNaN(t)) return null;
  return Math.max(1, Math.floor((Date.now() - t) / (1000 * 60 * 60 * 24)));
}

function applyVideoFilters(videos) {
  const q = (filterSearch.value || "").trim().toLowerCase();
  const status = filterViralStatus.value || "all";
  const reason = filterWhyViral.value || "all";
  const minVpd = Number(filterMinViewsPerDay.value || 0);
  const windowDays = Number(filterPublishWindowDays.value || 0);
  const topicQ = (filterTopicKeyword.value || "").trim().toLowerCase();

  return videos.filter((v) => {
    if (q && !(v.title || "").toLowerCase().includes(q)) return false;
    if (status !== "all" && v.viralStatus !== status) return false;
    if (reason !== "all" && !(v.why_viral || "").includes(reason)) return false;
    if (minVpd > 0 && Number(v.viewsPerDay || 0) < minVpd) return false;
    if (windowDays > 0) {
      const age = daysSince(v.postDate);
      if (!age || age > windowDays) return false;
    }
    if (topicQ) {
      const topicBlob = [
        ...(v.topicCategories || []),
        v.title || ""
      ].join(" ").toLowerCase();
      if (!topicBlob.includes(topicQ)) return false;
    }
    return true;
  });
}

function renderVideosOutput() {
  if (!lastResult) return;
  filteredVideos = applyVideoFilters(lastResult.videos || []);

  filterSummaryEl.innerHTML = [
    `<strong>Filtered Videos:</strong> ${filteredVideos.length} / ${(lastResult.videos || []).length}`,
    `<strong>Benchmark:</strong> ${lastResult.benchmarkMode}`,
    `<strong>Recency Window:</strong> ${lastResult.recencyWindowDays} days`
  ].join("<br>");

  outputEl.textContent = JSON.stringify(filteredVideos, null, 2);
}

function renderCommentsInsights(result) {
  const insights = result.commentsInsights;
  if (!insights || !insights.available) {
    commentsSummaryEl.innerHTML = "<strong>Comments insights:</strong> API key required or comments unavailable.";
    commentsOutputEl.textContent = "[]";
    commentsCsvBtn.hidden = true;
    return;
  }

  const topKeywordsText = (insights.topKeywords || []).slice(0, 10).map((k) => `${k.keyword} (${k.count})`).join(", ");
  commentsSummaryEl.innerHTML = [
    `<strong>Sampled Videos:</strong> ${insights.sampledVideoCount}`,
    `<strong>Total Comments:</strong> ${insights.totalComments}`,
    `<strong>Top Keywords:</strong> ${topKeywordsText || "N/A"}`,
    `<strong>Pain Points Found:</strong> ${(insights.painPoints || []).length}`,
    `<strong>Questions Found:</strong> ${(insights.questions || []).length}`
  ].join("<br>");

  const rich = {
    themes: insights.themes || [],
    painPoints: insights.painPoints || [],
    questions: insights.questions || [],
    comments: insights.comments || []
  };
  commentsOutputEl.textContent = JSON.stringify(rich, null, 2);
  commentsCsvBtn.hidden = false;
}

function renderDiagnostics(diagnostics) {
  if (!diagnostics) {
    diagnosticsSummaryEl.innerHTML = "<strong>No diagnostics.</strong>";
    diagnosticsOutputEl.textContent = "{}";
    return;
  }

  diagnosticsSummaryEl.innerHTML = [
    `<strong>Key Detected:</strong> ${diagnostics.keyDetected ? "YES" : "NO"}`,
    `<strong>API Requested:</strong> ${diagnostics.apiRequested ? "YES" : "NO"}`,
    `<strong>API Used:</strong> ${diagnostics.apiUsed ? "YES" : "NO"}`,
    `<strong>videos.list:</strong> ${diagnostics.steps?.videosApi?.success ? "OK" : "NO"}`,
    `<strong>channels.list:</strong> ${diagnostics.steps?.channelApi?.success ? "OK" : "NO"}`,
    `<strong>commentThreads.list:</strong> ${diagnostics.steps?.commentsApi?.success ? "OK" : "NO"}`,
    `<strong>Errors:</strong> ${(diagnostics.errors || []).length}`
  ].join("<br>");

  diagnosticsOutputEl.textContent = JSON.stringify(diagnostics, null, 2);
}

function renderHistory(history) {
  if (!history) {
    historySummaryEl.innerHTML = "<strong>No history yet.</strong>";
    historyOutputEl.textContent = "[]";
    return;
  }

  historySummaryEl.innerHTML = [
    `<strong>Snapshots Loaded:</strong> ${(history.recentSnapshots || []).length}`,
    `<strong>Last Compare:</strong> ${history.comparison ? "Available" : "No previous snapshot"}`
  ].join("<br>");

  historyOutputEl.textContent = JSON.stringify(history, null, 2);
}

function summarize(result) {
  summaryEl.innerHTML = [
    `<strong>Channel:</strong> ${result.channelName || "Unknown"}`,
    `<strong>Subscribers:</strong> ${result.subscriberCount?.toLocaleString() || "Unknown"}`,
    `<strong>Videos analyzed:</strong> ${result.totals.totalVideos}`,
    `<strong>Benchmark Mode:</strong> ${result.benchmarkMode}`,
    `<strong>Benchmark Views:</strong> ${Math.round(result.benchmarkViews).toLocaleString()}`,
    `<strong>Recency Window:</strong> ${result.recencyWindowDays} days`,
    `<strong>Velocity Threshold:</strong> ${result.velocityThresholdViewsPerDay.toLocaleString()} views/day`,
    `<strong>Viral (subs):</strong> ${result.totals.viralBySubs}`,
    `<strong>Viral (benchmark):</strong> ${result.totals.viralByBenchmark}`,
    `<strong>Viral (velocity):</strong> ${result.totals.viralByVelocity}`,
    `<strong>Avg Evergreen Score:</strong> ${Math.round((result.videos || []).reduce((s, v) => s + (v.evergreenScore || 0), 0) / Math.max(1, (result.videos || []).length))}`,
    `<strong>API Enrichment:</strong> ${result.apiUsed ? "ON" : "OFF"}`
  ].join("<br>");

  renderVideosOutput();
  renderCommentsInsights(result);
  renderDiagnostics(result.diagnostics);
  renderHistory(result.history);

  summaryEl.hidden = false;
  tabsEl.hidden = false;
  videosPanelEl.hidden = false;
  commentsPanelEl.hidden = true;
  diagnosticsPanelEl.hidden = true;
  historyPanelEl.hidden = true;
  aiPanelEl.hidden = true;

  copyBtn.hidden = false;
  csvBtn.hidden = false;
  aiAnalyzeBtn.hidden = false;
  fullJsonBtn.hidden = false;
}

function activateTab(tabId) {
  [...document.querySelectorAll(".tab-btn")].forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tabId));
  videosPanelEl.hidden = tabId !== "videosPanel";
  commentsPanelEl.hidden = tabId !== "commentsPanel";
  diagnosticsPanelEl.hidden = tabId !== "diagnosticsPanel";
  historyPanelEl.hidden = tabId !== "historyPanel";
  aiPanelEl.hidden = tabId !== "aiPanel";
}

function toVideosCsv(result) {
  const rows = [];
  rows.push(toCsvRow([
    "channelName", "subscriberCount", "benchmarkMode", "benchmarkViews", "recencyWindowDays",
    "velocityThresholdViewsPerDay", "totalVideos", "viralBySubs", "viralByBenchmark", "viralByVelocity", "apiUsed"
  ]));
  rows.push(toCsvRow([
    result.channelName || "", result.subscriberCount || "", result.benchmarkMode || "", Math.round(result.benchmarkViews || 0),
    result.recencyWindowDays || "", result.velocityThresholdViewsPerDay || "", result.totals?.totalVideos || 0,
    result.totals?.viralBySubs || 0, result.totals?.viralByBenchmark || 0, result.totals?.viralByVelocity || 0,
    result.apiUsed ? "yes" : "no"
  ]));
  rows.push("");
  rows.push(toCsvRow([
    "title", "views", "viewsPerDay", "postDate", "evergreenScore", "why_viral", "viralStatus",
    "isViralBySubsRule", "isViralByBenchmarkRule", "isViralByVelocityRule", "likeCount", "commentCount",
    "engagementRatePercent", "topicCategories", "videoUrl"
  ]));

  for (const video of (result.videos || [])) {
    rows.push(toCsvRow([
      video.title, video.views, video.viewsPerDay ?? "", video.postDate || "", video.evergreenScore ?? "",
      video.why_viral || "none", video.viralStatus, video.isViralBySubsRule, video.isViralByBenchmarkRule,
      video.isViralByVelocityRule, video.likeCount ?? "", video.commentCount ?? "", video.engagementRatePercent ?? "",
      (video.topicCategories || []).join(" | "), video.videoUrl
    ]));
  }

  return rows.join("\n");
}

function toCommentsCsv(result) {
  const rows = [toCsvRow(["videoId", "videoTitle", "commentText", "author", "commentLikeCount", "publishedAt", "theme"] )];
  const comments = result?.commentsInsights?.comments || [];
  const themeLookup = new Map();
  for (const t of (result?.commentsInsights?.themes || [])) {
    for (const q of t.questions || []) themeLookup.set(q, t.theme);
    for (const p of t.painPoints || []) themeLookup.set(p, t.theme);
  }

  for (const c of comments) {
    rows.push(toCsvRow([c.videoId, c.videoTitle, c.commentText, c.author, c.commentLikeCount, c.publishedAt, themeLookup.get(c.commentText) || "General"]));
  }
  return rows.join("\n");
}

function toAiIdeasCsv(aiData) {
  const rows = [toCsvRow(["title", "why_it_should_work", "target_emotion", "hook", "evergreen_type"])];
  for (const idea of (aiData?.ideas || [])) {
    rows.push(toCsvRow([idea.title, idea.why_it_should_work, idea.target_emotion, idea.hook, idea.evergreen_type]));
  }
  return rows.join("\n");
}

function buildAiInputContext(result) {
  const viral = (result.videos || []).filter((v) => v.viralStatus === "Viral").slice(0, 20);
  const top = [...(result.videos || [])].sort((a, b) => b.views - a.views).slice(0, 20);

  return {
    channel: {
      name: result.channelName,
      subscribers: result.subscriberCount,
      benchmarkViews: result.benchmarkViews,
      benchmarkMode: result.benchmarkMode,
      recencyWindowDays: result.recencyWindowDays,
      velocityThresholdViewsPerDay: result.velocityThresholdViewsPerDay,
      totals: result.totals
    },
    topViralVideos: viral,
    topVideosByViews: top,
    commentsTrends: result.commentsInsights?.topKeywords || [],
    commentThemes: result.commentsInsights?.themes || [],
    painPoints: result.commentsInsights?.painPoints || [],
    questions: result.commentsInsights?.questions || []
  };
}

function extractResponseText(payload) {
  if (payload.output_text) return payload.output_text;
  const parts = [];
  for (const item of (payload.output || [])) {
    for (const content of (item.content || [])) {
      if (content.type === "output_text" && content.text) parts.push(content.text);
    }
  }
  return parts.join("\n");
}

async function callOpenAiJson(openaiKey, body) {
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${openaiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenAI error ${res.status}: ${err.slice(0, 250)}`);
  }

  const payload = await res.json();
  return JSON.parse(extractResponseText(payload));
}

async function generateAiIdeas() {
  if (!lastResult) {
    setStatus("Run analysis first.");
    return;
  }

  const stored = await chrome.storage.local.get(OPENAI_API_STORAGE_KEY);
  const openaiKey = (stored?.[OPENAI_API_STORAGE_KEY] || "").trim();
  if (!openaiKey) {
    setStatus("OpenAI key missing. Save it first.");
    return;
  }

  const context = buildAiInputContext(lastResult);
  const aiMode = aiModeSelect.value || "evergreen_only";
  const evergreenInstruction = aiMode === "evergreen_only"
    ? "Generate only evergreen ideas. Do not output trend_likely ideas."
    : "Prefer evergreen ideas but allow trend_likely/hybrid when justified.";

  setStatus("Generating AI ideas...");

  try {
    const parsed = await callOpenAiJson(openaiKey, {
      model: "gpt-4.1-mini",
      input: [
        { role: "system", content: `You are a YouTube growth strategist. ${evergreenInstruction} Output strict JSON only.` },
        {
          role: "user",
          content: [
            "Generate 5-10 video ideas.",
            "Each idea: title, why_it_should_work, target_emotion, hook, evergreen_type.",
            "Classify viral winners as evergreen or trend_likely with confidence.",
            "Include strategy_summary and 3 content_pillars.",
            JSON.stringify(context)
          ].join("\n")
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "yt_idea_plan",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["strategy_summary", "content_pillars", "channel_viral_pattern", "viral_video_assessment", "ideas"],
            properties: {
              strategy_summary: { type: "string" },
              content_pillars: { type: "array", minItems: 3, items: { type: "string" } },
              channel_viral_pattern: {
                type: "object",
                additionalProperties: false,
                required: ["evergreen_ratio_percent", "trend_ratio_percent", "takeaway"],
                properties: {
                  evergreen_ratio_percent: { type: "number" },
                  trend_ratio_percent: { type: "number" },
                  takeaway: { type: "string" }
                }
              },
              viral_video_assessment: {
                type: "array",
                minItems: 3,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["title", "classification", "confidence", "reason"],
                  properties: {
                    title: { type: "string" },
                    classification: { type: "string", enum: ["evergreen", "trend_likely"] },
                    confidence: { type: "number" },
                    reason: { type: "string" }
                  }
                }
              },
              ideas: {
                type: "array",
                minItems: 5,
                maxItems: 10,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["title", "why_it_should_work", "target_emotion", "hook", "evergreen_type"],
                  properties: {
                    title: { type: "string" },
                    why_it_should_work: { type: "string" },
                    target_emotion: { type: "string" },
                    hook: { type: "string" },
                    evergreen_type: { type: "string", enum: ["evergreen", "trend_likely", "hybrid"] }
                  }
                }
              }
            }
          },
          strict: true
        }
      },
      max_output_tokens: 1400
    });

    lastAiResult = parsed;
    aiSummaryEl.innerHTML = [
      `<strong>Mode:</strong> ${aiMode === "evergreen_only" ? "Evergreen Only" : "Mixed"}`,
      `<strong>Strategy:</strong> ${parsed.strategy_summary || "N/A"}`,
      `<strong>Pillars:</strong> ${(parsed.content_pillars || []).join(" | ") || "N/A"}`,
      `<strong>Ideas:</strong> ${(parsed.ideas || []).length}`
    ].join("<br>");
    aiOutputEl.textContent = JSON.stringify(parsed, null, 2);
    aiCsvBtn.hidden = false;
    activateTab("aiPanel");
    setStatus("AI ideas ready.");
  } catch (error) {
    aiSummaryEl.innerHTML = "<strong>AI Analysis Error</strong>";
    aiOutputEl.textContent = String(error.message || error);
    activateTab("aiPanel");
    setStatus("AI analysis failed.");
  }
}

async function optimizeTitleVariants() {
  if (!lastAiResult?.ideas?.length) {
    setStatus("Generate AI ideas first.");
    return;
  }

  const stored = await chrome.storage.local.get(OPENAI_API_STORAGE_KEY);
  const openaiKey = (stored?.[OPENAI_API_STORAGE_KEY] || "").trim();
  if (!openaiKey) {
    setStatus("OpenAI key missing.");
    return;
  }

  const index = Math.max(1, Number(ideaIndexInput.value || 1));
  const baseIdea = lastAiResult.ideas[index - 1];
  if (!baseIdea) {
    setStatus("Idea index out of range.");
    return;
  }

  const style = titleStyleSelect.value || "curiosity";
  setStatus("Generating title variants...");

  try {
    const parsed = await callOpenAiJson(openaiKey, {
      model: "gpt-4.1-mini",
      input: [
        {
          role: "system",
          content: "You are a YouTube title optimizer. Return JSON only. Keep titles high CTR and non-clickbait." 
        },
        {
          role: "user",
          content: [
            `Base idea title: ${baseIdea.title}`,
            `Style: ${style}`,
            "Generate exactly 10 improved title variants.",
            "Each variant must include: title and angle."
          ].join("\n")
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: "title_variants",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["base_title", "style", "variants"],
            properties: {
              base_title: { type: "string" },
              style: { type: "string" },
              variants: {
                type: "array",
                minItems: 10,
                maxItems: 10,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["title", "angle"],
                  properties: {
                    title: { type: "string" },
                    angle: { type: "string" }
                  }
                }
              }
            }
          },
          strict: true
        }
      },
      max_output_tokens: 900
    });

    lastOptimizerResult = parsed;
    optimizerOutputEl.textContent = JSON.stringify(parsed, null, 2);
    setStatus("Title variants ready.");
  } catch (error) {
    optimizerOutputEl.textContent = String(error.message || error);
    setStatus("Title optimization failed.");
  }
}

async function testYouTubeApi() {
  setStatus("Testing YouTube API key...");
  try {
    const result = await chrome.runtime.sendMessage({ type: "TEST_YT_API" });
    diagnosticsSummaryEl.innerHTML = [
      `<strong>API Key Test:</strong> ${result?.ok ? "PASS" : "FAIL"}`,
      `<strong>Status:</strong> ${result?.diagnostics?.status || "unknown"}`,
      `<strong>HTTP:</strong> ${result?.diagnostics?.httpStatus || "n/a"}`,
      `<strong>Message:</strong> ${result?.diagnostics?.message || "No message"}`
    ].join("<br>");
    diagnosticsOutputEl.textContent = JSON.stringify(result?.diagnostics || {}, null, 2);
    activateTab("diagnosticsPanel");
    setStatus(result?.ok ? "YouTube API test passed." : "YouTube API test failed.");
  } catch (error) {
    setStatus(`YouTube API test error: ${error.message || error}`);
  }
}

async function analyzeCurrentTab() {
  setStatus("Scraping page and running background analysis...");

  const tabId = await resolveTargetTabId();
  if (!tabId) {
    setStatus("No YouTube tab found. Open a YouTube channel tab first.");
    return;
  }

  try {
    const scrape = await chrome.tabs.sendMessage(tabId, { type: "SCRAPE_CHANNEL" });
    if (!scrape?.ok) {
      setStatus(scrape?.error || "Could not scrape videos.");
      return;
    }

    const recencyWindowDays = Math.max(7, Number(recencyDaysInput.value || 90));
    const benchmarkMode = benchmarkModeSelect.value || "avg2";

    const analyzed = await chrome.runtime.sendMessage({
      type: "ANALYZE_SCRAPED",
      scrapedData: scrape.data,
      options: { benchmarkMode, recencyWindowDays }
    });

    if (!analyzed?.ok) {
      setStatus(analyzed?.error || "Background analysis failed.");
      return;
    }

    lastResult = analyzed.data;
    summarize(lastResult);

    await chrome.tabs.sendMessage(tabId, { type: "APPLY_BADGES", videos: lastResult.videos });

    setStatus("Analysis complete.");
  } catch {
    setStatus("Content script not reachable. Reload YouTube tab and try again.");
  }
}

async function saveYouTubeApiKey() {
  const key = apiKeyInput.value.trim();
  await chrome.storage.local.set({ [YT_API_STORAGE_KEY]: key });
  setStatus(key ? "YouTube API key saved." : "YouTube API key cleared.");
}

async function saveOpenAiApiKey() {
  const key = openaiKeyInput.value.trim();
  await chrome.storage.local.set({ [OPENAI_API_STORAGE_KEY]: key });
  setStatus(key ? "OpenAI API key saved." : "OpenAI API key cleared.");
}

async function loadSettings() {
  const stored = await chrome.storage.local.get([
    YT_API_STORAGE_KEY,
    OPENAI_API_STORAGE_KEY,
    AI_MODE_STORAGE_KEY,
    BENCHMARK_MODE_STORAGE_KEY,
    RECENCY_DAYS_STORAGE_KEY
  ]);

  apiKeyInput.value = stored?.[YT_API_STORAGE_KEY] || "";
  openaiKeyInput.value = stored?.[OPENAI_API_STORAGE_KEY] || "";
  aiModeSelect.value = stored?.[AI_MODE_STORAGE_KEY] || "evergreen_only";
  benchmarkModeSelect.value = stored?.[BENCHMARK_MODE_STORAGE_KEY] || "avg2";
  recencyDaysInput.value = String(stored?.[RECENCY_DAYS_STORAGE_KEY] || 90);
}

analyzeBtn.addEventListener("click", analyzeCurrentTab);
aiAnalyzeBtn.addEventListener("click", generateAiIdeas);
optimizeTitleBtn.addEventListener("click", optimizeTitleVariants);

saveApiBtn.addEventListener("click", saveYouTubeApiKey);
saveOpenAiBtn.addEventListener("click", saveOpenAiApiKey);
testApiBtn.addEventListener("click", testYouTubeApi);

benchmarkModeSelect.addEventListener("change", async () => {
  await chrome.storage.local.set({ [BENCHMARK_MODE_STORAGE_KEY]: benchmarkModeSelect.value });
});

recencyDaysInput.addEventListener("change", async () => {
  const value = Math.max(7, Number(recencyDaysInput.value || 90));
  recencyDaysInput.value = String(value);
  await chrome.storage.local.set({ [RECENCY_DAYS_STORAGE_KEY]: value });
});

aiModeSelect.addEventListener("change", async () => {
  await chrome.storage.local.set({ [AI_MODE_STORAGE_KEY]: aiModeSelect.value });
});

[filterSearch, filterViralStatus, filterWhyViral, filterMinViewsPerDay, filterPublishWindowDays, filterTopicKeyword].forEach((el) => {
  el.addEventListener("input", renderVideosOutput);
  el.addEventListener("change", renderVideosOutput);
});

copyBtn.addEventListener("click", async () => {
  if (!lastResult) {
    setStatus("Run analysis first.");
    return;
  }

  try {
    await navigator.clipboard.writeText(outputEl.textContent);
    setStatus("Copied filtered JSON to clipboard.");
  } catch {
    setStatus("Unable to copy.");
  }
});

csvBtn.addEventListener("click", () => {
  if (!lastResult) return setStatus("Run analysis first.");
  const safeName = (lastResult.channelName || "channel").replace(/[^a-z0-9-_]+/gi, "_");
  downloadFile(toVideosCsv(lastResult), `${safeName}_videos_report_${Date.now()}.csv`, "text/csv;charset=utf-8;");
  setStatus("Videos CSV downloaded.");
});

commentsCsvBtn.addEventListener("click", () => {
  if (!lastResult || !lastResult.commentsInsights?.available) return setStatus("No comments insights available.");
  const safeName = (lastResult.channelName || "channel").replace(/[^a-z0-9-_]+/gi, "_");
  downloadFile(toCommentsCsv(lastResult), `${safeName}_comments_report_${Date.now()}.csv`, "text/csv;charset=utf-8;");
  setStatus("Comments CSV downloaded.");
});

aiCsvBtn.addEventListener("click", () => {
  if (!lastAiResult) return setStatus("Generate AI ideas first.");
  const safeName = (lastResult?.channelName || "channel").replace(/[^a-z0-9-_]+/gi, "_");
  downloadFile(toAiIdeasCsv(lastAiResult), `${safeName}_ai_ideas_${Date.now()}.csv`, "text/csv;charset=utf-8;");
  setStatus("AI ideas CSV downloaded.");
});

fullJsonBtn.addEventListener("click", () => {
  if (!lastResult) return setStatus("Run analysis first.");
  const safeName = (lastResult.channelName || "channel").replace(/[^a-z0-9-_]+/gi, "_");
  const full = {
    exportedAt: new Date().toISOString(),
    analysis: lastResult,
    filteredVideos,
    aiAnalysis: lastAiResult,
    titleOptimizer: lastOptimizerResult
  };
  downloadFile(JSON.stringify(full, null, 2), `${safeName}_full_analysis_${Date.now()}.json`, "application/json;charset=utf-8;");
  setStatus("Full JSON exported.");
});

[...document.querySelectorAll(".tab-btn")].forEach((btn) => {
  btn.addEventListener("click", () => activateTab(btn.dataset.tab));
});

targetTabId = parseTargetTabIdFromUrl();
loadSettings();
