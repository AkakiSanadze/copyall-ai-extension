/**
 * CopyAll AI - Production Module & Extractor Verification Suite
 * Zero-dependency Node ESM verification runner (`node scripts/verify-extractors.mjs`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { translations, getTranslation } from '../chrome-extension/ui/i18n.js';
import { DEFAULT_SETTINGS, buildExtractionOptions } from '../chrome-extension/ui/settings.js';
import { formatBundle, getPromptInstruction } from '../chrome-extension/ui/formatters.js';
import { estimateMetrics, splitIntoChunks } from '../chrome-extension/ui/chunker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function runTest(name, fn) {
  try {
    fn();
    console.log(`✅ PASS: ${name}`);
  } catch (err) {
    console.error(`❌ FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

// ==========================================
// 1. i18n Key Parity & Interpolation
// ==========================================
runTest('i18n: ka & en dictionaries have identical key sets and valid interpolation', () => {
  const kaKeys = Object.keys(translations.ka).sort();
  const enKeys = Object.keys(translations.en).sort();
  assert.deepEqual(kaKeys, enKeys, 'Mismatch between ka and en i18n keys');

  for (const k of kaKeys) {
    assert.ok(typeof translations.ka[k] === 'string' && translations.ka[k].length > 0, `Empty ka key: ${k}`);
    assert.ok(typeof translations.en[k] === 'string' && translations.en[k].length > 0, `Empty en key: ${k}`);
  }

  assert.equal(getTranslation('en', 'toast_copied_part', { num: 2, total: 5 }), 'Part 2/5 copied to clipboard! ✅');
  assert.equal(getTranslation('ka', 'x_status_harvesting', { count: 42 }), 'მიმდინარეობს შეგროვება ⚡ (42)');
});

// ==========================================
// 2. Settings Defaults & X Limit Cap Mapping
// ==========================================
runTest('settings: Infinity xTargetLimit maps to 500 one-click cap and preserves flags', () => {
  const optsDefault = buildExtractionOptions(DEFAULT_SETTINGS);
  assert.equal(optsDefault.xTargetCount, 500);
  assert.equal(optsDefault.includeMetadata, true);
  assert.equal(optsDefault.xIncludeMultimedia, true);
  assert.equal(optsDefault.xVideoTranscripts, true);

  const optsCustom = buildExtractionOptions({
    ...DEFAULT_SETTINGS,
    xTargetLimit: '100',
    includeMetadata: false,
    xIncludeMultimedia: false,
    xVideoTranscripts: false,
    ytMaxComments: 200
  });
  assert.equal(optsCustom.xTargetCount, 100);
  assert.equal(optsCustom.includeMetadata, false);
  assert.equal(optsCustom.xIncludeMultimedia, false);
  assert.equal(optsCustom.xVideoTranscripts, false);
  assert.equal(optsCustom.ytMaxComments, 200);
});

// ==========================================
// 3. Formatters: CDATA Escaping & Metadata Flag
// ==========================================
runTest('formatters: escapes ]]> inside XML CDATA and respects includeMetadata toggle', () => {
  const sampleSources = [
    {
      type: 'web',
      title: 'Test & <Page>',
      url: 'https://example.com/article?a=1&b=2',
      content: 'Before ]]> After\nSecond line'
    }
  ];

  const xmlWithMeta = formatBundle({
    sources: sampleSources,
    format: 'xml',
    promptInstruction: 'Summarize cleanly.',
    lang: 'en',
    includeMetadata: true
  });
  assert.ok(xmlWithMeta.includes('<source index="1" type="web" url="https://example.com/article?a=1&amp;b=2">'));
  assert.ok(xmlWithMeta.includes('<title>Test &amp; &lt;Page&gt;</title>'));
  assert.ok(xmlWithMeta.includes(']]]]><![CDATA[>'));
  assert.ok(!xmlWithMeta.includes('<![CDATA[\nBefore ]]> After'));

  const xmlNoMeta = formatBundle({
    sources: sampleSources,
    format: 'xml',
    promptInstruction: '',
    lang: 'en',
    includeMetadata: false
  });
  assert.ok(!xmlNoMeta.includes('url="'));
  assert.ok(!xmlNoMeta.includes('<title>'));

  const mdNoMeta = formatBundle({
    sources: sampleSources,
    format: 'markdown',
    promptInstruction: '',
    lang: 'en',
    includeMetadata: false
  });
  assert.ok(!mdNoMeta.includes('**URL:**'));

  const jsonParsed = JSON.parse(
    formatBundle({
      sources: sampleSources,
      format: 'json',
      promptInstruction: 'Analyze',
      lang: 'en',
      includeMetadata: false
    })
  );
  assert.equal(jsonParsed.sources.length, 1);
  assert.equal(jsonParsed.sources[0].url, undefined);
  assert.equal(getPromptInstruction('custom', 'My custom ask', 'en'), 'My custom ask');
});

// ==========================================
// 4. Chunker: Unicode Counting & Oversized Single-Paragraph Split
// ==========================================
runTest('chunker: counts code points accurately and keeps oversized chunks under maxTokens', () => {
  const emojiMetrics = estimateMetrics('😀 𝕏 hello');
  assert.equal(emojiMetrics.chars, 9);
  assert.equal(emojiMetrics.words, 3);

  // Single massive 60,000-char unbroken block with no double newlines
  const hugeParagraph = 'Sentence with several clear words inside it for testing chunking bounds. '.repeat(850);
  const maxTokens = 2000;
  const chunks = splitIntoChunks(hugeParagraph, maxTokens, 'en');

  assert.ok(chunks.length > 5, `Expected multiple chunks, got ${chunks.length}`);
  for (const chunk of chunks) {
    const tokens = estimateMetrics(chunk).tokens;
    assert.ok(
      tokens <= maxTokens,
      `Chunk exceeded maxTokens budget (${tokens} > ${maxTokens})`
    );
  }
});

// ==========================================
// 5. Real content-utils.js: VTT, Timestamps, domToMarkdown & buildXExtractionResult
// ==========================================
function loadContentUtils() {
  const code = fs.readFileSync(path.join(ROOT, 'chrome-extension/content/content-utils.js'), 'utf8');
  const sandbox = {
    globalThis: {},
    URL
  };
  vm.runInNewContext(code, sandbox, { filename: 'content-utils.js' });
  return sandbox.globalThis.__COPYALL_UTILS__;
}

function makeMockNode({ nodeType = 1, tagName = 'DIV', textContent = '', attrs = {}, children = [] } = {}) {
  const node = {
    nodeType,
    tagName,
    textContent,
    className: attrs.class || '',
    id: attrs.id || '',
    childNodes: children,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name);
    },
    querySelectorAll() {
      return [];
    },
    querySelector(sel) {
      if (sel === 'code') {
        return children.find((c) => c.tagName === 'CODE') || null;
      }
      return null;
    }
  };
  return node;
}

runTest('content-utils: parseVttToText & formatTimestampMs work on real production helpers', () => {
  const utils = loadContentUtils();

  const vtt = [
    'WEBVTT',
    'Kind: captions',
    '',
    'NOTE comment block ignored',
    '',
    '00:00:01.000 --> 00:00:03.500 align:start',
    'Hello <00:00:01.500><c>world</c> from &amp; testing',
    '',
    '00:00:03.500 --> 00:00:05.000',
    'Hello world from & testing',
    '',
    '00:01:05.200 --> 00:01:08.000',
    'Second subtitle line'
  ].join('\n');

  assert.equal(utils.parseVttToText(vtt, false), 'Hello world from & testing Second subtitle line');
  const withTs = utils.parseVttToText(vtt, true);
  assert.ok(withTs.includes('[00:01] Hello world from & testing'));
  assert.ok(withTs.includes('[01:05] Second subtitle line'));

  assert.equal(utils.formatTimestampMs(0), '[00:00]');
  assert.equal(utils.formatTimestampMs(65000), '[01:05]');
  assert.equal(utils.formatTimestampMs(3665000), '[1:01:05]');
});

runTest('content-utils: domToMarkdown strips UI buttons and formats headings/code fences', () => {
  const utils = loadContentUtils();

  const root = makeMockNode({
    tagName: 'DIV',
    children: [
      makeMockNode({
        tagName: 'H2',
        children: [makeMockNode({ nodeType: 3, textContent: 'Section Title' })]
      }),
      makeMockNode({
        tagName: 'BUTTON',
        children: [makeMockNode({ nodeType: 3, textContent: 'Copy code' })]
      }),
      makeMockNode({
        tagName: 'PRE',
        children: [
          makeMockNode({
            tagName: 'CODE',
            attrs: { class: 'language-js' },
            textContent: 'const x = 1;'
          })
        ]
      }),
      makeMockNode({
        tagName: 'P',
        children: [makeMockNode({ nodeType: 3, textContent: 'Clean paragraph text.' })]
      })
    ]
  });

  const md = utils.domToMarkdown(root, { includeLinks: true, includeTables: true }, 'https://example.com');
  assert.ok(md.includes('## Section Title'));
  assert.ok(md.includes('```js\nconst x = 1;\n```'));
  assert.ok(md.includes('Clean paragraph text.'));
  assert.ok(!md.includes('Copy code'));
});

runTest('content-utils: buildXExtractionResult respects multimedia/transcript toggles & thread filtering', () => {
  const utils = loadContentUtils();
  const sampleTweets = [
    {
      id: '100',
      conversationId: '100',
      authorName: 'Alice',
      handle: '@alice',
      permalink: 'https://x.com/alice/status/100',
      timestamp: '2026-01-01T10:00:00Z',
      displayTime: 'Jan 1',
      text: 'Main tweet body',
      metrics: { likes: '12', replies: '2', retweets: '1', bookmarks: '0', views: '300' },
      media: [{ type: 'photo', url: 'https://pbs.twimg.com/img.jpg', altText: 'chart' }],
      card: { title: 'Spec', url: 'https://example.com/spec', domain: 'example.com' },
      videoTranscript: 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nSpoken audio',
      replies: [
        {
          id: '101',
          conversationId: '100',
          authorName: 'Bob',
          handle: '@bob',
          text: 'Great point',
          timestamp: '2026-01-01T10:05:00Z',
          media: []
        }
      ]
    },
    {
      id: '101',
      conversationId: '100',
      inReplyToId: '100',
      authorName: 'Bob',
      handle: '@bob',
      text: 'Great point',
      timestamp: '2026-01-01T10:05:00Z',
      media: []
    },
    {
      id: '999',
      conversationId: '999',
      authorName: 'Recommended Noise',
      handle: '@other',
      text: 'Who to follow noise tweet',
      timestamp: '2026-01-01T09:00:00Z',
      media: []
    }
  ];

  // Timeline with multimedia & transcripts disabled
  const timelineDisabled = utils.buildXExtractionResult({
    tweets: sampleTweets,
    focalTweetId: null,
    title: 'Feed',
    url: 'https://x.com/home',
    isList: false,
    options: {
      includeMetadata: true,
      xIncludeMultimedia: false,
      xVideoTranscripts: false,
      xFetchListComments: true
    }
  });
  assert.ok(!timelineDisabled.content.includes('Multimedia & Attachments'));
  assert.ok(!timelineDisabled.content.includes('Link Preview Card'));
  assert.ok(!timelineDisabled.content.includes('Spoken audio'));
  assert.ok(timelineDisabled.content.includes('Main tweet body'));

  // Focal status thread isolates focal tweet + discussion replies and excludes unrelated tweets
  const threadEnabled = utils.buildXExtractionResult({
    tweets: sampleTweets,
    focalTweetId: '100',
    title: 'Alice post',
    url: 'https://x.com/alice/status/100',
    isList: false,
    options: {
      includeMetadata: true,
      xIncludeMultimedia: true,
      xVideoTranscripts: true,
      xFetchListComments: true
    }
  });
  assert.equal(threadEnabled.metadata.isThread, true);
  assert.equal(threadEnabled.metadata.focalTweetId, '100');
  assert.ok(threadEnabled.content.includes('Main tweet body'));
  assert.ok(threadEnabled.content.includes('Spoken audio'));
  assert.ok(threadEnabled.content.includes('Great point'));
  assert.ok(!threadEnabled.content.includes('Who to follow noise tweet'));
});

// ==========================================
// 6. Real page-bridge.js: GraphQL Normalization, Route Isolation & VTT Matching
// ==========================================
function loadPageBridgeInternals() {
  const code = fs.readFileSync(path.join(ROOT, 'chrome-extension/content/page-bridge.js'), 'utf8');
  const mockEl = () => ({
    setAttribute() {},
    remove() {}
  });
  const doc = {
    documentElement: { setAttribute() {}, removeAttribute() {} },
    body: null,
    head: null,
    cookie: '',
    getElementById: () => null,
    createElement: mockEl,
    querySelectorAll: () => []
  };
  const win = {
    location: { href: 'https://x.com/i/lists/123', hostname: 'x.com', pathname: '/i/lists/123' },
    history: { pushState() {}, replaceState() {} },
    fetch: async () => ({ clone: () => ({ text: async () => '' }), text: async () => '' }),
    XMLHttpRequest: function MockXHR() {},
    addEventListener() {},
    postMessage() {}
  };
  win.XMLHttpRequest.prototype = {
    open() {},
    setRequestHeader() {},
    send() {}
  };

  const sandbox = {
    globalThis: {},
    window: win,
    document: doc,
    location: win.location,
    history: win.history,
    XMLHttpRequest: win.XMLHttpRequest,
    fetch: win.fetch,
    setTimeout,
    clearTimeout,
    URL
  };
  sandbox.globalThis.window = win;
  vm.runInNewContext(code, sandbox, { filename: 'page-bridge.js' });
  return sandbox.globalThis.__COPYALL_BRIDGE_INTERNALS__;
}

runTest('page-bridge: normalizes GraphQL tweets, links VTT subtitles, and isolates addToRoute: false', () => {
  const internals = loadPageBridgeInternals();
  const { normalizeGraphQLTweet, parseGraphQLTree, matchCachedSubtitlesToTweet, xStore } = internals;

  const vttUrl = 'https://video.twimg.com/amplify_video/555123456/pl/en.vtt';
  const rawTweet = {
    __typename: 'Tweet',
    rest_id: '555123456',
    core: {
      user_results: {
        result: {
          legacy: { name: 'Ada Lovelace', screen_name: 'ada' }
        }
      }
    },
    note_tweet: {
      note_tweet_results: {
        result: { text: 'Full untruncated long-form note tweet text!' }
      }
    },
    legacy: {
      full_text: 'Truncated...',
      created_at: 'Thu Jan 01 12:00:00 +0000 2026',
      reply_count: 3,
      retweet_count: 4,
      favorite_count: 10,
      entities: { urls: [] },
      extended_entities: {
        media: [
          {
            type: 'video',
            media_key: '13_999888',
            media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/999/img.jpg',
            video_info: {
              duration_millis: 12000,
              variants: [
                { content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/vid/555123456/720.mp4' },
                { content_type: 'text/vtt', url: vttUrl }
              ]
            }
          }
        ]
      }
    }
  };

  const normalized = normalizeGraphQLTweet(rawTweet);
  assert.ok(normalized);
  assert.equal(normalized.id, '555123456');
  assert.equal(normalized.handle, '@ada');
  assert.equal(normalized.text, 'Full untruncated long-form note tweet text!');
  assert.equal(normalized.media.length, 1);
  assert.equal(normalized.media[0].durationSec, 12);

  // VTT subtitle matching (including query-string tolerance)
  xStore.subtitlesByUrl.set(
    `${vttUrl}?tag=16`,
    'WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nVideo caption matched'
  );
  matchCachedSubtitlesToTweet(normalized);
  const matchedVtt = xStore.subtitlesByTweetId.get('555123456');
  assert.ok(matchedVtt && matchedVtt.includes('Video caption matched'));

  // Feed ingestion adds to routeTweetIds
  parseGraphQLTree({ data: { result: rawTweet } }, { addToRoute: true });
  assert.equal(xStore.routeTweetIds.has('555123456'), true);

  // Background TweetDetail reply fetch with addToRoute: false does NOT pollute routeTweetIds
  const replyTweet = {
    __typename: 'Tweet',
    rest_id: '777888999',
    core: {
      user_results: { result: { legacy: { name: 'Commenter', screen_name: 'reply_user' } } }
    },
    legacy: {
      full_text: 'Background fetched reply',
      in_reply_to_status_id_str: '555123456',
      created_at: 'Thu Jan 01 12:05:00 +0000 2026'
    }
  };

  parseGraphQLTree({ data: { result: replyTweet } }, { addToRoute: false });
  assert.equal(xStore.tweets.has('777888999'), true);
  assert.equal(xStore.routeTweetIds.has('777888999'), false);
  assert.equal(xStore.repliesByParentId.get('555123456').has('777888999'), true);
});
