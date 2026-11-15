/**
 * CopyAll AI - Content Script Bundle
 * Handles: YouTube Deep Extraction (with SPA-safe playerData & Transcript Auto-Opener),
 * 𝕏 (Twitter) GraphQL + Virtual-DOM Harvester (Multimedia, VTT Subtitles & Comments),
 * AI Chat Migrator (with Markdown Code Block Preservation), and Smart Web Article Extraction.
 */

(function () {
  if (window.__COPYALL_AI_LOADED__) {
    return;
  }
  window.__COPYALL_AI_LOADED__ = true;

  const api = typeof browser !== 'undefined' ? browser : chrome;
  const utils = globalThis.__COPYALL_UTILS__ || {};
  const {
    parseVttToText = (raw) => raw || '',
    formatTimestampMs = () => '',
    domToMarkdown = (el) => el?.innerText?.trim() || '',
    buildXExtractionResult
  } = utils;

  // ==========================================
  // Bridge Promise Communication Helper
  // ==========================================
  function sendBridgeCommand(requestAction, doneAction, payload = {}, timeoutMs = 4000) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          window.removeEventListener('message', onMsg);
          resolve(null);
        }
      }, timeoutMs);

      function onMsg(event) {
        if (event.source !== window) return;
        if (!event.data || event.data.action !== doneAction) return;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          resolve(event.data);
        }
      }

      window.addEventListener('message', onMsg);
      try {
        window.postMessage({ action: requestAction, ...payload }, '*');
      } catch (e) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          resolve(null);
        }
      }
    });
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
  function mergeTweetData(existing, incoming) {
    if (!existing) return incoming;
    if (!incoming) return existing;

    // Prefer longer/non-empty GraphQL text over truncated DOM text
    const text =
      incoming.text && (!existing.text || incoming.text.length >= existing.text.length)
        ? incoming.text
        : existing.text || incoming.text || '';

    // Prefer numeric GraphQL metrics when available
    const mergedMetrics = { ...(existing.metrics || {}) };
    if (incoming.metrics) {
      for (const [k, v] of Object.entries(incoming.metrics)) {
        const existingIsNum = typeof mergedMetrics[k] === 'number' && mergedMetrics[k] > 0;
        const incomingIsNum = typeof v === 'number';
        if (incomingIsNum || (!existingIsNum && v)) {
          mergedMetrics[k] = v;
        }
      }
    }

    return {
      ...existing,
      ...incoming,
      text,
      metrics: mergedMetrics,
      media:
        incoming.media && incoming.media.length >= (existing.media?.length || 0)
          ? incoming.media
          : existing.media || [],
      card: incoming.card || existing.card || null,
      poll: incoming.poll || existing.poll || null,
      quotedTweet: incoming.quotedTweet || existing.quotedTweet || null,
      videoTranscript: incoming.videoTranscript || existing.videoTranscript || '',
      replies:
        incoming.replies && incoming.replies.length >= (existing.replies?.length || 0)
          ? incoming.replies
          : existing.replies || [],
      _fromDom: Boolean(existing._fromDom || incoming._fromDom)
    };
  }

  class XHarvester {
    constructor() {
      this.currentRoute = `${location.pathname}${location.search}`;
      this.collected = new Map();
      this.isHarvesting = false;
      this.intervalId = null;
      this.observer = null;
      this.harvestTimer = null;
      this.targetCount = Infinity;
      this.lastHudState = '';
    }

    ensureCurrentRoute() {
      const nowRoute = `${location.pathname}${location.search}`;
      if (nowRoute !== this.currentRoute) {
        this.currentRoute = nowRoute;
        this.collected.clear();
      }
    }

    getStatus() {
      this.ensureCurrentRoute();
      return {
        isHarvesting: this.isHarvesting,
        count: this.collected.size,
        targetCount: this.targetCount === Infinity ? 'unlimited' : this.targetCount
      };
    }

    start(targetCount = Infinity) {
      this.ensureCurrentRoute();
      if (this.isHarvesting) return;
      this.isHarvesting = true;
      this.targetCount = targetCount;

      this.createOrUpdateHUD();
      this.harvestVisible();

      const observeRoot = document.querySelector('main') || document.body;
      this.observer = new MutationObserver((mutations) => {
        // Ignore mutations triggered by our own HUD or store dump
        const hasExternalMutation = mutations.some((m) => {
          const target = m.target;
          if (!target || !target.closest) return true;
          return !target.closest('#copyall-x-hud') && target.id !== 'copyall-x-store-dump';
        });
        if (!hasExternalMutation) return;

        if (!this.harvestTimer) {
          this.harvestTimer = setTimeout(() => {
            this.harvestTimer = null;
            if (this.isHarvesting) this.harvestVisible();
          }, 180);
        }
      });
      this.observer.observe(observeRoot, { childList: true, subtree: true });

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
      if (this.harvestTimer) {
        clearTimeout(this.harvestTimer);
        this.harvestTimer = null;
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

    harvestVisible({ syncBridge = true } = {}) {
      this.ensureCurrentRoute();

      if (syncBridge) {
        try {
          window.postMessage({ action: 'COPYALL_INSPECT_X_TWEETS' }, '*');
        } catch (e) {}
      }

      // 1. Incorporate & update tweets captured via GraphQL in MAIN-world dump
      const dumped = getStoreDumpTweets();
      if (Array.isArray(dumped)) {
        dumped.forEach((t) => {
          if (t && t.id) {
            const merged = mergeTweetData(this.collected.get(t.id), t);
            this.collected.set(t.id, merged);
          }
        });
      }

      // 2. Parse all articles currently in DOM
      const articles = document.querySelectorAll('article[data-testid="tweet"]');
      articles.forEach((art) => {
        try {
          const tweet = this.parseTweet(art);
          if (tweet && tweet.id) {
            tweet._fromDom = true;
            const merged = mergeTweetData(this.collected.get(tweet.id), tweet);
            this.collected.set(tweet.id, merged);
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

      let fiberMeta = null;
      const metaAttr = el.getAttribute('data-copyall-x-meta');
      if (metaAttr) {
        try {
          fiberMeta = JSON.parse(metaAttr);
        } catch (e) {}
      }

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

      let quotedText = '';
      let quotedAuthor = '';
      const quoteContainer = el.querySelector('div[role="link"] [data-testid="tweetText"]');
      if (quoteContainer && quoteContainer !== tweetTextEl) {
        quotedText = quoteContainer.innerText.trim();
        const quoteUser = quoteContainer.closest('div[role="link"]')?.querySelector('[data-testid="User-Name"]');
        if (quoteUser) quotedAuthor = quoteUser.innerText.split('\n')[0] || '';
      }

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

      const media = fiberMeta?.media ? [...fiberMeta.media] : [];
      const photos = el.querySelectorAll('[data-testid="tweetPhoto"] img');
      photos.forEach((img) => {
        const src = img.src;
        if (src && !media.some((m) => m.url === src)) {
          media.push({
            type: 'photo',
            url: src,
            altText: img.alt || ''
          });
        }
      });

      const videoEl = el.querySelector('video');
      const hasVideo = !!el.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"], video');
      let videoTranscript = fiberMeta?.videoTranscript || '';
      const mp4Url = fiberMeta?.mp4Url || '';

      if (hasVideo && !media.some((m) => m.type === 'video' || m.type === 'gif')) {
        const poster = videoEl ? videoEl.poster : '';
        media.push({
          type: 'video',
          mp4Url,
          posterUrl: poster,
          durationSec: 0,
          altText: ''
        });
      }

      if (!videoTranscript && videoEl && videoEl.textTracks) {
        for (let i = 0; i < videoEl.textTracks.length; i++) {
          const track = videoEl.textTracks[i];
          if (track.cues && track.cues.length > 0) {
            videoTranscript = Array.from(track.cues)
              .map((c) => c.text)
              .filter(Boolean)
              .join(' ');
            break;
          }
        }
      }

      let card = fiberMeta?.card || null;
      if (!card) {
        const cardWrapper = el.querySelector('[data-testid="card.wrapper"]');
        if (cardWrapper) {
          const cardLink = cardWrapper.querySelector('a[href]')?.href || '';
          const cardTitle =
            cardWrapper.querySelector('[data-testid="card.layoutLarge.detail"] div, [data-testid="card.layoutSmall.detail"] div')
              ?.innerText || '';
          const cardDomain = cardWrapper.querySelector('span[class*="css-"]')?.innerText || '';
          const cardImg = cardWrapper.querySelector('img')?.src || '';
          if (cardTitle || cardLink) {
            card = { title: cardTitle, domain: cardDomain, url: cardLink, imageUrl: cardImg };
          }
        }
      }

      let poll = fiberMeta?.poll || null;
      if (!poll) {
        const pollContainer = el.querySelector('[data-testid="cardPoll"]');
        if (pollContainer) {
          const options = Array.from(pollContainer.querySelectorAll('div[role="button"], span'))
            .map((s) => s.innerText.trim())
            .filter(Boolean);
          if (options.length > 0) {
            poll = { choices: options.map((o) => ({ label: o, count: '' })) };
          }
        }
      }

      const timestamp = timeEl ? timeEl.getAttribute('datetime') : (fiberMeta?.timestamp || '');
      const displayTime = timeEl ? timeEl.innerText.trim() : '';

      const id = statusMatch
        ? statusMatch[1]
        : fiberMeta?.id || permalink || `${handle}_${timestamp}_${text.slice(0, 30)}`;

      return {
        id,
        conversationId: fiberMeta?.conversationId || id,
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
      const hudState = `${this.isHarvesting}:${this.collected.size}`;
      let hud = document.getElementById('copyall-x-hud');
      if (hud && hudState === this.lastHudState) {
        return;
      }
      this.lastHudState = hudState;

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

        const dot = document.createElement('span');
        dot.id = 'copyall-hud-dot';
        dot.style.cssText = 'display:inline-block; width:8px; height:8px; border-radius:50%;';

        const label = document.createElement('span');
        const strong = document.createElement('strong');
        strong.textContent = 'CopyAll: ';
        const countSpan = document.createElement('span');
        countSpan.id = 'copyall-hud-count';
        label.append(strong, countSpan);

        const toggleBtn = document.createElement('button');
        toggleBtn.id = 'copyall-hud-toggle';
        toggleBtn.style.cssText =
          'background:#1E293B; border:1px solid #334155; color:#38BDF8; border-radius:6px; padding:3px 8px; cursor:pointer; font-size:12px; font-weight:600;';
        toggleBtn.addEventListener('click', () => {
          if (this.isHarvesting) this.pause();
          else this.start(this.targetCount);
        });

        const stopBtn = document.createElement('button');
        stopBtn.id = 'copyall-hud-stop';
        stopBtn.textContent = 'Done';
        stopBtn.style.cssText =
          'background:#38BDF8; border:none; color:#0B0F19; border-radius:6px; padding:3px 8px; cursor:pointer; font-size:12px; font-weight:700;';
        stopBtn.addEventListener('click', () => this.pause());

        hud.append(dot, label, toggleBtn, stopBtn);
        document.body.appendChild(hud);
      }

      const dot = hud.querySelector('#copyall-hud-dot');
      const countSpan = hud.querySelector('#copyall-hud-count');
      const toggleBtn = hud.querySelector('#copyall-hud-toggle');
      if (dot) {
        dot.style.background = this.isHarvesting ? '#10B981' : '#F59E0B';
        dot.style.boxShadow = this.isHarvesting ? '0 0 8px #10B981' : 'none';
      }
      if (countSpan) countSpan.textContent = `${this.collected.size} posts`;
      if (toggleBtn) toggleBtn.textContent = this.isHarvesting ? 'Pause' : 'Resume';
    }

    removeHUD() {
      const hud = document.getElementById('copyall-x-hud');
      if (hud) hud.remove();
      this.lastHudState = '';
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
  // 1. YouTube Deep Extractor
  // ==========================================
  function getYouTubeVideoId() {
    const url = new URL(location.href);
    const v = url.searchParams.get('v');
    if (v) return v;
    const pathMatch = url.pathname.match(/^\/(?:shorts|live|embed)\/([^/?#]+)/);
    return pathMatch ? pathMatch[1] : null;
  }

  function getYouTubeDomTranscript(includeTimestamps) {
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
        lines.push(includeTimestamps && time ? `[${time}] ${text}` : text);
      }
    });
    return lines.length > 0 ? lines.join(includeTimestamps ? '\n' : ' ') : null;
  }

  async function autoOpenAndExtractYouTubeTranscript(options) {
    const initial = getYouTubeDomTranscript(options.ytTimestamps);
    if (initial) return initial;

    await sendBridgeCommand('COPYALL_YT_OPEN_TRANSCRIPT', 'COPYALL_YT_OPEN_TRANSCRIPT_DONE', {}, 500);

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
      'button[aria-label*="расшифровк" i]'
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

    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const domText = getYouTubeDomTranscript(options.ytTimestamps);
      if (domText) return domText;
    }

    return null;
  }

  async function extractYouTube(options) {
    const includeMetadata = options.includeMetadata !== false;
    const videoId = getYouTubeVideoId();

    // 1. Prefer accurate MAIN-world playerResponse for current SPA videoId
    const bridgeResp = await sendBridgeCommand('COPYALL_GET_YT_DATA', 'COPYALL_GET_YT_DATA_DONE', { videoId }, 1200);
    let playerResponse = bridgeResp?.playerResponse || null;

    // 2. Fallback to initial <script> only if its videoId matches current URL
    if (!playerResponse) {
      for (const script of document.scripts) {
        const text = script.textContent || '';
        if (text.includes('ytInitialPlayerResponse')) {
          const parsed = extractJsonFromScript(text, 'ytInitialPlayerResponse');
          if (parsed && (!videoId || parsed.videoDetails?.videoId === videoId)) {
            playerResponse = parsed;
            break;
          }
        }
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
      // Try already-open DOM transcript first (instant)
      transcriptText = getYouTubeDomTranscript(options.ytTimestamps) || '';

      // Next try fast JSON3 captionTracks API (non-invasive, supports timestamps)
      if (!transcriptText) {
        const captionTracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        if (captionTracks.length > 0) {
          try {
            const selectedTrack =
              captionTracks.find((t) => t.languageCode === 'ka') ||
              captionTracks.find((t) => t.languageCode === 'en') ||
              captionTracks[0];

            if (selectedTrack && selectedTrack.baseUrl) {
              const tResp = await fetch(`${selectedTrack.baseUrl}&fmt=json3`);
              const tData = await tResp.json();
              if (tData && Array.isArray(tData.events)) {
                const lines = [];
                for (const event of tData.events) {
                  if (!event.segs) continue;
                  const segText = event.segs
                    .map((s) => s.utf8)
                    .join('')
                    .replace(/\n/g, ' ')
                    .trim();
                  if (!segText) continue;
                  if (options.ytTimestamps && typeof event.tStartMs === 'number') {
                    lines.push(`${formatTimestampMs(event.tStartMs)} ${segText}`);
                  } else {
                    lines.push(segText);
                  }
                }
                transcriptText = lines.join(options.ytTimestamps ? '\n' : ' ');
              }
            }
          } catch (err) {}
        }
      }

      // Fallback to clicking YouTube UI transcript panel if API returned empty
      if (!transcriptText) {
        transcriptText = (await autoOpenAndExtractYouTubeTranscript(options)) || '';
      }
    }

    const comments = [];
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
    if (includeMetadata) {
      if (channel) sections.push(`- **Channel:** ${channel}`);
      sections.push(`- **URL:** ${location.href}`);
      if (duration) sections.push(`- **Duration:** ${duration}`);
      if (viewCount) sections.push(`- **Views:** ${viewCount}`);
    }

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
  // 2. 𝕏 (Twitter) Extractor
  // ==========================================
  async function extractX(options) {
    const harvester = window.__COPYALL_X_HARVESTER__;
    harvester.ensureCurrentRoute();

    const targetCount = options.xTargetCount || 50;

    // 1. Trigger & await initial MAIN-world inspection
    await sendBridgeCommand('COPYALL_INSPECT_X_TWEETS', 'COPYALL_INSPECT_X_TWEETS_DONE', {}, 1500);
    harvester.harvestVisible({ syncBridge: false });

    // 2. Smart Auto-Scroll Sweep if fewer posts than target
    if (options.xAutoScrollOnExtract !== false && harvester.collected.size < targetCount) {
      let lastScrollY = window.scrollY;
      let unchangedSteps = 0;
      const startTime = Date.now();

      while (harvester.collected.size < targetCount && unchangedSteps < 3 && Date.now() - startTime < 16000) {
        window.scrollBy({ top: window.innerHeight * 0.9, behavior: 'smooth' });
        await new Promise((r) => setTimeout(r, 650));
        await sendBridgeCommand('COPYALL_INSPECT_X_TWEETS', 'COPYALL_INSPECT_X_TWEETS_DONE', {}, 1000);
        harvester.harvestVisible({ syncBridge: false });

        if (window.scrollY === lastScrollY) {
          unchangedSteps++;
        } else {
          unchangedSteps = 0;
          lastScrollY = window.scrollY;
        }
      }
    }

    // 3. Synchronize store
    await sendBridgeCommand('COPYALL_SYNC_X_STORE', 'COPYALL_SYNC_X_STORE_DONE', {}, 1500);
    harvester.harvestVisible({ syncBridge: false });

    let tweets = Array.from(harvester.collected.values());
    const focalMatch = location.pathname.match(/\/status\/(\d+)/);
    const focalTweetId = focalMatch ? focalMatch[1] : null;
    const isSinglePost = Boolean(focalTweetId);

    // 4. Fetch Video .vtt Subtitles if enabled
    if (options.xVideoTranscripts !== false && tweets.length > 0) {
      const tweetIdsForSubs = tweets
        .filter(
          (t) =>
            !t.videoTranscript &&
            Array.isArray(t.media) &&
            t.media.some((m) => Array.isArray(m.vttUrls) && m.vttUrls.length > 0)
        )
        .map((t) => t.id)
        .slice(0, 20);

      if (tweetIdsForSubs.length > 0) {
        await sendBridgeCommand(
          'COPYALL_FETCH_SUBTITLES',
          'COPYALL_FETCH_SUBTITLES_DONE',
          { tweetIds: tweetIdsForSubs },
          6000
        );
        harvester.harvestVisible({ syncBridge: false });
        tweets = Array.from(harvester.collected.values());
      }
    }

    // 5. Fetch Comments for Posts in List/Feed (skip on single post where replies are already on page)
    if (!isSinglePost && options.xFetchListComments !== false && tweets.length > 0) {
      const tweetsNeedingComments = tweets
        .filter(
          (t) =>
            (!t.replies || t.replies.length === 0) &&
            t.metrics &&
            (Number(t.metrics.replies) > 0 || parseInt(t.metrics.replies, 10) > 0)
        )
        .map((t) => t.id)
        .slice(0, 15);

      if (tweetsNeedingComments.length > 0) {
        await sendBridgeCommand(
          'COPYALL_FETCH_COMMENTS',
          'COPYALL_FETCH_COMMENTS_DONE',
          { tweetIds: tweetsNeedingComments },
          12000
        );
        harvester.harvestVisible({ syncBridge: false });
        tweets = Array.from(harvester.collected.values());
      }
    }

    const title = document.title || '𝕏 Feed / List';
    const isList = location.href.includes('/i/lists/');

    return buildXExtractionResult({
      tweets,
      focalTweetId,
      title,
      url: location.href,
      isList,
      options
    });
  }

  // ==========================================
  // 3. AI Chat Session Migrator (Markdown Preserved)
  // ==========================================
  function extractCleanTurnMarkdown(el, options) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    // Strip interactive UI controls like "Copy code", "Regenerate", thumbs up/down, avatars
    clone
      .querySelectorAll(
        'button, [role="button"], svg, [data-testid*="copy"], [data-testid*="action"], .sr-only'
      )
      .forEach((n) => n.remove());
    const md = domToMarkdown(clone, options, location.href);
    return md || el.innerText?.trim() || '';
  }

  function extractAIChat(options) {
    const host = location.hostname.toLowerCase();
    const includeMetadata = options.includeMetadata !== false;
    const turns = [];

    if (host.includes('venice.ai')) {
      const messages = document.querySelectorAll('[data-testid="message"], .chat-message, div[class*="message_"]');
      messages.forEach((msg) => {
        const isUser =
          msg.querySelector('[data-testid="user-avatar"]') ||
          String(msg.className || '').toLowerCase().includes('user');
        const role = isUser ? 'USER' : 'ASSISTANT';
        const text = extractCleanTurnMarkdown(msg, options);
        if (text) turns.push({ role, text });
      });
    } else if (host.includes('chatgpt.com') || host.includes('openai.com')) {
      const articles = document.querySelectorAll('article');
      articles.forEach((art) => {
        const isUser = !!art.querySelector('[data-message-author-role="user"]');
        const role = isUser ? 'USER' : 'ASSISTANT';
        const msgRoot = art.querySelector('[data-message-author-role]') || art;
        const text = extractCleanTurnMarkdown(msgRoot, options);
        if (text) turns.push({ role, text });
      });
    } else if (host.includes('claude.ai')) {
      const msgs = document.querySelectorAll(
        '[data-testid="user-message"], .font-user-message, .font-claude-message, .font-claude-response'
      );
      msgs.forEach((m) => {
        const role =
          m.getAttribute('data-testid') === 'user-message' || m.classList.contains('font-user-message')
            ? 'USER'
            : 'ASSISTANT';
        const text = extractCleanTurnMarkdown(m, options);
        if (text) turns.push({ role, text });
      });
    } else if (host.includes('gemini.google.com')) {
      const userQueries = document.querySelectorAll('user-query');
      const modelResponses = document.querySelectorAll('model-response');
      const maxLen = Math.max(userQueries.length, modelResponses.length);
      for (let i = 0; i < maxLen; i++) {
        if (userQueries[i]) {
          const text = extractCleanTurnMarkdown(userQueries[i], options);
          if (text) turns.push({ role: 'USER', text });
        }
        if (modelResponses[i]) {
          const text = extractCleanTurnMarkdown(modelResponses[i], options);
          if (text) turns.push({ role: 'ASSISTANT', text });
        }
      }
    } else if (host.includes('deepseek.com')) {
      const msgs = document.querySelectorAll('.ds-message, [class*="ds-markdown"], [data-role]');
      msgs.forEach((m) => {
        const dataRole = (m.getAttribute('data-role') || '').toLowerCase();
        const isAssistant =
          dataRole === 'assistant' ||
          m.classList.contains('ds-markdown') ||
          !!m.querySelector('.ds-markdown');
        const role = isAssistant ? 'ASSISTANT' : 'USER';
        const text = extractCleanTurnMarkdown(m, options);
        if (text) turns.push({ role, text });
      });
    } else if (host.includes('perplexity.ai')) {
      const queries = document.querySelectorAll('h1, [data-testid="user-query"], .break-words');
      const answers = document.querySelectorAll('.prose, [data-testid="answer"]');
      if (answers.length > 0) {
        const maxLen = Math.max(queries.length, answers.length);
        for (let i = 0; i < maxLen; i++) {
          if (queries[i]) {
            const qText = extractCleanTurnMarkdown(queries[i], options);
            if (qText) turns.push({ role: 'USER', text: qText });
          }
          if (answers[i]) {
            const aText = extractCleanTurnMarkdown(answers[i], options);
            if (aText) turns.push({ role: 'ASSISTANT', text: aText });
          }
        }
      }
    }

    if (turns.length === 0) {
      return extractArticle(options);
    }

    const title = document.title || 'AI Chat Session';
    const lines = [];
    lines.push(`## 🤖 AI Conversation Session: ${title}`);
    if (includeMetadata) {
      lines.push(`- **Platform:** ${host}`);
      lines.push(`- **URL:** ${location.href}`);
      lines.push(`- **Total Turns:** ${turns.length}`);
    }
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
  function pickArticleRoot() {
    const mainEl = document.querySelector('main, [role="main"]');
    const articles = document.querySelectorAll('article');
    if (articles.length === 1) {
      return articles[0];
    }
    if (mainEl) return mainEl;
    if (articles.length > 1) {
      // On feeds/blogs with multiple <article> elements, prefer body so nothing is dropped
      return document.body;
    }
    return document.body;
  }

  function extractArticle(options) {
    const includeMetadata = options.includeMetadata !== false;
    const title = document.title || '';
    const selectedText = window.getSelection() ? window.getSelection().toString().trim() : '';

    const root = pickArticleRoot();
    const clone = root.cloneNode(true);

    if (options.cleanNoise) {
      const noiseSelectors = [
        'script',
        'style',
        'noscript',
        'iframe',
        'svg',
        'canvas',
        'nav',
        'footer',
        'aside',
        'header:not(article header)',
        '[role="navigation"]',
        '[role="banner"]',
        '[role="contentinfo"]',
        '.cookie-banner',
        '.ads',
        '.advertisement',
        '[aria-hidden="true"]',
        '#cookie-notice',
        '.popup',
        '.modal'
      ];
      noiseSelectors.forEach((sel) => {
        clone.querySelectorAll(sel).forEach((el) => el.remove());
      });
    }

    const markdown = domToMarkdown(clone, options, location.href);
    const sections = [];
    sections.push(`## 📄 ${title}`);
    if (includeMetadata) {
      sections.push(`- **URL:** ${location.href}`);
    }
    if (selectedText) {
      sections.push(`\n### 📌 Highlighted / Selected Text on Page\n> ${selectedText.replace(/\n/g, '\n> ')}`);
    }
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
  // Runtime Message Listener
  // ==========================================
  api.runtime.onMessage.addListener((request, sender, sendResponse) => {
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
          sendResponse({ success: Boolean(transcript), hasTranscript: Boolean(transcript) });
        } catch (err) {
          sendResponse({ success: false, hasTranscript: false, error: err.message });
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
              includeMetadata: true,
              ytTranscript: true,
              ytTimestamps: false,
              ytDescription: true,
              ytComments: true,
              ytMaxComments: 50,
              xAutoScrollOnExtract: true,
              xTargetCount: 100,
              xFetchListComments: true,
              xIncludeMultimedia: true,
              xVideoTranscripts: true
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
