/**
 * CopyAll AI - MAIN World Page Bridge
 * Runs in the webpage context to access React Fiber, Polymer internals,
 * video textTracks, and intercept .vtt / timedtext subtitle streams.
 */

(function () {
  if (window.__COPYALL_BRIDGE_LOADED__) return;
  window.__COPYALL_BRIDGE_LOADED__ = true;

  // Subtitle cache for VTT and timedtext streams
  window.__COPYALL_SUBTITLE_CACHE__ = window.__COPYALL_SUBTITLE_CACHE__ || new Map();

  // 1. Non-destructive network interceptor for .vtt / captions
  try {
    const origFetch = window.fetch;
    window.fetch = async function (...args) {
      const resp = await origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        if (url && (url.includes('.vtt') || url.includes('timedtext') || url.includes('/subtitles/'))) {
          const clone = resp.clone();
          clone.text().then(text => {
            if (text && (text.includes('WEBVTT') || text.includes('timedtext') || text.includes('<transcript>'))) {
              window.__COPYALL_SUBTITLE_CACHE__.set(url, text);
            }
          }).catch(() => {});
        }
      } catch (e) {}
      return resp;
    };

    const origXHROpen = XMLHttpRequest.prototype.open;
    const origXHRSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this.__copyall_url = url;
      return origXHROpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('load', () => {
        try {
          const url = this.__copyall_url || '';
          if (url && (url.includes('.vtt') || url.includes('timedtext') || url.includes('/subtitles/'))) {
            const text = this.responseText;
            if (text && (text.includes('WEBVTT') || text.includes('timedtext') || text.includes('<transcript>'))) {
              window.__COPYALL_SUBTITLE_CACHE__.set(url, text);
            }
          }
        } catch (e) {}
      });
      return origXHRSend.apply(this, args);
    };
  } catch (e) {}

  // 2. Inspect 𝕏 (Twitter) React Fiber tree for Tweet & Video metadata
  function inspectXTweets() {
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    articles.forEach(art => {
      try {
        const key = Object.keys(art).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
        if (!key) return;

        let node = art[key];
        let tweetData = null;

        // Traverse fiber upwards/downwards to find tweet object
        let steps = 0;
        while (node && steps < 40) {
          const props = node.memoizedProps || node.pendingProps;
          if (props) {
            if (props.tweet) {
              tweetData = props.tweet;
              break;
            }
            if (props.result?.tweet) {
              tweetData = props.result.tweet;
              break;
            }
            if (props.item?.itemContent?.tweet_results?.result) {
              tweetData = props.item.itemContent.tweet_results.result;
              break;
            }
          }
          node = node.return || node.child;
          steps++;
        }

        const meta = {
          fullText: '',
          noteTweetText: '',
          vttUrls: [],
          mp4Url: '',
          mediaKeys: []
        };

        if (tweetData) {
          // Extract note_tweet (long-form un-truncated text)
          const noteText =
            tweetData.note_tweet?.note_tweet_results?.result?.text ||
            tweetData.tweet?.note_tweet?.note_tweet_results?.result?.text;
          if (noteText) meta.noteTweetText = noteText;

          // Legacy full text
          const legText = tweetData.legacy?.full_text || tweetData.tweet?.legacy?.full_text;
          if (legText) meta.fullText = legText;

          // Search media entities for videos & captions
          const media =
            tweetData.legacy?.extended_entities?.media ||
            tweetData.legacy?.entities?.media ||
            tweetData.tweet?.legacy?.extended_entities?.media ||
            [];

          media.forEach(m => {
            if (m.video_info) {
              // Direct MP4 stream (pick highest bitrate)
              const variants = m.video_info.variants || [];
              const mp4s = variants
                .filter(v => v.content_type === 'video/mp4' && v.bitrate)
                .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
              if (mp4s.length > 0) meta.mp4Url = mp4s[0].url;

              // Subtitles/captions
              variants.forEach(v => {
                if (v.url && v.url.includes('.vtt')) {
                  meta.vttUrls.push(v.url);
                }
              });
            }
          });
        }

        // Check HTML5 video elements inside the tweet for active textTracks
        const videoEl = art.querySelector('video');
        if (videoEl) {
          try {
            if (videoEl.textTracks && videoEl.textTracks.length > 0) {
              for (let i = 0; i < videoEl.textTracks.length; i++) {
                const track = videoEl.textTracks[i];
                if (track.cues && track.cues.length > 0) {
                  const cuesText = Array.from(track.cues).map(c => c.text).filter(Boolean).join(' ');
                  if (cuesText) {
                    meta.textTrackCues = cuesText;
                    break;
                  }
                }
              }
            }
          } catch (e) {}
        }

        // Check window subtitle cache for any matching URLs
        for (const [subUrl, content] of window.__COPYALL_SUBTITLE_CACHE__.entries()) {
          if (!meta.vttUrls.includes(subUrl)) {
            meta.vttUrls.push(subUrl);
          }
        }

        art.setAttribute('data-copyall-x-meta', JSON.stringify(meta));
      } catch (err) {}
    });
  }

  // 3. YouTube MAIN-World Bridge: Programmatically open transcript panel
  function openYouTubeTranscriptPanel() {
    try {
      // Step A: Expand description if collapsed
      const expandBtn = document.querySelector('tp-yt-paper-button#expand, #description-inline-expander #expand, button#expand');
      if (expandBtn && expandBtn.offsetParent !== null) {
        expandBtn.click();
      }

      // Step B: Trigger engagement panel directly via Polymer attribute
      const panel = document.querySelector('ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]');
      if (panel) {
        panel.setAttribute('visibility', 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED');
      }

      // Step C: Click show transcript button in DOM
      const transcriptBtn = document.querySelector('ytd-video-description-transcript-section-renderer button, button[aria-label*="transcript" i], button[aria-label*="ტრანსკრიპტ" i], button[aria-label*="расшифровк" i]');
      if (transcriptBtn) {
        transcriptBtn.click();
      }
    } catch (e) {}
  }

  // Message dispatcher
  window.addEventListener('message', (event) => {
    if (!event.data || typeof event.data !== 'object') return;
    const { action } = event.data;

    if (action === 'COPYALL_INSPECT_X_TWEETS') {
      inspectXTweets();
      window.postMessage({ action: 'COPYALL_INSPECT_X_TWEETS_DONE' }, '*');
    } else if (action === 'COPYALL_YT_OPEN_TRANSCRIPT') {
      openYouTubeTranscriptPanel();
      window.postMessage({ action: 'COPYALL_YT_OPEN_TRANSCRIPT_DONE' }, '*');
    }
  });

  // Initial inspection pass
  if (location.hostname.includes('twitter.com') || location.hostname.includes('x.com')) {
    inspectXTweets();
  }
})();
