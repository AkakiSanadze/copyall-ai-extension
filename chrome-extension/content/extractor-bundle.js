/**
 * CopyAll AI - Content Script Bundle (Self-Contained)
 * Handles: YouTube Deep Extraction, X (Twitter) Virtual-DOM Harvester,
 * AI Chat Migrator, and Smart Web Article Extraction.
 */

(function () {
  if (window.__COPYALL_AI_LOADED__) {
    return;
  }
  window.__COPYALL_AI_LOADED__ = true;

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
      this.onUpdateCallback = null;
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

      // Setup MutationObserver to grab tweets as DOM mutates
      this.observer = new MutationObserver(() => {
        this.harvestVisible();
      });
      this.observer.observe(document.body, { childList: true, subtree: true });

      // Controlled smooth auto-scrolling
      this.intervalId = setInterval(() => {
        if (!this.isHarvesting) return;
        this.harvestVisible();

        if (this.collected.size >= this.targetCount) {
          this.stop();
          return;
        }

        window.scrollBy({
          top: window.innerHeight * 0.8,
          behavior: 'smooth'
        });
      }, 1200);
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
      const articles = document.querySelectorAll('article[data-testid="tweet"]');
      articles.forEach((art) => {
        try {
          const tweet = this.parseTweet(art);
          if (tweet && tweet.id && !this.collected.has(tweet.id)) {
            this.collected.set(tweet.id, tweet);
            this.createOrUpdateHUD();
          }
        } catch (e) {
          // ignore parsing error for malformed element
        }
      });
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
        handle = textParts.find(p => p.startsWith('@')) || '';
      }

      const tweetTextEl = el.querySelector('[data-testid="tweetText"]');
      let text = '';
      if (tweetTextEl) {
        // Clone and extract emojis & links cleanly
        const clone = tweetTextEl.cloneNode(true);
        clone.querySelectorAll('img[alt]').forEach(img => {
          img.replaceWith(img.getAttribute('alt') || '');
        });
        text = clone.innerText.trim();
      }

      // Quoted tweet check
      let quotedText = '';
      const quoteContainer = el.querySelector('div[role="link"] [data-testid="tweetText"]');
      if (quoteContainer && quoteContainer !== tweetTextEl) {
        quotedText = quoteContainer.innerText.trim();
      }

      // Metrics
      const getMetric = (testId) => {
        const btn = el.querySelector(`[data-testid="${testId}"]`);
        if (!btn) return '0';
        const aria = btn.getAttribute('aria-label') || '';
        const match = aria.match(/(\d[\d,.]*)/);
        return match ? match[1] : (btn.innerText.trim() || '0');
      };

      const metrics = {
        replies: getMetric('reply'),
        retweets: getMetric('retweet'),
        likes: getMetric('like'),
        views: ''
      };
      const viewEl = el.querySelector('a[href*="/analytics"]');
      if (viewEl) {
        metrics.views = viewEl.innerText.trim();
      }

      // Media indicators
      const photos = el.querySelectorAll('[data-testid="tweetPhoto"] img');
      const photoUrls = Array.from(photos).map(p => p.src).filter(Boolean);
      const hasVideo = !!el.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"]');

      const timestamp = timeEl ? timeEl.getAttribute('datetime') : '';
      const displayTime = timeEl ? timeEl.innerText.trim() : '';

      // ID resolution
      const id = statusMatch ? statusMatch[1] : (permalink || `${handle}_${timestamp}_${text.slice(0, 30)}`);

      return {
        id,
        permalink,
        authorName,
        handle,
        timestamp,
        displayTime,
        text,
        quotedText,
        metrics,
        media: {
          photos: photoUrls,
          hasVideo
        }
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
        ? '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#10B981; box-shadow:0 0 8px #10B981; animation:pulse 1.5s infinite;"></span>'
        : '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#F59E0B;"></span>';

      hud.innerHTML = `
        ${statusDot}
        <span><strong>CopyAll Harvester:</strong> ${this.collected.size} tweets</span>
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

  // Balanced JSON string parser from inline script content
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
  async function extractYouTube(options) {
    const url = new URL(location.href);
    const videoId = url.searchParams.get('v');

    let playerResponse = null;
    let initialData = null;

    // 1. Check window object or script tags
    if (window.ytInitialPlayerResponse) {
      playerResponse = window.ytInitialPlayerResponse;
    }
    if (window.ytInitialData) {
      initialData = window.ytInitialData;
    }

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

    // SPA Check: if video ID in URL does not match playerResponse, refetch current watch page
    if (videoId && playerResponse && playerResponse.videoDetails && playerResponse.videoDetails.videoId !== videoId) {
      try {
        const resp = await fetch(location.href, { credentials: 'include' });
        const html = await resp.text();
        const freshPlayer = extractJsonFromScript(html, 'ytInitialPlayerResponse');
        if (freshPlayer) playerResponse = freshPlayer;
        const freshData = extractJsonFromScript(html, 'ytInitialData');
        if (freshData) initialData = freshData;
      } catch (e) {
        // use existing
      }
    }

    // DOM fallbacks for video metadata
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

    // Transcript Extraction (Direct TimedText API)
    let transcriptText = '';
    const captionTracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];

    if (options.ytTranscript && captionTracks.length > 0) {
      try {
        // Priority: Georgian ('ka') -> English ('en') -> Default / First
        let selectedTrack =
          captionTracks.find(t => t.languageCode === 'ka') ||
          captionTracks.find(t => t.languageCode === 'en') ||
          captionTracks.find(t => t.isTranslatable) ||
          captionTracks[0];

        if (selectedTrack && selectedTrack.baseUrl) {
          const transcriptUrl = selectedTrack.baseUrl + '&fmt=json3';
          const tResp = await fetch(transcriptUrl);
          const tData = await tResp.json();

          if (tData && tData.events) {
            const lines = [];
            for (const event of tData.events) {
              if (!event.segs) continue;
              const segText = event.segs.map(s => s.utf8).join('').replace(/\n/g, ' ').trim();
              if (!segText) continue;

              if (options.ytTimestamps) {
                const ms = event.tStartMs || 0;
                const totalSec = Math.floor(ms / 1000);
                const min = Math.floor(totalSec / 60);
                const sec = String(totalSec % 60).padStart(2, '0');
                lines.push(`[${min}:${sec}] ${segText}`);
              } else {
                lines.push(segText);
              }
            }
            transcriptText = lines.join(options.ytTimestamps ? '\n' : ' ');
          }
        }
      } catch (err) {
        // Caption fetch error
      }
    }

    // DOM Fallback for Transcript if TimedText API was blocked
    if (options.ytTranscript && !transcriptText) {
      const domSegments = document.querySelectorAll('ytd-transcript-segment-renderer');
      if (domSegments.length > 0) {
        const lines = [];
        domSegments.forEach(seg => {
          const time = seg.querySelector('.segment-timestamp')?.innerText?.trim();
          const text = seg.querySelector('.segment-text')?.innerText?.trim();
          if (text) {
            lines.push(options.ytTimestamps && time ? `[${time}] ${text}` : text);
          }
        });
        transcriptText = lines.join(options.ytTimestamps ? '\n' : ' ');
      }
    }

    // Comments Extraction from DOM
    let comments = [];
    if (options.ytComments) {
      const commentNodes = document.querySelectorAll('ytd-comment-thread-renderer');
      const maxCount = options.ytMaxComments || 50;

      commentNodes.forEach((node, idx) => {
        if (idx >= maxCount) return;
        const author = node.querySelector('#author-text')?.innerText?.trim() || 'Anonymous';
        const publishedTime = node.querySelector('#published-time-text a')?.innerText?.trim() || '';
        const content = node.querySelector('#content-text')?.innerText?.trim() || '';
        const likes = node.querySelector('#vote-count-middle')?.innerText?.trim() || '0';

        if (content) {
          comments.push({ author, publishedTime, content, likes });
        }
      });
    }

    // Format Structured Output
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
      if (transcriptText) {
        sections.push(`\n### 📜 Full Transcript\n${transcriptText}`);
      } else {
        sections.push(`\n### 📜 Full Transcript\n*(No transcript available or captions disabled for this video)*`);
      }
    }

    if (options.ytComments && comments.length > 0) {
      sections.push(`\n### 💬 Comments (${comments.length} extracted)`);
      comments.forEach(c => {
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
  // 2. X (Twitter) Extractor
  // ==========================================
  function extractX(options) {
    const harvester = window.__COPYALL_X_HARVESTER__;
    let tweets = [];

    // If harvester has collected tweets, prioritize them
    if (harvester && harvester.collected.size > 0) {
      // Also grab anything currently on screen
      harvester.harvestVisible();
      tweets = Array.from(harvester.collected.values());
    } else {
      // Direct snapshot of all articles currently in DOM
      const articles = document.querySelectorAll('article[data-testid="tweet"]');
      const tempMap = new Map();
      articles.forEach(art => {
        const t = harvester.parseTweet(art);
        if (t && t.id && !tempMap.has(t.id)) {
          tempMap.set(t.id, t);
        }
      });
      tweets = Array.from(tempMap.values());
    }

    const title = document.title || 'X / Twitter Feed';
    const isList = location.href.includes('/i/lists/');
    const isThread = location.href.includes('/status/');

    const lines = [];
    lines.push(`## 𝕏 ${isList ? 'List Feed' : isThread ? 'Thread' : 'Timeline'}: ${title}`);
    lines.push(`- **URL:** ${location.href}`);
    lines.push(`- **Total Tweets Extracted:** ${tweets.length}`);
    lines.push('---');

    tweets.forEach((t, i) => {
      lines.push(`\n### Tweet #${i + 1} by ${t.authorName} (${t.handle})`);
      if (t.displayTime || t.timestamp) {
        lines.push(`*Time: ${t.displayTime || t.timestamp}* | [Link](${t.permalink || location.href})`);
      }
      lines.push(`\n${t.text}`);

      if (t.quotedText) {
        lines.push(`\n> **Quoted Tweet:**\n> ${t.quotedText.replace(/\n/g, '\n> ')}`);
      }

      if (options.xIncludeMetrics && t.metrics) {
        const m = t.metrics;
        const metaParts = [];
        if (m.replies) metaParts.push(`💬 ${m.replies}`);
        if (m.retweets) metaParts.push(`🔁 ${m.retweets}`);
        if (m.likes) metaParts.push(`❤️ ${m.likes}`);
        if (m.views) metaParts.push(`👁️ ${m.views}`);
        if (metaParts.length > 0) {
          lines.push(`\n*Metrics: ${metaParts.join(' | ')}*`);
        }
      }
      lines.push('\n---');
    });

    return {
      type: 'x',
      title,
      url: location.href,
      metadata: { tweetCount: tweets.length, isList, isThread },
      content: lines.join('\n')
    };
  }

  // ==========================================
  // 3. AI Chat Session Migrator
  // ==========================================
  function extractAIChat(options) {
    const host = location.hostname.toLowerCase();
    const turns = [];

    // Venice.ai
    if (host.includes('venice.ai')) {
      const messages = document.querySelectorAll('[data-testid="message"], .chat-message, div[class*="message_"]');
      if (messages.length > 0) {
        messages.forEach(msg => {
          const isUser = msg.querySelector('[data-testid="user-avatar"]') || msg.className.includes('user');
          const role = isUser ? 'USER' : 'ASSISTANT';
          const text = msg.innerText.trim();
          if (text) turns.push({ role, text });
        });
      }
    }

    // ChatGPT
    if (host.includes('chatgpt.com') || host.includes('openai.com')) {
      const articles = document.querySelectorAll('article');
      articles.forEach(art => {
        const role = art.querySelector('[data-message-author-role="user"]') ? 'USER' : 'ASSISTANT';
        const text = art.innerText.trim();
        if (text) turns.push({ role, text });
      });
    }

    // Claude
    if (host.includes('claude.ai')) {
      const msgs = document.querySelectorAll('.font-user-message, .font-claude-message, [data-testid="user-message"]');
      msgs.forEach(m => {
        const role = m.classList.contains('font-user-message') || m.getAttribute('data-testid') === 'user-message' ? 'USER' : 'ASSISTANT';
        const text = m.innerText.trim();
        if (text) turns.push({ role, text });
      });
    }

    // Gemini
    if (host.includes('gemini.google.com')) {
      const userQueries = document.querySelectorAll('user-query');
      const modelResponses = document.querySelectorAll('model-response');
      const maxLen = Math.max(userQueries.length, modelResponses.length);
      for (let i = 0; i < maxLen; i++) {
        if (userQueries[i]) turns.push({ role: 'USER', text: userQueries[i].innerText.trim() });
        if (modelResponses[i]) turns.push({ role: 'ASSISTANT', text: modelResponses[i].innerText.trim() });
      }
    }

    // Fallback: Generic role detection or main text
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

    // Pick root element: <main>, <article>, or document.body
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
      noiseSelectors.forEach(sel => {
        clone.querySelectorAll(sel).forEach(el => el.remove());
      });
    }

    // Custom DOM-to-Markdown Serializer
    function nodeToMarkdown(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent.replace(/\s+/g, ' ');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';

      const tag = node.tagName.toLowerCase();

      // Heading tags
      if (/^h[1-6]$/.test(tag)) {
        const level = '#'.repeat(parseInt(tag[1], 10));
        return `\n\n${level} ${node.textContent.trim()}\n\n`;
      }

      // Paragraphs & Breaks
      if (tag === 'p') {
        return `\n\n${Array.from(node.childNodes).map(nodeToMarkdown).join('').trim()}\n\n`;
      }
      if (tag === 'br') return '\n';
      if (tag === 'hr') return '\n\n---\n\n';

      // Code blocks
      if (tag === 'pre') {
        const codeEl = node.querySelector('code');
        const lang = codeEl ? (codeEl.className.match(/language-(\w+)/)?.[1] || '') : '';
        const codeText = (codeEl || node).textContent;
        return `\n\n\`\`\`${lang}\n${codeText.trim()}\n\`\`\`\n\n`;
      }
      if (tag === 'code') {
        return `\`${node.textContent}\``;
      }

      // Blockquotes
      if (tag === 'blockquote') {
        const inner = Array.from(node.childNodes).map(nodeToMarkdown).join('').trim();
        return `\n\n> ${inner.replace(/\n/g, '\n> ')}\n\n`;
      }

      // Lists
      if (tag === 'ul') {
        const items = Array.from(node.children)
          .filter(c => c.tagName.toLowerCase() === 'li')
          .map(li => `- ${Array.from(li.childNodes).map(nodeToMarkdown).join('').trim()}`)
          .join('\n');
        return `\n\n${items}\n\n`;
      }
      if (tag === 'ol') {
        const items = Array.from(node.children)
          .filter(c => c.tagName.toLowerCase() === 'li')
          .map((li, idx) => `${idx + 1}. ${Array.from(li.childNodes).map(nodeToMarkdown).join('').trim()}`)
          .join('\n');
        return `\n\n${items}\n\n`;
      }

      // Tables
      if (tag === 'table' && options.includeTables) {
        try {
          const rows = Array.from(node.querySelectorAll('tr'));
          if (rows.length === 0) return '';
          const mdRows = [];
          rows.forEach((tr, rIdx) => {
            const cells = Array.from(tr.querySelectorAll('th, td')).map(c => c.textContent.trim().replace(/\|/g, '\\|'));
            if (cells.length > 0) {
              mdRows.push(`| ${cells.join(' | ')} |`);
              if (rIdx === 0) {
                mdRows.push(`| ${cells.map(() => '---').join(' | ')} |`);
              }
            }
          });
          return `\n\n${mdRows.join('\n')}\n\n`;
        } catch (e) {
          return '';
        }
      }

      // Links
      if (tag === 'a' && options.includeLinks) {
        const href = node.getAttribute('href');
        const text = node.textContent.trim();
        if (href && text && !href.startsWith('javascript:')) {
          try {
            const absHref = new URL(href, location.href).href;
            return ` [${text}](${absHref}) `;
          } catch (e) {
            return ` [${text}](${href}) `;
          }
        }
        return text;
      }

      // Bold & Italic
      if (tag === 'strong' || tag === 'b') {
        return `**${node.textContent.trim()}**`;
      }
      if (tag === 'em' || tag === 'i') {
        return `*${node.textContent.trim()}*`;
      }

      // General recursive fallback
      return Array.from(node.childNodes).map(nodeToMarkdown).join('');
    }

    let markdown = nodeToMarkdown(clone);
    markdown = markdown.replace(/\n{3,}/g, '\n\n').trim();

    const sections = [];
    sections.push(`## 📄 ${title}`);
    sections.push(`- **URL:** ${location.href}`);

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
              xIncludeReplies: true
            },
            options
          );

          let result;
          if (pageType === 'youtube') {
            result = await extractYouTube(mergedOptions);
          } else if (pageType === 'x') {
            result = extractX(mergedOptions);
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
      return true; // Keep channel open for async response
    }

    return false;
  });
})();
