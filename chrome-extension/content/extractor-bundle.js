/**
 * CopyAll AI - Content Script Bundle (Self-Contained)
 * Handles: YouTube Deep Extraction (with Transcript Auto-Opener),
 * 𝕏 (Twitter) GraphQL + Virtual-DOM Harvester (with Full Multimedia, Video Transcripts & List Comments),
 * AI Chat Migrator, and Smart Web Article Extraction.
 */

(function () {
  if (window.__COPYALL_AI_LOADED__) {
    return;
  }
  window.__COPYALL_AI_LOADED__ = true;

  // Guarantee MAIN-world page-bridge is loaded
  if (!document.documentElement.getAttribute('data-copyall-bridge')) {
    try {
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL('content/page-bridge.js');
      script.onload = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
    } catch (e) {}
  }

  // ==========================================
  // WebVTT (.vtt) Subtitle Parser Helper
  // ==========================================
  function parseVttToText(vttRaw, includeTimestamps = false) {
    if (!vttRaw || typeof vttRaw !== 'string') return '';
    const lines = vttRaw.split(/\r?\n/);
    const parsedLines = [];
    let currentTimestamp = '';
    let lastLineText = '';

    const timestampRegex = /(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})\s+-->\s+(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})/;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('WEBVTT') || line.startsWith('NOTE') || line.startsWith('STYLE')) {
        continue;
      }

      const match = line.match(timestampRegex);
      if (match) {
        const min = match[2];
        const sec = match[3];
        currentTimestamp = `[${min}:${sec}]`;
        continue;
      }

      const cleanText = line.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (!cleanText || cleanText === lastLineText) {
        continue;
      }

      lastLineText = cleanText;
      if (includeTimestamps && currentTimestamp) {
        parsedLines.push(`${currentTimestamp} ${cleanText}`);
      } else {
        parsedLines.push(cleanText);
      }
    }

    return parsedLines.join(includeTimestamps ? '\n' : ' ');
  }

  // Read dump from MAIN-world page-bridge
  function getStoreDumpTweets() {
    const dumpEl = document.getElementById('copyall-x-store-dump');
    if (!dumpEl || !dumpEl.textContent) return [];
    try {
      return JSON.parse(dumpEl.textContent);
    } catch (e) {
      return [];
    }
  }

  // ==========================================
  // X (Twitter) Auto-Scroll Harvester Engine
  // ==========================================
  class XHarvester {
    constructor() {
      this.collected = new Map();
      this.isHarvesting = false;
      this.intervalId = null;
      this.observer = null;
      this.hudEl = null;
      this.targetCount = Infinity;
    }

    getStatus() {
      return {
        isHarvesting: this.isHarvesting,
        count: this.collected.size,
        targetCount: this.targetCount === Infinity ? 'unlimited' : this.targetCount
      };
    }

    start(targetCount = Infinity) {
      if (this.isHarvesting) return;
      this.isHarvesting = true;
      this.targetCount = targetCount;

      this.createOrUpdateHUD();
      this.harvestVisible();

      this.observer = new MutationObserver(() => {
        this.harvestVisible();
      });
      this.observer.observe(document.body, { childList: true, subtree: true });

      this.intervalId = setInterval(() => {
        if (!this.isHarvesting) return;
        this.harvestVisible();

        if (this.collected.size >= this.targetCount) {
          this.stop();
          return;
        }

        window.scrollBy({
          top: window.innerHeight * 0.85,
          behavior: 'smooth'
        });
      }, 950);
    }

    pause() {
      this.isHarvesting = false;
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this.createOrUpdateHUD();
    }

    stop() {
      this.pause();
    }

    clear() {
      this.pause();
      this.collected.clear();
      this.removeHUD();
    }

    harvestVisible() {
      try {
        window.postMessage({ action: 'COPYALL_INSPECT_X_TWEETS' }, '*');
      } catch (e) {}

      // 1. Incorporate any tweets captured via GraphQL in MAIN-world dump
      const dumped = getStoreDumpTweets();
      if (Array.isArray(dumped)) {
        dumped.forEach(t => {
          if (t && t.id && !this.collected.has(t.id)) {
            this.collected.set(t.id, t);
          }
        });
      }

      // 2. Parse all articles currently in DOM
      const articles = document.querySelectorAll('article[data-testid="tweet"]');
      articles.forEach((art) => {
        try {
          const tweet = this.parseTweet(art);
          if (tweet && tweet.id) {
            // If already present, merge rich fields
            if (this.collected.has(tweet.id)) {
              const existing = this.collected.get(tweet.id);
              this.collected.set(tweet.id, { ...existing, ...tweet });
            } else {
              this.collected.set(tweet.id, tweet);
            }
          }
        } catch (e) {}
      });

      this.createOrUpdateHUD();
    }

    parseTweet(el) {
      const timeEl = el.querySelector('time');
      const timeParentLink = timeEl ? timeEl.closest('a') : null;
      const permalink = timeParentLink ? timeParentLink.href : '';
      const statusMatch = permalink.match(/\/status\/(\d+)/);

      const userEl = el.querySelector('[data-testid="User-Name"]');
      let authorName = '';
      let handle = '';
      if (userEl) {
        const textParts = userEl.innerText.split('\n').filter(Boolean);
        authorName = textParts[0] || '';
        handle = textParts.find((p) => p.startsWith('@')) || '';
      }

      // Check for MAIN-world React Fiber / GraphQL metadata on article
      let fiberMeta = null;
      const metaAttr = el.getAttribute('data-copyall-x-meta');
      if (metaAttr) {
        try {
          fiberMeta = JSON.parse(metaAttr);
        } catch (e) {}
      }

      // Full text extraction
      const tweetTextEl = el.querySelector('[data-testid="tweetText"]');
      let text = '';
      if (fiberMeta && fiberMeta.text) {
        text = fiberMeta.text;
      } else if (tweetTextEl) {
        const clone = tweetTextEl.cloneNode(true);
        clone.querySelectorAll('img[alt]').forEach((img) => {
          img.replaceWith(img.getAttribute('alt') || '');
        });
        text = clone.innerText.trim();
      }

      // Quoted tweet check
      let quotedText = '';
      let quotedAuthor = '';
      const quoteContainer = el.querySelector('div[role="link"] [data-testid="tweetText"]');
      if (quoteContainer && quoteContainer !== tweetTextEl) {
        quotedText = quoteContainer.innerText.trim();
        const quoteUser = quoteContainer.closest('div[role="link"]')?.querySelector('[data-testid="User-Name"]');
        if (quoteUser) quotedAuthor = quoteUser.innerText.split('\n')[0] || '';
      }

      // Metrics
      const getMetric = (testId) => {
        const btn = el.querySelector(`[data-testid="${testId}"]`);
        if (!btn) return '0';
        const aria = btn.getAttribute('aria-label') || '';
        const match = aria.match(/(\d[\d,.]*)/);
        return match ? match[1] : btn.innerText.trim() || '0';
      };

      const metrics = fiberMeta?.metrics || {
        replies: getMetric('reply'),
        retweets: getMetric('retweet'),
        likes: getMetric('like'),
        views: ''
      };
      const viewEl = el.querySelector('a[href*="/analytics"]');
      if (viewEl && !metrics.views) {
        metrics.views = viewEl.innerText.trim();
      }

      // Multimedia Extraction from DOM & Fiber
      const media = fiberMeta?.media ? [...fiberMeta.media] : [];

      // Photos from DOM
      const photos = el.querySelectorAll('[data-testid="tweetPhoto"] img');
      photos.forEach(img => {
        const src = img.src;
        if (src && !media.some(m => m.url === src)) {
          media.push({
            type: 'photo',
            url: src,
            altText: img.alt || ''
          });
        }
      });

      // Video & GIF from DOM
      const videoEl = el.querySelector('video');
      const hasVideo = !!el.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"], video');
      let videoTranscript = fiberMeta?.videoTranscript || '';
      let mp4Url = fiberMeta?.mp4Url || '';

      if (hasVideo && !media.some(m => m.type === 'video' || m.type === 'gif')) {
        const poster = videoEl ? videoEl.poster : '';
        media.push({
          type: 'video',
          mp4Url,
          posterUrl: poster,
          durationSec: 0,
          altText: ''
        });
      }

      // Video Transcripts / Subtitles
      if (!videoTranscript && videoEl && videoEl.textTracks) {
        for (let i = 0; i < videoEl.textTracks.length; i++) {
          const track = videoEl.textTracks[i];
          if (track.cues && track.cues.length > 0) {
            videoTranscript = Array.from(track.cues).map(c => c.text).filter(Boolean).join(' ');
            break;
          }
        }
      }

      // Link Preview Cards from DOM
      let card = fiberMeta?.card || null;
      if (!card) {
        const cardWrapper = el.querySelector('[data-testid="card.wrapper"]');
        if (cardWrapper) {
          const cardLink = cardWrapper.querySelector('a[href]')?.href || '';
          const cardTitle = cardWrapper.querySelector('[data-testid="card.layoutLarge.detail"] div, [data-testid="card.layoutSmall.detail"] div')?.innerText || '';
          const cardDomain = cardWrapper.querySelector('span[class*="css-"]')?.innerText || '';
          const cardImg = cardWrapper.querySelector('img')?.src || '';
          if (cardTitle || cardLink) {
            card = { title: cardTitle, domain: cardDomain, url: cardLink, imageUrl: cardImg };
          }
        }
      }

      // Polls from DOM
      let poll = fiberMeta?.poll || null;
      if (!poll) {
        const pollContainer = el.querySelector('[data-testid="cardPoll"]');
        if (pollContainer) {
          const options = Array.from(pollContainer.querySelectorAll('div[role="button"], span'))
            .map(s => s.innerText.trim())
            .filter(Boolean);
          if (options.length > 0) {
            poll = { choices: options.map(o => ({ label: o, count: '' })) };
          }
        }
      }

      const timestamp = timeEl ? timeEl.getAttribute('datetime') : (fiberMeta?.timestamp || '');
      const displayTime = timeEl ? timeEl.innerText.trim() : '';

      const id = statusMatch ? statusMatch[1] : (fiberMeta?.id || permalink || `${handle}_${timestamp}_${text.slice(0, 30)}`);

      return {
        id,
        permalink,
        authorName,
        handle,
        timestamp,
        displayTime,
        text,
        quotedText,
        quotedAuthor,
        metrics,
        media,
        card,
        poll,
        videoTranscript,
        mp4Url,
        replies: fiberMeta?.replies || []
      };
    }

    createOrUpdateHUD() {
      let hud = document.getElementById('copyall-x-hud');
      if (!hud) {
        hud = document.createElement('div');
        hud.id = 'copyall-x-hud';
        hud.style.cssText = `
          position: fixed;
          bottom: 24px;
          right: 24px;
          z-index: 999999;
          background: rgba(11, 15, 25, 0.94);
          color: #F8FAFC;
          border: 1px solid rgba(56, 189, 248, 0.4);
          backdrop-filter: blur(12px);
          padding: 10px 16px;
          border-radius: 9999px;
          box-shadow: 0 10px 30px rgba(0,0,0,0.5), 0 0 15px rgba(56, 189, 248, 0.3);
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 13px;
          font-weight: 500;
          display: flex;
          align-items: center;
          gap: 12px;
          user-select: none;
        `;
        document.body.appendChild(hud);
      }

      const statusDot = this.isHarvesting
        ? '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#10B981; box-shadow:0 0 8px #10B981;"></span>'
        : '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#F59E0B;"></span>';

      hud.innerHTML = `
        ${statusDot}
        <span><strong>CopyAll:</strong> ${this.collected.size} posts</span>
        <button id="copyall-hud-toggle" style="background:#1E293B; border:1px solid #334155; color:#38BDF8; border-radius:6px; padding:3px 8px; cursor:pointer; font-size:12px; font-weight:600;">
          ${this.isHarvesting ? 'Pause' : 'Resume'}
        </button>
        <button id="copyall-hud-stop" style="background:#38BDF8; border:none; color:#0B0F19; border-radius:6px; padding:3px 8px; cursor:pointer; font-size:12px; font-weight:700;">
          Done
        </button>
      `;

      const toggleBtn = hud.querySelector('#copyall-hud-toggle');
      if (toggleBtn) {
        toggleBtn.onclick = () => {
          if (this.isHarvesting) this.pause();
          else this.start(this.targetCount);
        };
      }
      const stopBtn = hud.querySelector('#copyall-hud-stop');
      if (stopBtn) {
        stopBtn.onclick = () => {
          this.pause();
        };
      }
    }

    removeHUD() {
      const hud = document.getElementById('copyall-x-hud');
      if (hud) hud.remove();
    }
  }

  window.__COPYALL_X_HARVESTER__ = new XHarvester();

  // ==========================================
  // Extractor Routing & Helpers
  // ==========================================

  function detectPageType() {
    const host = location.hostname.toLowerCase();
    if (host.includes('youtube.com')) return 'youtube';
    if (host.includes('twitter.com') || host.includes('x.com')) return 'x';
    if (
      host.includes('venice.ai') ||
      host.includes('chatgpt.com') ||
      host.includes('openai.com') ||
      host.includes('claude.ai') ||
      host.includes('gemini.google.com') ||
      host.includes('deepseek.com') ||
      host.includes('perplexity.ai')
    ) {
      return 'aichat';
    }
    return 'article';
  }

  function extractJsonFromScript(text, marker) {
    const idx = text.indexOf(marker);
    if (idx === -1) return null;
    const startIdx = text.indexOf('{', idx);
    if (startIdx === -1) return null;

    let depth = 0;
    let inString = false;
    let escape = false;

    for (let i = startIdx; i < text.length; i++) {
      const char = text[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (char === '\\') {
        escape = true;
        continue;
      }
      if (char === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (char === '{') depth++;
        else if (char === '}') {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(text.slice(startIdx, i + 1));
            } catch (e) {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  // ==========================================
  // 1. YouTube Deep Extractor with Transcript Auto-Opener
  // ==========================================
  async function autoOpenAndExtractYouTubeTranscript(options) {
    function getDomSegments() {
      const segs = document.querySelectorAll(
        'ytd-transcript-segment-renderer, transcript-segment-view-model, .ytwTranscriptSegmentViewModelHost'
      );
      if (segs.length === 0) return null;

      const lines = [];
      segs.forEach((seg) => {
        const time =
          seg.querySelector('.segment-timestamp, .ytwTranscriptSegmentViewModelTimestamp')?.innerText?.trim() || '';
        const text =
          seg.querySelector('.segment-text, .ytwTranscriptSegmentViewModelText, span[role="text"]')?.innerText?.trim() ||
          '';
        if (text) {
          lines.push(options.ytTimestamps && time ? `[${time}] ${text}` : text);
        }
      });
      return lines.length > 0 ? lines.join(options.ytTimestamps ? '\n' : ' ') : null;
    }

    const initial = getDomSegments();
    if (initial) return initial;

    try {
      window.postMessage({ action: 'COPYALL_YT_OPEN_TRANSCRIPT' }, '*');
    } catch (e) {}

    const expandButtons = document.querySelectorAll(
      'tp-yt-paper-button#expand, #description-inline-expander #expand, ytd-text-inline-expander #expand, button#expand'
    );
    expandButtons.forEach((btn) => {
      try {
        if (btn && btn.offsetParent !== null) btn.click();
      } catch (e) {}
    });

    const transcriptSelectors = [
      'ytd-video-description-transcript-section-renderer button',
      'ytd-video-description-transcript-section-renderer yt-button-shape button',
      'button[aria-label*="transcript" i]',
      'button[aria-label*="ტრანსკრიპტ" i]',
      'button[aria-label*="расшиფrovk" i]'
    ];

    for (const sel of transcriptSelectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) {
        try {
          btn.click();
          break;
        } catch (e) {}
      }
    }

    for (let i = 0; i < 28; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const domText = getDomSegments();
      if (domText) return domText;
    }

    return null;
  }

  async function extractYouTube(options) {
    const url = new URL(location.href);
    const videoId = url.searchParams.get('v');

    let playerResponse = null;
    let initialData = null;

    if (window.ytInitialPlayerResponse) playerResponse = window.ytInitialPlayerResponse;
    if (window.ytInitialData) initialData = window.ytInitialData;

    if (!playerResponse) {
      for (const script of document.scripts) {
        const text = script.textContent || '';
        if (!playerResponse && text.includes('ytInitialPlayerResponse')) {
          playerResponse = extractJsonFromScript(text, 'ytInitialPlayerResponse');
        }
        if (!initialData && text.includes('ytInitialData')) {
          initialData = extractJsonFromScript(text, 'ytInitialData');
        }
        if (playerResponse && initialData) break;
      }
    }

    const title =
      playerResponse?.videoDetails?.title ||
      document.querySelector('h1.ytd-watch-metadata, h1.title')?.innerText?.trim() ||
      document.title.replace(' - YouTube', '');

    const channel =
      playerResponse?.videoDetails?.author ||
      document.querySelector('#owner #channel-name a, #upload-info #channel-name a')?.innerText?.trim() ||
      '';

    const viewCount =
      playerResponse?.videoDetails?.viewCount ||
      document.querySelector('#info-container #count, ytd-video-view-count-renderer')?.innerText?.trim() ||
      '';

    const lengthSeconds = playerResponse?.videoDetails?.lengthSeconds;
    const duration = lengthSeconds
      ? `${Math.floor(lengthSeconds / 60)}:${String(lengthSeconds % 60).padStart(2, '0')}`
      : '';

    const description =
      playerResponse?.videoDetails?.shortDescription ||
      document.querySelector('#description-inline-expander, #description')?.innerText?.trim() ||
      '';

    let transcriptText = '';
    if (options.ytTranscript) {
      transcriptText = await autoOpenAndExtractYouTubeTranscript(options);

      if (!transcriptText) {
        const captionTracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        if (captionTracks.length > 0) {
          try {
            let selectedTrack =
              captionTracks.find((t) => t.languageCode === 'ka') ||
              captionTracks.find((t) => t.languageCode === 'en') ||
              captionTracks[0];

            if (selectedTrack && selectedTrack.baseUrl) {
              const tResp = await fetch(selectedTrack.baseUrl + '&fmt=json3');
              const tData = await tResp.json();
              if (tData && tData.events) {
                const lines = [];
                for (const event of tData.events) {
                  if (!event.segs) continue;
                  const segText = event.segs.map((s) => s.utf8).join('').replace(/\n/g, ' ').trim();
                  if (!segText) continue;
                  lines.push(segText);
                }
                transcriptText = lines.join(options.ytTimestamps ? '\n' : ' ');
              }
            }
          } catch (err) {}
        }
      }
    }

    let comments = [];
    if (options.ytComments) {
      let commentNodes = document.querySelectorAll('ytd-comment-thread-renderer');
      if (commentNodes.length === 0) {
        const commentsSection = document.querySelector('ytd-comments#comments, #comments');
        if (commentsSection) {
          const originalScroll = window.scrollY;
          commentsSection.scrollIntoView({ behavior: 'auto' });
          await new Promise((r) => setTimeout(r, 1500));
          commentNodes = document.querySelectorAll('ytd-comment-thread-renderer');
          window.scrollTo({ top: originalScroll, behavior: 'auto' });
        }
      }

      const maxCount = options.ytMaxComments || 50;
      commentNodes.forEach((node, idx) => {
        if (idx >= maxCount) return;
        const author = node.querySelector('#author-text')?.innerText?.trim() || 'Anonymous';
        const publishedTime = node.querySelector('#published-time-text a')?.innerText?.trim() || '';
        const content = node.querySelector('#content-text')?.innerText?.trim() || '';
        const likes = node.querySelector('#vote-count-middle')?.innerText?.trim() || '0';
        if (content) comments.push({ author, publishedTime, content, likes });
      });
    }

    const sections = [];
    sections.push(`## 🎬 YouTube Video: ${title}`);
    sections.push(`- **Channel:** ${channel}`);
    sections.push(`- **URL:** ${location.href}`);
    if (duration) sections.push(`- **Duration:** ${duration}`);
    if (viewCount) sections.push(`- **Views:** ${viewCount}`);

    if (options.ytDescription && description) {
      sections.push(`\n### 📝 Video Description\n${description}`);
    }

    if (options.ytTranscript) {
      sections.push(`\n### 📜 Full Transcript\n${transcriptText || '*(No transcript available)*'}`);
    }

    if (options.ytComments && comments.length > 0) {
      sections.push(`\n### 💬 Comments (${comments.length} extracted)`);
      comments.forEach((c) => {
        sections.push(`- **${c.author}** (${c.publishedTime}, 👍 ${c.likes}):\n  ${c.content.replace(/\n/g, '\n  ')}`);
      });
    }

    return {
      type: 'youtube',
      title,
      url: location.href,
      metadata: { channel, duration, viewCount, commentsCount: comments.length },
      content: sections.join('\n')
    };
  }

  // ==========================================
  // 2. 𝕏 (Twitter) Extractor (Auto-Scroll Sweep + Full Media & Comments)
  // ==========================================
  async function extractX(options) {
    const harvester = window.__COPYALL_X_HARVESTER__;
    const targetCount = options.xTargetCount || 50;

    // 1. Trigger initial sync
    harvester.harvestVisible();

    // 2. Smart Auto-Scroll Sweep if fewer posts than target
    if (options.xAutoScrollOnExtract !== false && harvester.collected.size < targetCount) {
      let lastScrollY = window.scrollY;
      let unchangedSteps = 0;
      const startTime = Date.now();

      while (harvester.collected.size < targetCount && unchangedSteps < 3 && Date.now() - startTime < 16000) {
        window.scrollBy({ top: window.innerHeight * 0.9, behavior: 'smooth' });
        await new Promise((r) => setTimeout(r, 650));
        harvester.harvestVisible();

        if (window.scrollY === lastScrollY) {
          unchangedSteps++;
        } else {
          unchangedSteps = 0;
          lastScrollY = window.scrollY;
        }
      }
    }

    // 3. Final synchronization pass
    try {
      window.postMessage({ action: 'COPYALL_SYNC_X_STORE' }, '*');
      await new Promise((r) => setTimeout(r, 300));
    } catch (e) {}
    harvester.harvestVisible();

    let tweets = Array.from(harvester.collected.values());

    // 4. Fetch Comments for Posts in List/Feed if requested
    if (options.xFetchListComments !== false && tweets.length > 0) {
      const tweetsNeedingComments = tweets
        .filter((t) => t.metrics && (t.metrics.replies > 0 || parseInt(t.metrics.replies, 10) > 0))
        .map((t) => t.id)
        .slice(0, 15);

      if (tweetsNeedingComments.length > 0) {
        try {
          window.postMessage({ action: 'COPYALL_FETCH_COMMENTS', tweetIds: tweetsNeedingComments }, '*');
          await new Promise((r) => setTimeout(r, 3000));
          harvester.harvestVisible();
          tweets = Array.from(harvester.collected.values());
        } catch (e) {}
      }
    }

    const title = document.title || '𝕏 Feed / List';
    const isList = location.href.includes('/i/lists/');
    const focalMatch = location.pathname.match(/\/status\/(\d+)/);
    const focalTweetId = focalMatch ? focalMatch[1] : null;
    const isSinglePost = Boolean(focalTweetId);

    // Reusable formatter for individual tweet body (metrics, text, media, cards, polls, quote)
    function formatTweetBody(t, { isReply = false } = {}) {
      const bLines = [];

      // Metrics
      if (t.metrics) {
        const m = t.metrics;
        const metaParts = [];
        if (m.replies) metaParts.push(`💬 ${m.replies} Replies`);
        if (m.retweets) metaParts.push(`🔁 ${m.retweets} Retweets`);
        if (m.likes) metaParts.push(`❤️ ${m.likes} Likes`);
        if (m.bookmarks) metaParts.push(`🔖 ${m.bookmarks} Bookmarks`);
        if (m.views) metaParts.push(`👁️ ${m.views} Views`);
        if (metaParts.length > 0) {
          bLines.push(`*Metrics: ${metaParts.join(' | ')}*`);
        }
      }

      // Main Text
      if (t.text) {
        bLines.push(`\n${t.text}`);
      }

      // 🖼️ Multimedia & Attachments
      const media = t.media || [];
      if (media.length > 0) {
        bLines.push(`\n#### 🖼️ Multimedia & Attachments (${media.length}):`);
        media.forEach((m, mIdx) => {
          if (m.type === 'photo') {
            bLines.push(`- **Photo ${mIdx + 1}:** ${m.url} ${m.altText ? `*(Alt: ${m.altText})*` : ''}`);
          } else if (m.type === 'video' || m.type === 'gif') {
            bLines.push(`- **${m.type === 'gif' ? 'GIF' : 'Video'}:** ${m.mp4Url ? `[Direct Stream](${m.mp4Url})` : 'Video included'}`);
            if (m.durationSec) bLines.push(`  - *Duration:* ${m.durationSec}s`);
            if (m.posterUrl) bLines.push(`  - *Poster:* ${m.posterUrl}`);
          }
        });
      }

      // 🎬 Video Spoken Transcript
      if (t.videoTranscript) {
        bLines.push(`\n🎬 **Video Transcript / Subtitles:**\n${t.videoTranscript}`);
      }

      // 🔗 Link Preview Card
      if (t.card) {
        bLines.push(`\n🔗 **Link Preview Card:** [${t.card.title || 'Link'}](${t.card.url || '#'}) ${t.card.domain ? `— *${t.card.domain}*` : ''}`);
        if (t.card.description) bLines.push(`> ${t.card.description}`);
      }

      // 📊 Poll
      if (t.poll && t.poll.choices) {
        bLines.push(`\n📊 **Poll Options:**`);
        t.poll.choices.forEach((c) => {
          bLines.push(`- ${c.label} ${c.count ? `(${c.count} votes)` : ''}`);
        });
      }

      // 💬 Quoted Tweet
      if (t.quotedTweet) {
        const q = t.quotedTweet;
        bLines.push(`\n> **💬 Quoted Post by ${q.authorName} (${q.handle}):**`);
        bLines.push(`> ${q.text.replace(/\n/g, '\n> ')}`);
        if (q.media && q.media.length > 0) {
          q.media.forEach((qm) => {
            bLines.push(`> - *Quoted Media:* ${qm.url || qm.mp4Url}`);
          });
        }
      } else if (t.quotedText) {
        bLines.push(`\n> **💬 Quoted Post ${t.quotedAuthor ? `by ${t.quotedAuthor}` : ''}:**\n> ${t.quotedText.replace(/\n/g, '\n> ')}`);
      }

      return bLines.join('\n');
    }

    const lines = [];

    // Empty fallback
    if (tweets.length === 0) {
      lines.push(`## 𝕏: ${title}`);
      lines.push(`- **URL:** ${location.href}`);
      lines.push(`\n*(No posts could be extracted from this page. If the page is still loading, please wait and try again.)*`);
      return {
        type: 'x',
        title,
        url: location.href,
        metadata: { tweetCount: 0, isList, isThread: isSinglePost },
        content: lines.join('\n')
      };
    }

    // ==========================================================
    // Mode A: Single Post & Discussion Thread (/status/<id>)
    // ==========================================================
    if (isSinglePost) {
      const mainTweet = tweets.find(
        (t) => t.id === focalTweetId || (t.permalink && t.permalink.includes(`/status/${focalTweetId}`))
      ) || tweets[0];

      // Deduplicate replies from GraphQL and visible DOM
      const repliesMap = new Map();
      if (mainTweet && Array.isArray(mainTweet.replies)) {
        mainTweet.replies.forEach((rep) => {
          const key = rep.id || `${rep.handle || ''}_${(rep.text || '').slice(0, 40)}`;
          repliesMap.set(key, rep);
        });
      }

      tweets.forEach((t) => {
        if (t.id === mainTweet.id || (t.permalink && mainTweet.permalink && t.permalink === mainTweet.permalink)) {
          return;
        }
        const key = t.id || `${t.handle || ''}_${(t.text || '').slice(0, 40)}`;
        if (repliesMap.has(key)) {
          const existing = repliesMap.get(key);
          repliesMap.set(key, { ...existing, ...t });
        } else {
          repliesMap.set(key, t);
        }
      });

      const discussionReplies = Array.from(repliesMap.values());

      lines.push(`## 𝕏 Post & Discussion Thread: ${title}`);
      lines.push(`- **URL:** ${location.href}`);
      lines.push(`- **Mode:** Single Post & Discussion View`);
      lines.push(`- **Author:** ${mainTweet.authorName || 'Author'} (${mainTweet.handle || ''})`);
      lines.push(`- **Total Discussion Comments Extracted:** ${discussionReplies.length}`);
      lines.push('---');

      // 🎯 MAIN POST Section
      lines.push(`\n### 🎯 MAIN POST by ${mainTweet.authorName || 'Author'} (${mainTweet.handle || ''})`);
      if (mainTweet.displayTime || mainTweet.timestamp) {
        lines.push(`*Time: ${mainTweet.displayTime || mainTweet.timestamp}* | [Link](${mainTweet.permalink || location.href})`);
      }
      const mainContent = formatTweetBody(mainTweet, { isReply: false });
      if (mainContent) lines.push(mainContent);

      lines.push('\n---');

      // 💬 DISCUSSION & REPLIES Section
      if (discussionReplies.length > 0) {
        lines.push(`\n### 💬 DISCUSSION & REPLIES (${discussionReplies.length} comments extracted)\n`);
        discussionReplies.forEach((rep, rIdx) => {
          lines.push(`#### 💬 Reply #${rIdx + 1} by ${rep.authorName || 'User'} (${rep.handle || ''})`);
          if (rep.displayTime || rep.timestamp) {
            lines.push(`*Time: ${rep.displayTime || rep.timestamp}* ${rep.permalink ? `| [Link](${rep.permalink})` : ''}`);
          }
          const repContent = formatTweetBody(rep, { isReply: true });
          if (repContent) lines.push(repContent);
          lines.push('\n---');
        });
      } else {
        lines.push(`\n### 💬 DISCUSSION & REPLIES: No comments or replies found.`);
      }

      return {
        type: 'x',
        title,
        url: location.href,
        metadata: {
          tweetCount: 1,
          replyCount: discussionReplies.length,
          isList: false,
          isThread: true,
          focalTweetId
        },
        content: lines.join('\n')
      };
    }

    // ==========================================================
    // Mode B: Timeline / List Feed / Search Results
    // ==========================================================
    lines.push(`## 𝕏 ${isList ? 'List Feed' : 'Timeline'}: ${title}`);
    lines.push(`- **URL:** ${location.href}`);
    lines.push(`- **Total Posts Extracted:** ${tweets.length}`);
    lines.push('---');

    tweets.forEach((t, i) => {
      lines.push(`\n### 📌 Post #${i + 1} by ${t.authorName || 'Author'} (${t.handle || ''})`);
      if (t.displayTime || t.timestamp) {
        lines.push(`*Time: ${t.displayTime || t.timestamp}* | [Link](${t.permalink || location.href})`);
      }

      const bodyContent = formatTweetBody(t, { isReply: false });
      if (bodyContent) lines.push(bodyContent);

      // Attached comments from xFetchListComments
      const replies = t.replies || [];
      if (replies.length > 0) {
        lines.push(`\n#### 💬 Comments & Replies (${replies.length}):`);
        replies.forEach((rep, rIdx) => {
          lines.push(`${rIdx + 1}. **${rep.authorName || 'User'}** (${rep.handle || ''}) ${rep.timestamp ? `*${rep.timestamp}*` : ''}:`);
          lines.push(`   ${(rep.text || '').replace(/\n/g, '\n   ')}`);
          if (rep.media && rep.media.length > 0) {
            rep.media.forEach((rm) => {
              lines.push(`   - *Attachment:* ${rm.url || rm.mp4Url}`);
            });
          }
        });
      }

      lines.push('\n---');
    });

    return {
      type: 'x',
      title,
      url: location.href,
      metadata: { tweetCount: tweets.length, isList, isThread: false },
      content: lines.join('\n')
    };
  }

  // ==========================================
  // 3. AI Chat Session Migrator
  // ==========================================
  function extractAIChat(options) {
    const host = location.hostname.toLowerCase();
    const turns = [];

    if (host.includes('venice.ai')) {
      const messages = document.querySelectorAll('[data-testid="message"], .chat-message, div[class*="message_"]');
      messages.forEach((msg) => {
        const isUser = msg.querySelector('[data-testid="user-avatar"]') || msg.className.includes('user');
        const role = isUser ? 'USER' : 'ASSISTANT';
        const text = msg.innerText.trim();
        if (text) turns.push({ role, text });
      });
    }

    if (host.includes('chatgpt.com') || host.includes('openai.com')) {
      const articles = document.querySelectorAll('article');
      articles.forEach((art) => {
        const role = art.querySelector('[data-message-author-role="user"]') ? 'USER' : 'ASSISTANT';
        const text = art.innerText.trim();
        if (text) turns.push({ role, text });
      });
    }

    if (host.includes('claude.ai')) {
      const msgs = document.querySelectorAll('.font-user-message, .font-claude-message, [data-testid="user-message"]');
      msgs.forEach((m) => {
        const role = m.classList.contains('font-user-message') || m.getAttribute('data-testid') === 'user-message' ? 'USER' : 'ASSISTANT';
        const text = m.innerText.trim();
        if (text) turns.push({ role, text });
      });
    }

    if (host.includes('gemini.google.com')) {
      const userQueries = document.querySelectorAll('user-query');
      const modelResponses = document.querySelectorAll('model-response');
      const maxLen = Math.max(userQueries.length, modelResponses.length);
      for (let i = 0; i < maxLen; i++) {
        if (userQueries[i]) turns.push({ role: 'USER', text: userQueries[i].innerText.trim() });
        if (modelResponses[i]) turns.push({ role: 'ASSISTANT', text: modelResponses[i].innerText.trim() });
      }
    }

    if (turns.length === 0) {
      return extractArticle(options);
    }

    const title = document.title || 'AI Chat Session';
    const lines = [];
    lines.push(`## 🤖 AI Conversation Session: ${title}`);
    lines.push(`- **Platform:** ${host}`);
    lines.push(`- **URL:** ${location.href}`);
    lines.push(`- **Total Turns:** ${turns.length}`);
    lines.push('\n---\n');

    turns.forEach((turn, idx) => {
      const icon = turn.role === 'USER' ? '👤' : '🤖';
      lines.push(`### ${icon} ${turn.role} (Turn ${idx + 1})\n`);
      lines.push(turn.text);
      lines.push('\n');
    });

    return {
      type: 'aichat',
      title,
      url: location.href,
      metadata: { turnsCount: turns.length, platform: host },
      content: lines.join('\n')
    };
  }

  // ==========================================
  // 4. Smart Web & Article Extractor (HTML -> Markdown)
  // ==========================================
  function extractArticle(options) {
    const title = document.title || '';
    const selectedText = window.getSelection() ? window.getSelection().toString().trim() : '';

    let root = document.querySelector('main, article, [role="main"]') || document.body;
    const clone = root.cloneNode(true);

    if (options.cleanNoise) {
      const noiseSelectors = [
        'script', 'style', 'noscript', 'iframe', 'svg', 'canvas',
        'nav', 'footer', 'header', 'aside',
        '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
        '.cookie-banner', '.ads', '.advertisement', '[aria-hidden="true"]',
        '#cookie-notice', '.popup', '.modal'
      ];
      noiseSelectors.forEach((sel) => {
        clone.querySelectorAll(sel).forEach((el) => el.remove());
      });
    }

    function nodeToMarkdown(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent.replace(/\s+/g, ' ');
      if (node.nodeType !== Node.ELEMENT_NODE) return '';

      const tag = node.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        return `\n\n${'#'.repeat(parseInt(tag[1], 10))} ${node.textContent.trim()}\n\n`;
      }
      if (tag === 'p') return `\n\n${Array.from(node.childNodes).map(nodeToMarkdown).join('').trim()}\n\n`;
      if (tag === 'br') return '\n';
      if (tag === 'hr') return '\n\n---\n\n';

      if (tag === 'pre') {
        const codeEl = node.querySelector('code');
        const lang = codeEl ? codeEl.className.match(/language-(\w+)/)?.[1] || '' : '';
        return `\n\n\`\`\`${lang}\n${(codeEl || node).textContent.trim()}\n\`\`\`\n\n`;
      }
      if (tag === 'code') return `\`${node.textContent}\``;
      if (tag === 'blockquote') return `\n\n> ${Array.from(node.childNodes).map(nodeToMarkdown).join('').trim().replace(/\n/g, '\n> ')}\n\n`;

      if (tag === 'ul') {
        return `\n\n${Array.from(node.children).filter(c => c.tagName.toLowerCase() === 'li').map(li => `- ${Array.from(li.childNodes).map(nodeToMarkdown).join('').trim()}`).join('\n')}\n\n`;
      }
      if (tag === 'ol') {
        return `\n\n${Array.from(node.children).filter(c => c.tagName.toLowerCase() === 'li').map((li, idx) => `${idx + 1}. ${Array.from(li.childNodes).map(nodeToMarkdown).join('').trim()}`).join('\n')}\n\n`;
      }
      if (tag === 'table' && options.includeTables) {
        try {
          const rows = Array.from(node.querySelectorAll('tr'));
          if (rows.length === 0) return '';
          const mdRows = [];
          rows.forEach((tr, rIdx) => {
            const cells = Array.from(tr.querySelectorAll('th, td')).map(c => c.textContent.trim().replace(/\|/g, '\\|'));
            if (cells.length > 0) {
              mdRows.push(`| ${cells.join(' | ')} |`);
              if (rIdx === 0) mdRows.push(`| ${cells.map(() => '---').join(' | ')} |`);
            }
          });
          return `\n\n${mdRows.join('\n')}\n\n`;
        } catch (e) {
          return '';
        }
      }
      if (tag === 'a' && options.includeLinks) {
        const href = node.getAttribute('href');
        const text = node.textContent.trim();
        if (href && text && !href.startsWith('javascript:')) {
          try {
            return ` [${text}](${new URL(href, location.href).href}) `;
          } catch (e) {
            return ` [${text}](${href}) `;
          }
        }
        return text;
      }
      if (tag === 'strong' || tag === 'b') return `**${node.textContent.trim()}**`;
      if (tag === 'em' || tag === 'i') return `*${node.textContent.trim()}*`;
      return Array.from(node.childNodes).map(nodeToMarkdown).join('');
    }

    let markdown = nodeToMarkdown(clone).replace(/\n{3,}/g, '\n\n').trim();
    const sections = [];
    sections.push(`## 📄 ${title}`);
    sections.push(`- **URL:** ${location.href}`);
    if (selectedText) sections.push(`\n### 📌 Highlighted / Selected Text on Page\n> ${selectedText.replace(/\n/g, '\n> ')}`);
    sections.push(`\n### 📖 Page Content\n${markdown}`);

    return {
      type: 'article',
      title,
      url: location.href,
      metadata: { selectedTextLength: selectedText.length },
      content: sections.join('\n')
    };
  }

  // ==========================================
  // Chrome Runtime Message Listener
  // ==========================================
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    const { action, options } = request || {};

    if (action === 'PING_STATUS') {
      const pageType = detectPageType();
      sendResponse({
        success: true,
        pageType,
        title: document.title,
        url: location.href,
        harvester: pageType === 'x' ? window.__COPYALL_X_HARVESTER__.getStatus() : null
      });
      return true;
    }

    if (action === 'YT_OPEN_TRANSCRIPT_ONLY') {
      (async () => {
        try {
          const transcript = await autoOpenAndExtractYouTubeTranscript({ ytTimestamps: false });
          sendResponse({ success: true, hasTranscript: !!transcript });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
      })();
      return true;
    }

    if (action === 'X_HARVEST_START') {
      window.__COPYALL_X_HARVESTER__.start(options?.targetCount || Infinity);
      sendResponse({ success: true, status: window.__COPYALL_X_HARVESTER__.getStatus() });
      return true;
    }

    if (action === 'X_HARVEST_PAUSE') {
      window.__COPYALL_X_HARVESTER__.pause();
      sendResponse({ success: true, status: window.__COPYALL_X_HARVESTER__.getStatus() });
      return true;
    }

    if (action === 'X_HARVEST_STOP') {
      window.__COPYALL_X_HARVESTER__.stop();
      sendResponse({ success: true, status: window.__COPYALL_X_HARVESTER__.getStatus() });
      return true;
    }

    if (action === 'X_HARVEST_CLEAR') {
      window.__COPYALL_X_HARVESTER__.clear();
      sendResponse({ success: true, status: window.__COPYALL_X_HARVESTER__.getStatus() });
      return true;
    }

    if (action === 'EXTRACT_TAB') {
      (async () => {
        try {
          const pageType = detectPageType();
          const mergedOptions = Object.assign(
            {
              cleanNoise: true,
              includeLinks: true,
              includeTables: true,
              ytTranscript: true,
              ytTimestamps: false,
              ytDescription: true,
              ytComments: true,
              ytMaxComments: 50,
              xIncludeMetrics: true,
              xIncludeReplies: true,
              xAutoScrollOnExtract: true,
              xTargetCount: 50,
              xFetchListComments: true
            },
            options
          );

          let result;
          if (pageType === 'youtube') {
            result = await extractYouTube(mergedOptions);
          } else if (pageType === 'x') {
            result = await extractX(mergedOptions);
          } else if (pageType === 'aichat') {
            result = extractAIChat(mergedOptions);
          } else {
            result = extractArticle(mergedOptions);
          }

          sendResponse({ success: true, data: result });
        } catch (error) {
          sendResponse({ success: false, error: error.message || String(error) });
        }
      })();
      return true;
    }

    return false;
  });
})();
