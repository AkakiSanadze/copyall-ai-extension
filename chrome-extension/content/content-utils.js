/**
 * CopyAll AI - Pure Content Utilities
 * Shared between content/extractor-bundle.js (browser) and scripts/verify-extractors.mjs (Node tests).
 */

(function (root) {
  /**
   * Parses raw WebVTT subtitle text into clean lines (deduplicating rolling captions).
   */
  function parseVttToText(vttRaw, includeTimestamps = false) {
    if (!vttRaw || typeof vttRaw !== 'string') return '';
    const lines = vttRaw.split(/\r?\n/);
    const parsedLines = [];
    let currentTimestamp = '';
    let lastLineText = '';

    const timestampRegex =
      /(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})\s+-->\s+(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})/;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (
        !line ||
        line.startsWith('WEBVTT') ||
        line.startsWith('Kind:') ||
        line.startsWith('Language:') ||
        line.startsWith('NOTE') ||
        line.startsWith('STYLE') ||
        /^\d+$/.test(line)
      ) {
        continue;
      }

      const match = line.match(timestampRegex);
      if (match) {
        const hrs = match[1] && parseInt(match[1], 10) > 0 ? `${parseInt(match[1], 10)}:` : '';
        const min = match[2];
        const sec = match[3];
        currentTimestamp = `[${hrs}${min}:${sec}]`;
        continue;
      }

      const cleanText = line
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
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

  /**
   * Formats milliseconds into [MM:SS] or [H:MM:SS].
   */
  function formatTimestampMs(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `[${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}]`;
    }
    return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}]`;
  }

  /**
   * Converts a DOM subtree to clean Markdown while preserving code blocks, links, and tables.
   */
  function nodeToMarkdown(node, options = {}, baseHref = '') {
    if (!node) return '';
    if (node.nodeType === 3 /* TEXT_NODE */) {
      return (node.textContent || '').replace(/\s+/g, ' ');
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return '';

    const tag = (node.tagName || '').toLowerCase();
    if (
      tag === 'button' ||
      tag === 'svg' ||
      tag === 'script' ||
      tag === 'style' ||
      tag === 'noscript' ||
      tag === 'template'
    ) {
      return '';
    }
    const children = () =>
      Array.from(node.childNodes || [])
        .map((c) => nodeToMarkdown(c, options, baseHref))
        .join('');

    if (/^h[1-6]$/.test(tag)) {
      const inner = children().trim();
      return inner ? `\n\n${'#'.repeat(parseInt(tag[1], 10))} ${inner}\n\n` : '';
    }
    if (tag === 'p') {
      const inner = children().trim();
      return inner ? `\n\n${inner}\n\n` : '';
    }
    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n\n---\n\n';

    if (tag === 'pre') {
      const codeEl = node.querySelector ? node.querySelector('code') : null;
      const cls = codeEl?.className || node.className || '';
      const lang = String(cls).match(/language-([\w-]+)/)?.[1] || '';
      const rawCode = (codeEl || node).textContent || '';
      return `\n\n\`\`\`${lang}\n${rawCode.replace(/^\n+|\n+$/g, '')}\n\`\`\`\n\n`;
    }
    if (tag === 'code') {
      const txt = node.textContent || '';
      return txt ? `\`${txt}\`` : '';
    }
    if (tag === 'blockquote') {
      const inner = children().trim();
      return inner ? `\n\n> ${inner.replace(/\n/g, '\n> ')}\n\n` : '';
    }

    if (tag === 'ul') {
      const items = Array.from(node.children || [])
        .filter((c) => (c.tagName || '').toLowerCase() === 'li')
        .map((li) => `- ${nodeToMarkdown(li, options, baseHref).trim()}`)
        .filter((line) => line !== '-');
      return items.length ? `\n\n${items.join('\n')}\n\n` : '';
    }
    if (tag === 'ol') {
      const items = Array.from(node.children || [])
        .filter((c) => (c.tagName || '').toLowerCase() === 'li')
        .map((li, idx) => `${idx + 1}. ${nodeToMarkdown(li, options, baseHref).trim()}`)
        .filter((line) => !/^\d+\.$/.test(line));
      return items.length ? `\n\n${items.join('\n')}\n\n` : '';
    }

    if (tag === 'table' && options.includeTables !== false) {
      try {
        const rows = Array.from(node.querySelectorAll ? node.querySelectorAll('tr') : []);
        if (rows.length === 0) return '';
        const mdRows = [];
        rows.forEach((tr, rIdx) => {
          const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
            (c.textContent || '').trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|')
          );
          if (cells.length > 0) {
            mdRows.push(`| ${cells.join(' | ')} |`);
            if (rIdx === 0) mdRows.push(`| ${cells.map(() => '---').join(' | ')} |`);
          }
        });
        return mdRows.length ? `\n\n${mdRows.join('\n')}\n\n` : '';
      } catch (e) {
        return '';
      }
    }

    if (tag === 'a' && options.includeLinks !== false) {
      const href = node.getAttribute ? node.getAttribute('href') : '';
      const text = children().trim();
      if (href && text && !href.startsWith('javascript:') && !href.startsWith('#')) {
        try {
          const resolved = baseHref ? new URL(href, baseHref).href : href;
          return `[${text}](${resolved})`;
        } catch (e) {
          return `[${text}](${href})`;
        }
      }
      return text;
    }

    if (tag === 'img') {
      const alt = node.getAttribute ? (node.getAttribute('alt') || '').trim() : '';
      return alt ? `[Image: ${alt}]` : '';
    }

    if (tag === 'strong' || tag === 'b') {
      const inner = children().trim();
      return inner ? `**${inner}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const inner = children().trim();
      return inner ? `*${inner}*` : '';
    }

    return children();
  }

  function domToMarkdown(rootEl, options = {}, baseHref = '') {
    if (!rootEl) return '';
    return nodeToMarkdown(rootEl, options, baseHref)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * Formats the body of an individual X/Twitter post (metrics, text, media, subtitles, cards, polls, quotes).
   */
  function formatTweetBody(t, options = {}) {
    const bLines = [];
    const includeMetadata = options.includeMetadata !== false;
    const includeMultimedia = options.xIncludeMultimedia !== false;
    const includeVideoTranscripts = options.xVideoTranscripts !== false;

    if (includeMetadata && t.metrics) {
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

    if (t.text) {
      bLines.push(`\n${t.text}`);
    }

    if (includeMultimedia) {
      const media = t.media || [];
      if (media.length > 0) {
        bLines.push(`\n#### 🖼️ Multimedia & Attachments (${media.length}):`);
        media.forEach((m, mIdx) => {
          if (m.type === 'photo') {
            bLines.push(`- **Photo ${mIdx + 1}:** ${m.url}${m.altText ? ` *(Alt: ${m.altText})*` : ''}`);
          } else if (m.type === 'video' || m.type === 'gif') {
            bLines.push(
              `- **${m.type === 'gif' ? 'GIF' : 'Video'}:** ${m.mp4Url ? `[Direct Stream](${m.mp4Url})` : 'Video included'}`
            );
            if (m.durationSec) bLines.push(`  - *Duration:* ${m.durationSec}s`);
            if (m.posterUrl) bLines.push(`  - *Poster:* ${m.posterUrl}`);
          }
        });
      }
    }

    if (includeVideoTranscripts && t.videoTranscript) {
      const raw = t.videoTranscript.trim();
      const parsedTranscript = raw.startsWith('WEBVTT') ? parseVttToText(raw, false) : raw;
      if (parsedTranscript) {
        bLines.push(`\n🎬 **Video Transcript / Subtitles:**\n${parsedTranscript}`);
      }
    }

    if (includeMultimedia && t.card) {
      bLines.push(
        `\n🔗 **Link Preview Card:** [${t.card.title || 'Link'}](${t.card.url || '#'})${t.card.domain ? ` — *${t.card.domain}*` : ''}`
      );
      if (t.card.description) bLines.push(`> ${t.card.description}`);
    }

    if (includeMultimedia && t.poll && t.poll.choices) {
      bLines.push(`\n📊 **Poll Options:**`);
      t.poll.choices.forEach((c) => {
        bLines.push(`- ${c.label}${c.count ? ` (${c.count} votes)` : ''}`);
      });
    }

    if (t.quotedTweet) {
      const q = t.quotedTweet;
      bLines.push(`\n> **💬 Quoted Post by ${q.authorName} (${q.handle}):**`);
      bLines.push(`> ${(q.text || '').replace(/\n/g, '\n> ')}`);
      if (includeMultimedia && q.media && q.media.length > 0) {
        q.media.forEach((qm) => {
          const url = qm.url || qm.mp4Url;
          if (url) bLines.push(`> - *Quoted Media:* ${url}`);
        });
      }
    } else if (t.quotedText) {
      bLines.push(
        `\n> **💬 Quoted Post${t.quotedAuthor ? ` by ${t.quotedAuthor}` : ''}:**\n> ${t.quotedText.replace(/\n/g, '\n> ')}`
      );
    }

    return bLines.join('\n');
  }

  /**
   * Builds the final X/Twitter extraction payload for either Single Post or Feed/List mode.
   */
  function buildXExtractionResult({ tweets, focalTweetId, title, url, isList, options = {} }) {
    const includeMetadata = options.includeMetadata !== false;
    const includeComments = options.xFetchListComments !== false;
    const includeMultimedia = options.xIncludeMultimedia !== false;
    const isSinglePost = Boolean(focalTweetId);
    const lines = [];

    if (!tweets || tweets.length === 0) {
      lines.push(`## 𝕏: ${title}`);
      if (includeMetadata) lines.push(`- **URL:** ${url}`);
      lines.push(
        `\n*(No posts could be extracted from this page. If the page is still loading, please wait and try again.)*`
      );
      return {
        type: 'x',
        title,
        url,
        metadata: { tweetCount: 0, isList, isThread: isSinglePost },
        content: lines.join('\n')
      };
    }

    if (isSinglePost) {
      const mainTweet =
        tweets.find(
          (t) => t.id === focalTweetId || (t.permalink && t.permalink.includes(`/status/${focalTweetId}`))
        ) || tweets[0];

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
        // Only treat tweets from the same conversation or currently visible thread DOM as replies
        if (t.conversationId && mainTweet.conversationId && t.conversationId !== mainTweet.conversationId && !t._fromDom) {
          return;
        }
        const key = t.id || `${t.handle || ''}_${(t.text || '').slice(0, 40)}`;
        if (repliesMap.has(key)) {
          const existing = repliesMap.get(key);
          repliesMap.set(key, { ...t, ...existing });
        } else {
          repliesMap.set(key, t);
        }
      });

      const discussionReplies = includeComments ? Array.from(repliesMap.values()) : [];

      lines.push(`## 𝕏 Post & Discussion Thread: ${title}`);
      if (includeMetadata) {
        lines.push(`- **URL:** ${url}`);
        lines.push(`- **Mode:** Single Post & Discussion View`);
        lines.push(`- **Author:** ${mainTweet.authorName || 'Author'} (${mainTweet.handle || ''})`);
        lines.push(`- **Total Discussion Comments Extracted:** ${discussionReplies.length}`);
      }
      lines.push('---');

      lines.push(`\n### 🎯 MAIN POST by ${mainTweet.authorName || 'Author'} (${mainTweet.handle || ''})`);
      if (includeMetadata && (mainTweet.displayTime || mainTweet.timestamp)) {
        lines.push(
          `*Time: ${mainTweet.displayTime || mainTweet.timestamp}* | [Link](${mainTweet.permalink || url})`
        );
      }
      const mainContent = formatTweetBody(mainTweet, options);
      if (mainContent) lines.push(mainContent);
      lines.push('\n---');

      if (includeComments) {
        if (discussionReplies.length > 0) {
          lines.push(`\n### 💬 DISCUSSION & REPLIES (${discussionReplies.length} comments extracted)\n`);
          discussionReplies.forEach((rep, rIdx) => {
            lines.push(`#### 💬 Reply #${rIdx + 1} by ${rep.authorName || 'User'} (${rep.handle || ''})`);
            if (includeMetadata && (rep.displayTime || rep.timestamp)) {
              lines.push(
                `*Time: ${rep.displayTime || rep.timestamp}*${rep.permalink ? ` | [Link](${rep.permalink})` : ''}`
              );
            }
            const repContent = formatTweetBody(rep, options);
            if (repContent) lines.push(repContent);
            lines.push('\n---');
          });
        } else {
          lines.push(`\n### 💬 DISCUSSION & REPLIES: No comments or replies found.`);
        }
      }

      return {
        type: 'x',
        title,
        url,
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

    lines.push(`## 𝕏 ${isList ? 'List Feed' : 'Timeline'}: ${title}`);
    if (includeMetadata) {
      lines.push(`- **URL:** ${url}`);
      lines.push(`- **Total Posts Extracted:** ${tweets.length}`);
    }
    lines.push('---');

    tweets.forEach((t, i) => {
      lines.push(`\n### 📌 Post #${i + 1} by ${t.authorName || 'Author'} (${t.handle || ''})`);
      if (includeMetadata && (t.displayTime || t.timestamp)) {
        lines.push(`*Time: ${t.displayTime || t.timestamp}* | [Link](${t.permalink || url})`);
      }

      const bodyContent = formatTweetBody(t, options);
      if (bodyContent) lines.push(bodyContent);

      if (includeComments) {
        const replies = t.replies || [];
        if (replies.length > 0) {
          lines.push(`\n#### 💬 Comments & Replies (${replies.length}):`);
          replies.forEach((rep, rIdx) => {
            lines.push(
              `${rIdx + 1}. **${rep.authorName || 'User'}** (${rep.handle || ''})${includeMetadata && rep.timestamp ? ` *${rep.timestamp}*` : ''}:`
            );
            lines.push(`   ${(rep.text || '').replace(/\n/g, '\n   ')}`);
            if (includeMultimedia && rep.media && rep.media.length > 0) {
              rep.media.forEach((rm) => {
                const mediaUrl = rm.url || rm.mp4Url;
                if (mediaUrl) lines.push(`   - *Attachment:* ${mediaUrl}`);
              });
            }
          });
        }
      }

      lines.push('\n---');
    });

    return {
      type: 'x',
      title,
      url,
      metadata: { tweetCount: tweets.length, isList, isThread: false },
      content: lines.join('\n')
    };
  }

  root.__COPYALL_UTILS__ = {
    parseVttToText,
    formatTimestampMs,
    nodeToMarkdown,
    domToMarkdown,
    formatTweetBody,
    buildXExtractionResult
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
