# YouTube Channel Viral Analyzer (Chrome Extension)

A Chrome extension that analyzes YouTube channel videos, estimates viral performance, and provides optional AI content ideation.

## Features

- In-page right sidebar on YouTube (toggle via extension icon).
- Collects channel video data from the channel `Videos` page.
- Viral detection with multiple rules:
  - Subscriber rule: `views >= 5 x subscribers`
  - Benchmark rule (selectable): `avg x 2`, `p75`, `p90`, `recency weighted x 2`
  - Velocity rule: compares `views/day` against channel recency threshold
- Per-video metrics:
  - title, views, post date
  - views/day
  - like count, comment count (when API available)
  - engagement rate
  - evergreen score (0-100) with components
- On-page badges (`Viral` / `Not Viral`) on video cards.
- YouTube API key test button with diagnostics.
- Comment intelligence:
  - top keywords
  - theme clustering
  - pain points
  - question extraction
  - sentiment split per theme
- History snapshots:
  - stores runs locally with timestamp
  - compares against previous run (viral-rate delta, benchmark drift, topic shift)
- Optional OpenAI integration:
  - AI video ideas from channel performance + comment trends
  - title optimization mode (10 variants in selected style)
- Export options:
  - videos CSV
  - comments CSV
  - AI ideas CSV
  - full JSON export

## Requirements

- Google Chrome (Manifest V3 support).
- Optional:
  - YouTube Data API key
  - OpenAI API key

## Installation (Unpacked)

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.

## How To Use

1. Open a YouTube channel and go to the **Videos** tab.
2. Click the extension icon.
3. The analyzer sidebar opens on the page.
4. (Optional) Enter keys and click save:
   - YouTube API key
   - OpenAI API key
5. Choose benchmark mode and recency days.
6. Click **Analyze Channel**.
7. Review:
   - summary cards
   - results list
   - diagnostics tab
   - AI tab (if OpenAI key is set)

## Benchmark Modes

- `Average x 2`: baseline channel benchmark.
- `75th percentile`: marks top quartile style performance.
- `90th percentile`: marks top-decile style performance.
- `Recency weighted x 2`: weights newer videos more heavily.

## API Key Notes

- Keys are stored locally using `chrome.storage.local`.
- No keys are hardcoded in source.
- Users must provide their own keys.
- See `SECURITY.md` for details and best practices.

## Permissions

- `https://www.youtube.com/*`: scrape channel video cards and render UI/badges.
- `https://www.googleapis.com/*`: YouTube Data API calls.
- `https://api.openai.com/*`: OpenAI responses API calls.
- `storage`: save local settings, keys, and history snapshots.

## Known Limitations

- YouTube DOM changes can affect scraping selectors.
- Comment availability depends on video/comment settings.
- API quota/restrictions can limit enrichment.
- Client-side key usage is convenient but less secure than backend proxy architecture.

## Project Files

- `manifest.json`: extension manifest.
- `content.js`: in-page sidebar UI, scraping, badge rendering.
- `background.js`: API analysis, diagnostics, history snapshots.
- `popup.*`: legacy popup files retained in repo.
- `SECURITY.md`: security/key handling guidance.

