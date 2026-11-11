/**
 * CopyAll AI - MAIN World Page Bridge
 * Intercepts 𝕏 GraphQL timelines, captures full tweet metadata, multimedia,
 * polls, link cards, and deep comments; intercepts video .vtt subtitles;
 * and controls YouTube transcript engagement panels.
 */

(function () {
  if (window.__COPYALL_BRIDGE_LOADED__) return;
  window.__COPYALL_BRIDGE_LOADED__ = true;
  document.documentElement.setAttribute('data-copyall-bridge', 'active');

  // ==========================================
  // Global 𝕏 Data Store
  // ==========================================
  const xStore = {
    tweets: new Map(),             // id -> RichTweetObject
    repliesByParentId: new Map(),  // parentId -> Map<replyId, RichTweetObject>
    subtitlesByUrl: new Map(),     // vttUrl -> rawVttText
    subtitlesByTweetId: new Map(), // tweetId -> rawVttText
    auth: {
      bearerToken: 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA',
      csrfToken: '',
      tweetDetailQueryId: 'zPkGq6I8p_138lYvT7eYeg', // fallback standard queryId
      tweetDetailFeatures: null
    }
  };
  window.__COPYALL_X_STORE__ = xStore;

  // Read initial ct0 cookie
  const ct0Match = document.cookie.match(/ct0=([^;]+)/);
  if (ct0Match) {
    xStore.auth.csrfToken = ct0Match[1].trim();
  }

  // ==========================================
  // Helper: Normalize 𝕏 GraphQL Tweet Object
  // ==========================================
  function normalizeGraphQLTweet(raw) {
    if (!raw) return null;
    const tweetObj = raw.tweet || raw;
    if (!tweetObj.rest_id) return null;

    const id = tweetObj.rest_id;
    const legacy = tweetObj.legacy || {};
    const core = tweetObj.core || {};
    const userLegacy = core.user_results?.result?.legacy || core.user_results?.result?.core || {};

    const authorName = userLegacy.name || 'Anonymous';
    const handle = userLegacy.screen_name ? `@${userLegacy.screen_name}` : '';
    const conversationId = legacy.conversation_id_str || id;
    const inReplyToStatusId = legacy.in_reply_to_status_id_str || '';
    const inReplyToScreenName = legacy.in_reply_to_screen_name ? `@${legacy.in_reply_to_screen_name}` : '';
    const timestamp = legacy.created_at || '';

    // Full un-truncated text (prefer note_tweet)
    let fullText =
      tweetObj.note_tweet?.note_tweet_results?.result?.text ||
      legacy.full_text ||
      '';

    // Replace t.co URLs with expanded_url
    const urlEntities = [
      ...(legacy.entities?.urls || []),
      ...(tweetObj.note_tweet?.note_tweet_results?.result?.entity_set?.urls || [])
    ];
    urlEntities.forEach(u => {
      if (u.url && u.expanded_url) {
        fullText = fullText.split(u.url).join(u.expanded_url);
      }
    });

    // Metrics
    const metrics = {
      replies: legacy.reply_count || 0,
      retweets: legacy.retweet_count || 0,
      likes: legacy.favorite_count || 0,
      bookmarks: legacy.bookmark_count || 0,
      views: tweetObj.views?.count || ''
    };

    // Multimedia (Photos, Videos, GIFs)
    const mediaList = [];
    const rawMedia = legacy.extended_entities?.media || legacy.entities?.media || [];

    rawMedia.forEach(m => {
      if (m.type === 'photo') {
        mediaList.push({
          type: 'photo',
          url: m.media_url_https ? `${m.media_url_https}?format=jpg&name=large` : '',
          altText: m.ext_alt_text || ''
        });
      } else if (m.type === 'video' || m.type === 'animated_gif') {
        const variants = m.video_info?.variants || [];
        const mp4Variants = variants
          .filter(v => v.content_type === 'video/mp4' && v.bitrate)
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

        const mp4Url = mp4Variants.length > 0 ? mp4Variants[0].url : (variants[0]?.url || '');
        const vttUrls = variants.filter(v => v.url && v.url.includes('.vtt')).map(v => v.url);

        mediaList.push({
          type: m.type === 'animated_gif' ? 'gif' : 'video',
          mp4Url,
          posterUrl: m.media_url_https || '',
          durationSec: Math.round((m.video_info?.duration_millis || 0) / 1000),
          altText: m.ext_alt_text || '',
          vttUrls
        });
      }
    });

    // Link Preview Card
    let card = null;
    if (tweetObj.card?.legacy) {
      const bindingVals = tweetObj.card.legacy.binding_values || [];
      const getBindVal = (key) => {
        const item = bindingVals.find(b => b.key === key);
        return item?.value?.string_value || item?.value?.image_value?.url || '';
      };

      const cardTitle = getBindVal('title');
      const cardDesc = getBindVal('description');
      const cardUrl = getBindVal('card_url') || getBindVal('vanity_url');
      const cardDomain = getBindVal('vanity_url');
      const cardImage = getBindVal('thumbnail_image_original') || getBindVal('photo_image_full_size_large');

      if (cardTitle || cardUrl) {
        card = {
          title: cardTitle,
          description: cardDesc,
          domain: cardDomain,
          url: cardUrl,
          imageUrl: cardImage
        };
      }
    }

    // Poll Data
    let poll = null;
    if (tweetObj.card?.legacy?.name?.includes('poll')) {
      const bindingVals = tweetObj.card.legacy.binding_values || [];
      const choices = [];
      for (let i = 1; i <= 4; i++) {
        const labelItem = bindingVals.find(b => b.key === `choice${i}_label`);
        const countItem = bindingVals.find(b => b.key === `choice${i}_count`);
        if (labelItem?.value?.string_value) {
          choices.push({
            label: labelItem.value.string_value,
            count: countItem?.value?.string_value || '0'
          });
        }
      }
      if (choices.length > 0) {
        poll = { choices };
      }
    }

    // Quoted Tweet
    let quotedTweet = null;
    const quotedRaw = tweetObj.quoted_status_result?.result;
    if (quotedRaw) {
      quotedTweet = normalizeGraphQLTweet(quotedRaw);
    }

    return {
      id,
      conversationId,
      inReplyToStatusId,
      inReplyToScreenName,
      authorName,
      handle,
      timestamp,
      text: fullText,
      metrics,
      media: mediaList,
      card,
      poll,
      quotedTweet,
      permalink: `https://x.com/${handle.replace('@', '')}/status/${id}`
    };
  }

  // ==========================================
  // Helper: Recursive GraphQL Tree Parser
  // ==========================================
  function parseGraphQLTree(node) {
    if (!node || typeof node !== 'object') return;

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        parseGraphQLTree(node[i]);
      }
      return;
    }

    if (node.__typename === 'Tweet' || node.__typename === 'TweetWithVisibilityResults') {
      try {
        const normalized = normalizeGraphQLTweet(node);
        if (normalized && normalized.id) {
          xStore.tweets.set(normalized.id, normalized);

          // If this is a reply, link it to the parent post
          if (normalized.inReplyToStatusId) {
            let parentMap = xStore.repliesByParentId.get(normalized.inReplyToStatusId);
            if (!parentMap) {
              parentMap = new Map();
              xStore.repliesByParentId.set(normalized.inReplyToStatusId, parentMap);
            }
            parentMap.set(normalized.id, normalized);
          }
          if (normalized.conversationId && normalized.conversationId !== normalized.id) {
            let convMap = xStore.repliesByParentId.get(normalized.conversationId);
            if (!convMap) {
              convMap = new Map();
              xStore.repliesByParentId.set(normalized.conversationId, convMap);
            }
            convMap.set(normalized.id, normalized);
          }
        }
      } catch (err) {}
    }

    for (const key of Object.keys(node)) {
      if (typeof node[key] === 'object' && node[key] !== null) {
        parseGraphQLTree(node[key]);
      }
    }
  }

  // ==========================================
  // Non-destructive Fetch & XHR Interceptor
  // ==========================================
  try {
    const origFetch = window.fetch;
    window.fetch = async function (...args) {
      const resp = await origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        const options = args[1] || {};

        // Capture Auth headers from outgoing requests
        if (options.headers) {
          const authH = options.headers['authorization'] || options.headers['Authorization'];
          if (authH) xStore.auth.bearerToken = authH;
          const csrfH = options.headers['x-csrf-token'] || options.headers['X-Csrf-Token'];
          if (csrfH) xStore.auth.csrfToken = csrfH;
        }

        // Intercept 𝕏 GraphQL Timeline Responses
        if (url && url.includes('/i/api/graphql/')) {
          if (url.includes('/TweetDetail')) {
            const qMatch = url.match(/\/i\/api\/graphql\/([^/]+)\/TweetDetail/);
            if (qMatch) xStore.auth.tweetDetailQueryId = qMatch[1];
            try {
              const u = new URL(url, location.href);
              const feat = u.searchParams.get('features');
              if (feat) xStore.auth.tweetDetailFeatures = feat;
            } catch (e) {}
          }

          const clone = resp.clone();
          clone.json().then(data => {
            parseGraphQLTree(data);
          }).catch(() => {});
        }

        // Intercept Subtitles / WebVTT
        if (url && (url.includes('.vtt') || url.includes('timedtext') || url.includes('/subtitles/'))) {
          const clone = resp.clone();
          clone.text().then(text => {
            if (text && (text.includes('WEBVTT') || text.includes('timedtext') || text.includes('<transcript>'))) {
              xStore.subtitlesByUrl.set(url, text);
            }
          }).catch(() => {});
        }
      } catch (e) {}
      return resp;
    };

    const origXHROpen = XMLHttpRequest.prototype.open;
    const origXHRSend = XMLHttpRequest.prototype.send;
    const origXHRSetHeader = XMLHttpRequest.prototype.setRequestHeader;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__copyall_url = url;
      return origXHROpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
      if (header.toLowerCase() === 'x-csrf-token') xStore.auth.csrfToken = value;
      if (header.toLowerCase() === 'authorization') xStore.auth.bearerToken = value;
      return origXHRSetHeader.call(this, header, value);
    };

    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('load', () => {
        try {
          const url = this.__copyall_url || '';
          if (url.includes('/i/api/graphql/')) {
            if (url.includes('/TweetDetail')) {
              const qMatch = url.match(/\/i\/api\/graphql\/([^/]+)\/TweetDetail/);
              if (qMatch) xStore.auth.tweetDetailQueryId = qMatch[1];
            }
            try {
              const data = JSON.parse(this.responseText);
              parseGraphQLTree(data);
            } catch (e) {}
          } else if (url.includes('.vtt') || url.includes('timedtext')) {
            const text = this.responseText;
            if (text && (text.includes('WEBVTT') || text.includes('timedtext'))) {
              xStore.subtitlesByUrl.set(url, text);
            }
          }
        } catch (e) {}
      });
      return origXHRSend.apply(this, args);
    };
  } catch (e) {}

  // ==========================================
  // Deep List Comments Fetcher (Authenticated GraphQL)
  // ==========================================
  async function fetchCommentsForTweetIds(tweetIds, maxPosts = 20) {
    const csrf = xStore.auth.csrfToken || document.cookie.match(/ct0=([^;]+)/)?.[1] || '';
    if (!csrf) return;

    const queryId = xStore.auth.tweetDetailQueryId || 'zPkGq6I8p_138lYvT7eYeg';
    const features = xStore.auth.tweetDetailFeatures || JSON.stringify({
      rweb_tipjar_consumption_enabled: true,
      responsive_web_graphql_exclude_directive_enabled: true,
      verified_phone_label_enabled: false,
      creator_subscriptions_tweet_preview_api_enabled: true,
      responsive_web_graphql_timeline_navigation_enabled: true,
      responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
      communities_web_enable_tweet_community_results_fetch: true,
      c9s_tweet_anatomy_moderator_badge_enabled: true,
      articles_preview_enabled: true,
      responsive_web_edit_tweet_api_enabled: true,
      graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
      view_counts_everywhere_api_enabled: true,
      longform_notetweets_consumption_enabled: true,
      responsive_web_twitter_article_tweet_consumption_enabled: true,
      tweet_awards_web_tipping_enabled: false,
      freedom_of_speech_not_reached_appeal_enabled: true,
      standardized_nudges_misinfo: true,
      tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
      rweb_video_timestamps_enabled: true,
      longform_notetweets_rich_text_read_enabled: true,
      longform_notetweets_inline_media_enabled: true,
      responsive_web_enhance_cards_enabled: false
    });

    let fetchedCount = 0;
    for (const tweetId of tweetIds) {
      if (fetchedCount >= maxPosts) break;
      const existingReplies = xStore.repliesByParentId.get(tweetId);
      if (existingReplies && existingReplies.size > 0) continue; // Already have replies

      try {
        const variables = JSON.stringify({
          focalTweetId: tweetId,
          with_rux_injections: false,
          includePromotedContent: true,
          withCommunity: true,
          withQuickPromoteEligibilityTweetFields: true,
          withBirdwatchNotes: true,
          withVoice: true,
          withV2Timeline: true
        });

        const reqUrl = `/i/api/graphql/${queryId}/TweetDetail?variables=${encodeURIComponent(variables)}&features=${encodeURIComponent(features)}`;
        const resp = await window.fetch(reqUrl, {
          headers: {
            'authorization': xStore.auth.bearerToken,
            'x-csrf-token': csrf,
            'x-twitter-active-user': 'yes',
            'x-twitter-client-language': 'en'
          },
          credentials: 'include'
        });

        if (resp.ok) {
          const data = await resp.json();
          parseGraphQLTree(data);
          fetchedCount++;
        }
      } catch (err) {}

      // Gentle pause to respect rate limits
      await new Promise(r => setTimeout(r, 300));
    }
  }

  // ==========================================
  // Synchronize Store to DOM Script Tag & Articles
  // ==========================================
  function syncStoreDump() {
    try {
      const tweetsArr = Array.from(xStore.tweets.values()).map(t => {
        const repliesMap = xStore.repliesByParentId.get(t.id);
        const replies = repliesMap ? Array.from(repliesMap.values()) : [];
        return {
          ...t,
          replies,
          videoTranscript: xStore.subtitlesByTweetId.get(t.id) || ''
        };
      });

      let dumpEl = document.getElementById('copyall-x-store-dump');
      if (!dumpEl) {
        dumpEl = document.createElement('script');
        dumpEl.id = 'copyall-x-store-dump';
        dumpEl.type = 'application/json';
        document.documentElement.appendChild(dumpEl);
      }
      dumpEl.textContent = JSON.stringify(tweetsArr);
    } catch (e) {}
  }

  // Inspect visible articles to attach fiber/store metadata
  function inspectXTweets() {
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    articles.forEach(art => {
      try {
        const timeEl = art.querySelector('time');
        const permalink = timeEl ? timeEl.closest('a')?.href || '' : '';
        const idMatch = permalink.match(/\/status\/(\d+)/);
        const tweetId = idMatch ? idMatch[1] : '';

        // If in xStore, attach directly
        if (tweetId && xStore.tweets.has(tweetId)) {
          const t = xStore.tweets.get(tweetId);
          const repliesMap = xStore.repliesByParentId.get(tweetId);
          const replies = repliesMap ? Array.from(repliesMap.values()) : [];
          art.setAttribute('data-copyall-x-meta', JSON.stringify({ ...t, replies }));
          return;
        }

        // Fallback: Inspect React Fiber
        const key = Object.keys(art).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
        if (!key) return;

        let node = art[key];
        let tweetData = null;
        let steps = 0;
        while (node && steps < 35) {
          const props = node.memoizedProps || node.pendingProps;
          if (props) {
            if (props.tweet) { tweetData = props.tweet; break; }
            if (props.result?.tweet) { tweetData = props.result.tweet; break; }
          }
          node = node.return || node.child;
          steps++;
        }

        if (tweetData) {
          const norm = normalizeGraphQLTweet(tweetData);
          if (norm && norm.id) {
            xStore.tweets.set(norm.id, norm);
            const repliesMap = xStore.repliesByParentId.get(norm.id);
            const replies = repliesMap ? Array.from(repliesMap.values()) : [];
            art.setAttribute('data-copyall-x-meta', JSON.stringify({ ...norm, replies }));
          }
        }
      } catch (e) {}
    });
  }

  // YouTube Transcript Panel Opener
  function openYouTubeTranscriptPanel() {
    try {
      const expandBtn = document.querySelector('tp-yt-paper-button#expand, #description-inline-expander #expand, button#expand');
      if (expandBtn && expandBtn.offsetParent !== null) expandBtn.click();

      const panel = document.querySelector('ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]');
      if (panel) panel.setAttribute('visibility', 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED');

      const transcriptBtn = document.querySelector('ytd-video-description-transcript-section-renderer button, button[aria-label*="transcript" i]');
      if (transcriptBtn) transcriptBtn.click();
    } catch (e) {}
  }

  // ==========================================
  // Message Listener
  // ==========================================
  window.addEventListener('message', async (event) => {
    if (!event.data || typeof event.data !== 'object') return;
    const { action, tweetIds } = event.data;

    if (action === 'COPYALL_INSPECT_X_TWEETS') {
      inspectXTweets();
      syncStoreDump();
      window.postMessage({ action: 'COPYALL_INSPECT_X_TWEETS_DONE' }, '*');
    } else if (action === 'COPYALL_FETCH_COMMENTS') {
      if (Array.isArray(tweetIds) && tweetIds.length > 0) {
        await fetchCommentsForTweetIds(tweetIds);
        syncStoreDump();
      }
      window.postMessage({ action: 'COPYALL_FETCH_COMMENTS_DONE' }, '*');
    } else if (action === 'COPYALL_SYNC_X_STORE') {
      syncStoreDump();
      window.postMessage({ action: 'COPYALL_SYNC_X_STORE_DONE' }, '*');
    } else if (action === 'COPYALL_YT_OPEN_TRANSCRIPT') {
      openYouTubeTranscriptPanel();
      window.postMessage({ action: 'COPYALL_YT_OPEN_TRANSCRIPT_DONE' }, '*');
    }
  });

  // Initial inspection pass
  if (location.hostname.includes('twitter.com') || location.hostname.includes('x.com')) {
    setTimeout(inspectXTweets, 500);
  }
})();
