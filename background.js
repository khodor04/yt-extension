const MAX_COMMENT_VIDEOS = 12;
const COMMENTS_PER_VIDEO = 10;
const YT_API_STORAGE_KEY = "youtubeApiKey";
const ANALYSIS_HISTORY_KEY = "analysisHistory";

const STOPWORDS = new Set([
  "the", "and", "for", "that", "this", "with", "you", "your", "are", "was", "were", "have", "has", "had",
  "they", "them", "their", "from", "what", "when", "where", "will", "would", "could", "should", "about",
  "into", "just", "like", "really", "very", "more", "most", "than", "then", "also", "because", "been",
  "video", "videos", "great", "good", "love", "thanks", "thank", "please", "make", "made", "want", "needs",
  "need", "help", "much", "many", "some", "only", "dont", "does", "did", "cant", "im", "its", "our", "out",
  "how", "why", "who", "his", "her", "she", "him", "all", "any", "too", "not", "but", "can", "get"
]);

const POSITIVE_WORDS = ["great", "good", "helpful", "amazing", "love", "best", "clear", "useful", "thanks", "awesome"];
const NEGATIVE_WORDS = ["bad", "confusing", "hard", "difficult", "worse", "hate", "boring", "wrong", "anxious", "stuck"];

const THEME_RULES = [
  { theme: "Mindset", words: ["mindset", "confidence", "self", "belief", "motivation", "discipline"] },
  { theme: "Relationships", words: ["friend", "friends", "family", "partner", "relationship", "people"] },
  { theme: "Emotional Health", words: ["anxiety", "depression", "stress", "lonely", "hurt", "emotional"] },
  { theme: "Productivity", words: ["habit", "routine", "focus", "work", "productive", "goal", "sleep"] },
  { theme: "Intelligence", words: ["iq", "intelligence", "smart", "genius", "psychology", "brain"] },
  { theme: "Social Skills", words: ["social", "talk", "conversation", "respect", "communication", "awkward"] }
];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function getDaysSinceDate(isoDate) {
  if (!isoDate) return null;
  const t = Date.parse(isoDate);
  if (Number.isNaN(t)) return null;
  return Math.max(1, Math.floor((Date.now() - t) / (1000 * 60 * 60 * 24)));
}

function normalizePostDate(value) {
  if (!value) return null;
  const normalized = String(value).toLowerCase();
  const rel = normalized.match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/);
  if (rel) {
    const amount = Number(rel[1]);
    const unit = rel[2];
    const msByUnit = {
      second: 1000,
      minute: 60 * 1000,
      hour: 60 * 60 * 1000,
      day: 24 * 60 * 60 * 1000,
      week: 7 * 24 * 60 * 60 * 1000,
      month: 30 * 24 * 60 * 60 * 1000,
      year: 365 * 24 * 60 * 60 * 1000
    };
    const ms = msByUnit[unit] || 0;
    if (ms > 0) return new Date(Date.now() - amount * ms).toISOString().slice(0, 10);
  }

  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

function toApiError(name, response, bodyText) {
  return { name, status: response.status, message: bodyText.slice(0, 250) };
}

function tokenize(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function inferTheme(text) {
  const lower = (text || "").toLowerCase();
  for (const rule of THEME_RULES) {
    if (rule.words.some((w) => lower.includes(w))) return rule.theme;
  }
  return "General";
}

function classifySentiment(text) {
  const lower = (text || "").toLowerCase();
  const pos = POSITIVE_WORDS.filter((w) => lower.includes(w)).length;
  const neg = NEGATIVE_WORDS.filter((w) => lower.includes(w)).length;
  if (pos > neg) return "positive";
  if (neg > pos) return "negative";
  return "neutral";
}

async function testYouTubeApiKey() {
  const stored = await chrome.storage.local.get(YT_API_STORAGE_KEY);
  const apiKey = (stored?.[YT_API_STORAGE_KEY] || "").trim();
  if (!apiKey) {
    return { ok: false, diagnostics: { keyDetected: false, status: "missing_key", message: "YouTube API key not saved." } };
  }

  const params = new URLSearchParams({ part: "snippet", regionCode: "US", maxResults: "1", key: apiKey });
  const response = await fetch(`https://www.googleapis.com/youtube/v3/videoCategories?${params.toString()}`);

  if (!response.ok) {
    const text = await response.text();
    return {
      ok: false,
      diagnostics: { keyDetected: true, status: "api_error", httpStatus: response.status, message: text.slice(0, 250) }
    };
  }

  return {
    ok: true,
    diagnostics: { keyDetected: true, status: "ok", httpStatus: response.status, message: "YouTube API key is valid for Data API requests." }
  };
}

async function fetchVideosFromApi(videoIds, apiKey, diagnostics) {
  if (!apiKey || !videoIds.length) return new Map();

  diagnostics.steps.videosApi.requested = true;
  const results = new Map();
  const chunks = chunkArray(videoIds, 50);

  for (const ids of chunks) {
    const params = new URLSearchParams({
      part: "statistics,snippet,contentDetails,status,topicDetails",
      id: ids.join(","),
      maxResults: "50",
      key: apiKey
    });

    const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${params.toString()}`);
    if (!response.ok) {
      diagnostics.steps.videosApi.failedBatches += 1;
      diagnostics.errors.push(toApiError("videos.list", response, await response.text()));
      continue;
    }

    diagnostics.steps.videosApi.successBatches += 1;
    diagnostics.steps.videosApi.success = true;
    const payload = await response.json();

    for (const item of payload.items || []) {
      const stats = item.statistics || {};
      const snippet = item.snippet || {};
      const contentDetails = item.contentDetails || {};
      const status = item.status || {};
      const topics = item.topicDetails || {};

      results.set(item.id, {
        viewCount: Number(stats.viewCount || 0),
        likeCount: Number(stats.likeCount || 0),
        commentCount: Number(stats.commentCount || 0),
        publishedAt: snippet.publishedAt || null,
        channelId: snippet.channelId || null,
        channelTitle: snippet.channelTitle || null,
        categoryId: snippet.categoryId || null,
        tagsCount: Array.isArray(snippet.tags) ? snippet.tags.length : 0,
        duration: contentDetails.duration || null,
        definition: contentDetails.definition || null,
        caption: contentDetails.caption || null,
        privacyStatus: status.privacyStatus || null,
        licensedContent: Boolean(status.licensedContent),
        madeForKids: Boolean(status.madeForKids),
        topicCategories: Array.isArray(topics.topicCategories) ? topics.topicCategories : []
      });
    }
  }

  return results;
}

async function fetchChannelFromApi(channelId, apiKey, diagnostics) {
  if (!apiKey || !channelId) return null;

  diagnostics.steps.channelApi.requested = true;
  const params = new URLSearchParams({ part: "statistics,snippet", id: channelId, key: apiKey });
  const response = await fetch(`https://www.googleapis.com/youtube/v3/channels?${params.toString()}`);

  if (!response.ok) {
    diagnostics.errors.push(toApiError("channels.list", response, await response.text()));
    return null;
  }

  diagnostics.steps.channelApi.success = true;
  const payload = await response.json();
  const item = (payload.items || [])[0];
  if (!item) return null;

  return {
    channelName: item?.snippet?.title || null,
    subscriberCount: Number(item?.statistics?.subscriberCount || 0),
    totalChannelViews: Number(item?.statistics?.viewCount || 0),
    totalChannelVideos: Number(item?.statistics?.videoCount || 0)
  };
}

async function fetchCommentsForVideo(videoId, apiKey, diagnostics) {
  const params = new URLSearchParams({
    part: "snippet",
    videoId,
    maxResults: String(COMMENTS_PER_VIDEO),
    order: "relevance",
    textFormat: "plainText",
    key: apiKey
  });

  diagnostics.steps.commentsApi.requested = true;
  const response = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?${params.toString()}`);

  if (!response.ok) {
    diagnostics.errors.push(toApiError("commentThreads.list", response, await response.text()));
    return [];
  }

  diagnostics.steps.commentsApi.success = true;
  const payload = await response.json();
  return (payload.items || []).map((item) => {
    const top = item?.snippet?.topLevelComment?.snippet || {};
    return {
      commentText: top.textDisplay || "",
      author: top.authorDisplayName || "",
      commentLikeCount: Number(top.likeCount || 0),
      publishedAt: top.publishedAt || null
    };
  });
}

function pickCommentTargetVideos(videos) {
  const viral = videos.filter((v) => v.viralStatus === "Viral");
  const nonViral = videos.filter((v) => v.viralStatus !== "Viral");
  return [...viral, ...nonViral].slice(0, MAX_COMMENT_VIDEOS);
}

function extractTopKeywords(comments, topN = 20) {
  const counts = new Map();
  for (const c of comments) {
    for (const word of tokenize(c.commentText)) counts.set(word, (counts.get(word) || 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN)
    .map(([keyword, count]) => ({ keyword, count }));
}

function buildCommentIntelligence(comments) {
  const themes = new Map();
  const painPointRegex = /(struggle|hard|difficult|stuck|problem|anxious|depressed|lonely|confused|overwhelmed|can't|cannot)/i;
  const questionRegex = /\?/;

  for (const c of comments) {
    const theme = inferTheme(c.commentText);
    if (!themes.has(theme)) {
      themes.set(theme, {
        theme,
        count: 0,
        sentiment: { positive: 0, negative: 0, neutral: 0 },
        keywordCounts: new Map(),
        painPoints: [],
        questions: []
      });
    }

    const bucket = themes.get(theme);
    bucket.count += 1;

    const sentiment = classifySentiment(c.commentText);
    bucket.sentiment[sentiment] += 1;

    for (const w of tokenize(c.commentText)) {
      bucket.keywordCounts.set(w, (bucket.keywordCounts.get(w) || 0) + 1);
    }

    if (painPointRegex.test(c.commentText) && bucket.painPoints.length < 10) {
      bucket.painPoints.push(c.commentText);
    }

    if (questionRegex.test(c.commentText) && bucket.questions.length < 10) {
      bucket.questions.push(c.commentText);
    }
  }

  return [...themes.values()]
    .sort((a, b) => b.count - a.count)
    .map((t) => ({
      theme: t.theme,
      count: t.count,
      sentiment: t.sentiment,
      topKeywords: [...t.keywordCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, c]) => ({ keyword: k, count: c })),
      painPoints: t.painPoints,
      questions: t.questions
    }));
}

function computeBenchmark(videos, mode, recencyWindowDays) {
  const views = videos.map((v) => v.views).filter((v) => Number.isFinite(v) && v > 0);
  if (!views.length) return 0;

  if (mode === "p75") return percentile(views, 75);
  if (mode === "p90") return percentile(views, 90);

  if (mode === "recency_weighted") {
    const halfLife = Math.max(30, recencyWindowDays || 90);
    let weightedSum = 0;
    let totalWeight = 0;

    for (const video of videos) {
      const days = getDaysSinceDate(video.postDate);
      const age = Number.isFinite(days) ? days : 365;
      const weight = Math.exp(-Math.log(2) * (age / halfLife));
      weightedSum += (video.views || 0) * weight;
      totalWeight += weight;
    }

    return (totalWeight ? weightedSum / totalWeight : 0) * 2;
  }

  return (views.reduce((sum, v) => sum + v, 0) / views.length) * 2;
}

function enrichDerivedMetrics(videos) {
  for (const video of videos) {
    const days = getDaysSinceDate(video.postDate);
    video.viewsPerDay = days ? Math.round(video.views / days) : null;
    if (video.views > 0 && (video.likeCount != null || video.commentCount != null)) {
      const likes = Number(video.likeCount || 0);
      const comments = Number(video.commentCount || 0);
      video.engagementRatePercent = Number((((likes + comments) / video.views) * 100).toFixed(2));
    } else {
      video.engagementRatePercent = null;
    }
  }
}

function computeEvergreenScores(videos, globalKeywords, velocityMedian) {
  const keywordMax = Math.max(1, ...globalKeywords.values());

  for (const video of videos) {
    const days = getDaysSinceDate(video.postDate) || 1;
    const vpd = Number(video.viewsPerDay || 0);

    const ageFactor = clamp(days / 365, 0, 1);
    const velocityFactor = clamp(vpd / Math.max(1, velocityMedian), 0, 2) / 2;
    const decayComponent = clamp((ageFactor * 0.5 + velocityFactor * 0.5), 0, 1);

    const titleTokens = tokenize(video.title);
    const keywordStability = titleTokens.length
      ? titleTokens.reduce((sum, token) => sum + ((globalKeywords.get(token) || 0) / keywordMax), 0) / titleTokens.length
      : 0;

    const commentRatePerK = video.views > 0 ? ((Number(video.commentCount || 0) / video.views) * 1000) : 0;
    const commentsPersistence = clamp((commentRatePerK / 3) * 0.7 + ageFactor * 0.3, 0, 1);

    const score = Math.round((decayComponent * 0.4 + keywordStability * 0.3 + commentsPersistence * 0.3) * 100);
    video.evergreenScore = score;
    video.evergreenBreakdown = {
      decaySlopeComponent: Number((decayComponent * 100).toFixed(1)),
      keywordStabilityComponent: Number((keywordStability * 100).toFixed(1)),
      commentsPersistenceComponent: Number((commentsPersistence * 100).toFixed(1))
    };
  }
}

async function fetchCommentsInsights(videos, apiKey, diagnostics) {
  if (!apiKey) {
    return {
      available: false,
      sampledVideoCount: 0,
      totalComments: 0,
      comments: [],
      topKeywords: [],
      themes: [],
      painPoints: [],
      questions: []
    };
  }

  const targets = pickCommentTargetVideos(videos);
  const all = [];

  for (const video of targets) {
    const comments = await fetchCommentsForVideo(video.videoId, apiKey, diagnostics);
    for (const comment of comments) all.push({ videoId: video.videoId, videoTitle: video.title, ...comment });
  }

  const topKeywords = extractTopKeywords(all);
  const themes = buildCommentIntelligence(all);

  const painPoints = themes.flatMap((t) => t.painPoints.map((p) => ({ theme: t.theme, text: p }))).slice(0, 25);
  const questions = themes.flatMap((t) => t.questions.map((q) => ({ theme: t.theme, text: q }))).slice(0, 25);

  return {
    available: all.length > 0,
    sampledVideoCount: targets.length,
    totalComments: all.length,
    comments: all,
    topKeywords,
    themes,
    painPoints,
    questions
  };
}

async function saveHistoryAndCompare(result) {
  const stored = await chrome.storage.local.get(ANALYSIS_HISTORY_KEY);
  const history = Array.isArray(stored?.[ANALYSIS_HISTORY_KEY]) ? stored[ANALYSIS_HISTORY_KEY] : [];

  const snapshot = {
    id: `${Date.now()}`,
    timestamp: new Date().toISOString(),
    channelName: result.channelName || "Unknown",
    benchmarkMode: result.benchmarkMode,
    benchmarkViews: result.benchmarkViews,
    recencyWindowDays: result.recencyWindowDays,
    totalVideos: result.totals.totalVideos,
    viralRate: result.totals.totalVideos ? Number(((result.totals.viralByBenchmark / result.totals.totalVideos) * 100).toFixed(2)) : 0,
    velocityViralRate: result.totals.totalVideos ? Number(((result.totals.viralByVelocity / result.totals.totalVideos) * 100).toFixed(2)) : 0,
    topKeywords: (result.commentsInsights?.topKeywords || []).slice(0, 10).map((k) => k.keyword),
    avgEvergreenScore: result.videos.length
      ? Number((result.videos.reduce((sum, v) => sum + (v.evergreenScore || 0), 0) / result.videos.length).toFixed(2))
      : 0
  };

  const sameChannel = history.filter((h) => h.channelName === snapshot.channelName);
  const previous = sameChannel.length ? sameChannel[sameChannel.length - 1] : null;

  let comparison = null;
  if (previous) {
    const prevSet = new Set(previous.topKeywords || []);
    const curSet = new Set(snapshot.topKeywords || []);
    const union = new Set([...prevSet, ...curSet]);
    const intersection = [...curSet].filter((k) => prevSet.has(k));
    const topicShift = union.size ? Number((((1 - intersection.length / union.size) * 100)).toFixed(2)) : 0;

    comparison = {
      previousTimestamp: previous.timestamp,
      viralRateDelta: Number((snapshot.viralRate - previous.viralRate).toFixed(2)),
      velocityViralRateDelta: Number((snapshot.velocityViralRate - previous.velocityViralRate).toFixed(2)),
      benchmarkDriftPercent: previous.benchmarkViews
        ? Number((((snapshot.benchmarkViews - previous.benchmarkViews) / previous.benchmarkViews) * 100).toFixed(2))
        : 0,
      avgEvergreenScoreDelta: Number((snapshot.avgEvergreenScore - previous.avgEvergreenScore).toFixed(2)),
      topicShiftPercent: topicShift
    };
  }

  history.push(snapshot);
  const trimmed = history.slice(-120);
  await chrome.storage.local.set({ [ANALYSIS_HISTORY_KEY]: trimmed });

  return { comparison, recentSnapshots: trimmed.filter((h) => h.channelName === snapshot.channelName).slice(-10) };
}

async function analyzeScrapedData(scrapedData, options) {
  const videos = (scrapedData?.videos || []).map((v) => ({
    ...v,
    postDate: normalizePostDate(v.postDate),
    likeCount: null,
    commentCount: null,
    duration: null,
    definition: null,
    caption: null,
    privacyStatus: null,
    madeForKids: null,
    licensedContent: null,
    categoryId: null,
    tagsCount: null,
    topicCategories: []
  }));

  if (!videos.length) return { ok: false, error: "No videos to analyze." };

  const benchmarkMode = options?.benchmarkMode || "avg2";
  const recencyWindowDays = Math.max(7, Number(options?.recencyWindowDays || 90));

  const diagnostics = {
    keyDetected: false,
    apiRequested: false,
    apiUsed: false,
    benchmarkMode,
    recencyWindowDays,
    steps: {
      videosApi: { requested: false, success: false, successBatches: 0, failedBatches: 0 },
      channelApi: { requested: false, success: false },
      commentsApi: { requested: false, success: false }
    },
    errors: []
  };

  let channelName = scrapedData.channelName || null;
  let subscriberCount = scrapedData.subscriberCount || null;
  let channelApiInfo = null;

  const stored = await chrome.storage.local.get(YT_API_STORAGE_KEY);
  const apiKey = (stored?.[YT_API_STORAGE_KEY] || "").trim();
  diagnostics.keyDetected = Boolean(apiKey);
  diagnostics.apiRequested = Boolean(apiKey);

  if (apiKey) {
    const videoIds = videos.map((v) => v.videoId).filter(Boolean);
    const byApi = await fetchVideosFromApi(videoIds, apiKey, diagnostics);

    let channelId = null;
    for (const video of videos) {
      const extra = byApi.get(video.videoId);
      if (!extra) continue;

      if (Number.isFinite(extra.viewCount) && extra.viewCount > 0) video.views = Math.round(extra.viewCount);
      if (extra.publishedAt) video.postDate = extra.publishedAt.slice(0, 10);
      if (!channelName && extra.channelTitle) channelName = extra.channelTitle;
      if (!channelId && extra.channelId) channelId = extra.channelId;

      video.likeCount = Number.isFinite(extra.likeCount) ? extra.likeCount : null;
      video.commentCount = Number.isFinite(extra.commentCount) ? extra.commentCount : null;
      video.duration = extra.duration;
      video.definition = extra.definition;
      video.caption = extra.caption;
      video.privacyStatus = extra.privacyStatus;
      video.madeForKids = extra.madeForKids;
      video.licensedContent = extra.licensedContent;
      video.categoryId = extra.categoryId;
      video.tagsCount = extra.tagsCount;
      video.topicCategories = extra.topicCategories;
    }

    if (channelId) {
      channelApiInfo = await fetchChannelFromApi(channelId, apiKey, diagnostics);
      if (channelApiInfo) {
        if (!channelName && channelApiInfo.channelName) channelName = channelApiInfo.channelName;
        if (!subscriberCount && channelApiInfo.subscriberCount > 0) subscriberCount = channelApiInfo.subscriberCount;
      }
    }
  }

  enrichDerivedMetrics(videos);

  const benchmarkViews = computeBenchmark(videos, benchmarkMode, recencyWindowDays);
  const recentViewsPerDay = videos
    .filter((v) => {
      const days = getDaysSinceDate(v.postDate);
      return Number.isFinite(days) && days <= recencyWindowDays && Number.isFinite(v.viewsPerDay);
    })
    .map((v) => v.viewsPerDay);

  const velocityMedian = recentViewsPerDay.length ? median(recentViewsPerDay) : 0;
  const velocityThreshold = velocityMedian > 0 ? velocityMedian * 1.75 : 0;

  let viralBySubs = 0;
  let viralByBenchmark = 0;
  let viralByVelocity = 0;

  const enriched = videos.map((video) => {
    const isViralBySubsRule = subscriberCount ? video.views >= subscriberCount * 5 : false;
    const isViralByBenchmarkRule = video.views >= benchmarkViews;
    const isViralByVelocityRule = velocityThreshold > 0 && Number.isFinite(video.viewsPerDay) && video.viewsPerDay >= velocityThreshold;

    if (isViralBySubsRule) viralBySubs += 1;
    if (isViralByBenchmarkRule) viralByBenchmark += 1;
    if (isViralByVelocityRule) viralByVelocity += 1;

    const reasons = [];
    if (isViralBySubsRule) reasons.push("subs_rule");
    if (isViralByBenchmarkRule) reasons.push("benchmark_rule");
    if (isViralByVelocityRule) reasons.push("velocity_rule");

    return {
      ...video,
      why_viral: reasons.length ? reasons.join("+") : "none",
      viralStatus: reasons.length ? "Viral" : "Not Viral",
      isViralBySubsRule,
      isViralByBenchmarkRule,
      isViralByVelocityRule
    };
  });

  const commentsInsights = await fetchCommentsInsights(enriched, apiKey, diagnostics);
  const globalKeywords = new Map();

  for (const v of enriched) {
    for (const t of tokenize(v.title)) globalKeywords.set(t, (globalKeywords.get(t) || 0) + 1);
  }
  for (const k of commentsInsights.topKeywords || []) globalKeywords.set(k.keyword, (globalKeywords.get(k.keyword) || 0) + k.count);

  computeEvergreenScores(enriched, globalKeywords, Math.max(1, velocityMedian));

  enriched.sort((a, b) => b.views - a.views);
  diagnostics.apiUsed = diagnostics.steps.videosApi.success || diagnostics.steps.channelApi.success || diagnostics.steps.commentsApi.success;

  const resultData = {
    channelName,
    subscriberCount,
    benchmarkViews,
    benchmarkMode,
    recencyWindowDays,
    velocityMedianViewsPerDay: Math.round(velocityMedian || 0),
    velocityThresholdViewsPerDay: Math.round(velocityThreshold || 0),
    apiUsed: diagnostics.apiUsed,
    channelApiInfo,
    diagnostics,
    totals: {
      totalVideos: enriched.length,
      viralBySubs,
      viralByBenchmark,
      viralByVelocity
    },
    commentsInsights,
    videos: enriched
  };

  const history = await saveHistoryAndCompare(resultData);
  resultData.history = history;

  return { ok: true, data: resultData };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "ANALYZE_SCRAPED") {
    analyzeScrapedData(msg.scrapedData, msg.options || {})
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Background analysis failed." }));
    return true;
  }

  if (msg?.type === "TEST_YT_API") {
    testYouTubeApiKey()
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, diagnostics: { keyDetected: false, status: "exception", message: error.message || "Unknown error" } }));
    return true;
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  if (!tab.url || !tab.url.startsWith("https://www.youtube.com/")) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_ANALYZER_PANEL" });
  } catch {
    // content script may not be ready yet on fresh loads
  }
});
