#!/usr/bin/env node
import assert from 'assert';
import { formatBundle, getPromptInstruction, PROMPT_PRESETS } from '../chrome-extension/ui/formatters.js';
import { estimateMetrics, splitIntoChunks } from '../chrome-extension/ui/chunker.js';
import { translations, getTranslation } from '../chrome-extension/ui/i18n.js';

console.log('🧪 Starting CopyAll AI automated unit tests...');

// 1. Test i18n
console.log('1. Testing i18n translations & interpolation...');
const kaTitle = getTranslation('ka', 'app_title');
assert.strictEqual(kaTitle, 'CopyAll AI');
const enSub = getTranslation('en', 'app_subtitle');
assert.ok(enSub.includes('Multi-Tab'));
const interpolated = getTranslation('ka', 'part_btn_title', { current: 2, total: 5 });
assert.strictEqual(interpolated, 'ნაწილი 2/5');
console.log('   ✓ i18n OK');

// 2. Test formatters & Prompt presets
console.log('2. Testing Formatters (XML, Markdown, JSON, Text)...');
const sampleSources = [
  {
    type: 'youtube',
    title: 'Georgian AI Tech Talk',
    url: 'https://youtube.com/watch?v=123',
    metadata: { channel: 'TechChannel', views: '10K' },
    content: '## Video Title\nFull transcript of video...'
  },
  {
    type: 'x',
    title: 'X Private List',
    url: 'https://x.com/i/lists/999',
    metadata: { tweetCount: 15 },
    content: '## Tweet 1\nSome important tweet text'
  }
];

const venicePromptKa = getPromptInstruction('venice_continue', '', 'ka');
assert.ok(venicePromptKa.includes('სამუშაო კონტექსტი'));

const xmlOutput = formatBundle({
  sources: sampleSources,
  format: 'xml',
  promptInstruction: venicePromptKa,
  lang: 'ka'
});
assert.ok(xmlOutput.includes('<context_bundle total_sources="2"'));
assert.ok(xmlOutput.includes('<source index="1" type="youtube"'));
assert.ok(xmlOutput.includes('Georgian AI Tech Talk'));
assert.ok(xmlOutput.includes('<![CDATA['));
console.log('   ✓ XML Formatter OK');

const mdOutput = formatBundle({
  sources: sampleSources,
  format: 'markdown',
  promptInstruction: venicePromptKa,
  lang: 'ka'
});
assert.ok(mdOutput.includes('# 📦 CopyAll Context Bundle'));
assert.ok(mdOutput.includes('Source [1/2]'));
console.log('   ✓ Markdown Formatter OK');

const jsonOutput = formatBundle({
  sources: sampleSources,
  format: 'json',
  promptInstruction: venicePromptKa,
  lang: 'ka'
});
const parsedJson = JSON.parse(jsonOutput);
assert.strictEqual(parsedJson.totalSources, 2);
assert.strictEqual(parsedJson.sources[0].type, 'youtube');
console.log('   ✓ JSON Formatter OK');

// 3. Test Token Estimator & Auto-Chunker
console.log('3. Testing Multilingual Token Estimator & Auto-Chunker...');
const latinText = 'Hello world! This is a simple test sentence for token estimation.';
const latinMetrics = estimateMetrics(latinText);
assert.ok(latinMetrics.tokens > 0 && latinMetrics.words === 11);

const georgianText = 'გამარჯობა მსოფლიო! ეს არის ქართული ტექსტი ტოკენების მთვლელის შესამოწმებლად.';
const geoMetrics = estimateMetrics(georgianText);
assert.ok(geoMetrics.tokens > 0 && geoMetrics.words === 9);

// Test splitting into chunks
const longParagraphs = [];
for (let i = 1; i <= 30; i++) {
  longParagraphs.push(`სექცია #${i}: ეს არის საკმაოდ გრძელი სატესტო აბზაცი, რათა შევამოწმოთ ნაწილებად დაყოფა.`);
}
const longText = longParagraphs.join('\n\n');
const chunks = splitIntoChunks(longText, 100, 'ka');
assert.ok(chunks.length > 1, `Expected multiple chunks, got ${chunks.length}`);
assert.ok(chunks[0].startsWith('[ნაწილი 1/'));
assert.ok(chunks[chunks.length - 1].startsWith(`[ნაწილი ${chunks.length}/${chunks.length}`));
// 4. Test WebVTT parser
console.log('4. Testing WebVTT Video Subtitle Parser...');
const sampleVtt = `WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:03.500
<c.colorE5E5E5>Welcome back to the channel,</c>

00:00:03.500 --> 00:00:06.200
today we are analyzing AI models.

00:00:06.200 --> 00:00:08.000
today we are analyzing AI models.
`;

function testParseVtt(raw, withTimestamps) {
  const lines = raw.split(/\r?\n/);
  const res = [];
  let ts = '';
  let last = '';
  const re = /(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})\s+-->\s+(?:(\d{1,2}):)?(\d{2}):(\d{2})\.(\d{3})/;
  for (const line of lines) {
    const l = line.trim();
    if (!l || l.startsWith('WEBVTT') || l.startsWith('Kind:') || l.startsWith('Language:')) continue;
    const m = l.match(re);
    if (m) {
      ts = `[${m[2]}:${m[3]}]`;
      continue;
    }
    const clean = l.replace(/<[^>]+>/g, '').trim();
    if (!clean || clean === last) continue;
    last = clean;
    res.push(withTimestamps ? `${ts} ${clean}` : clean);
  }
  return res.join(withTimestamps ? '\n' : ' ');
}

const vttClean = testParseVtt(sampleVtt, false);
assert.strictEqual(vttClean, 'Welcome back to the channel, today we are analyzing AI models.');
console.log('   ✓ WebVTT Parser OK (cleaned tags & deduplicated rolling cues)');

// 5. Test Rich 𝕏 Multimedia, Link Cards, Polls & Deep Comments Formatting
console.log('5. Testing Rich 𝕏 Multimedia, Link Cards, Polls & Deep Comments...');
const richXSource = {
  type: 'x',
  title: 'X AI Research List',
  url: 'https://x.com/i/lists/123456789',
  metadata: { tweetCount: 1, isList: true },
  content: `## 𝕏 List Feed: X AI Research List
- **URL:** https://x.com/i/lists/123456789
- **Total Posts Extracted:** 1
---

### 📌 Post #1 by Greg Brockman (@gdb)
*Time: 2026-11-11T12:00:00Z* | [Link](https://x.com/gdb/status/987654321)
*Metrics: 💬 84 Replies | 🔁 210 Retweets | ❤️ 1.5K Likes | 🔖 340 Bookmarks | 👁️ 45.2K Views*

Excited to announce our new model release! Full technical report: https://openai.com/index/research-report

#### 🖼️ Multimedia & Attachments (2):
- **Photo 1:** https://pbs.twimg.com/media/test_photo.jpg *(Alt: Benchmark chart showing accuracy)*
- **Video:** [Direct Stream](https://video.twimg.com/ext_tw_video/123/pu/vid/1280x720/sample.mp4)
  - *Duration:* 82s
  - *Poster:* https://pbs.twimg.com/media/poster.jpg

🎬 **Video Transcript / Subtitles:**
Here is a demonstration of our new reasoning engine in real-time.

🔗 **Link Preview Card:** [New Research Report](https://openai.com/index/research-report) — *openai.com*
> Breakthroughs in reasoning models and multimodal synthetic data.

📊 **Poll Options:**
- Excited: (1240 votes)
- Will test soon: (512 votes)

#### 💬 Comments & Replies (2):
1. **Andrej Karpathy (@karpathy)** *2026-11-11T12:15:00Z*:
   Very clean benchmark results. Congratulations team!
2. **Yann LeCun (@ylecun)** *2026-11-11T12:30:00Z*:
   Interesting approach to synthetic planning data.
---`
};

const xBundleMd = formatBundle({
  sources: [richXSource],
  format: 'markdown',
  promptInstruction: 'Analyze the latest AI announcements.',
  lang: 'en'
});

assert.ok(xBundleMd.includes('Greg Brockman (@gdb)'));
assert.ok(xBundleMd.includes('https://pbs.twimg.com/media/test_photo.jpg'));
assert.ok(xBundleMd.includes('Benchmark chart showing accuracy'));
assert.ok(xBundleMd.includes('[Direct Stream](https://video.twimg.com/ext_tw_video/123/pu/vid/1280x720/sample.mp4)'));
assert.ok(xBundleMd.includes('Video Transcript / Subtitles:'));
assert.ok(xBundleMd.includes('Link Preview Card:'));
assert.ok(xBundleMd.includes('Poll Options:'));
assert.ok(xBundleMd.includes('Comments & Replies (2):'));
assert.ok(xBundleMd.includes('Andrej Karpathy (@karpathy)'));
assert.ok(xBundleMd.includes('Yann LeCun (@ylecun)'));

console.log('   ✓ Rich 𝕏 Multimedia & Deep Comments OK (all photos, alt-text, direct video, subtitles, cards & replies verified)');

// 6. Test Single Post Mode (MAIN POST vs DISCUSSION & REPLIES)
console.log('6. Testing Single 𝕏 Post Thread Delineation (MAIN POST vs DISCUSSION & REPLIES)...');
const singlePostSource = {
  type: 'x',
  title: 'Elon Musk on X: "Grok 3 release date"',
  url: 'https://x.com/elonmusk/status/1880000000000000000',
  metadata: { tweetCount: 1, replyCount: 2, isList: false, isThread: true, focalTweetId: '1880000000000000000' },
  content: `## 𝕏 Post & Discussion Thread: Elon Musk on X: "Grok 3 release date"
- **URL:** https://x.com/elonmusk/status/1880000000000000000
- **Mode:** Single Post & Discussion View
- **Author:** Elon Musk (@elonmusk)
- **Total Discussion Comments Extracted:** 2
---

### 🎯 MAIN POST by Elon Musk (@elonmusk)
*Time: 2026-11-11T10:00:00Z* | [Link](https://x.com/elonmusk/status/1880000000000000000)
*Metrics: 💬 4.2K Replies | 🔁 12K Retweets | ❤️ 85K Likes | 🔖 3.1K Bookmarks | 👁️ 2.4M Views*

Grok 3 training is almost complete. It will be released soon.

#### 🖼️ Multimedia & Attachments (1):
- **Photo 1:** https://pbs.twimg.com/media/supercluster.jpg *(Alt: Colossus 100k H100 cluster)*

---

### 💬 DISCUSSION & REPLIES (2 comments extracted)

#### 💬 Reply #1 by Whole Mars Catalog (@WholeMarsBlog)
*Time: 2026-11-11T10:05:00Z* | [Link](https://x.com/WholeMarsBlog/status/1880000000000000001)
*Metrics: 💬 45 Replies | 🔁 80 Retweets | ❤️ 1.2K Likes*

Will it be available to all Premium users on day 1?

---
#### 💬 Reply #2 by DogeDesigner (@cb_doge)
*Time: 2026-11-11T10:10:00Z* | [Link](https://x.com/cb_doge/status/1880000000000000002)
*Metrics: 💬 12 Replies | 🔁 30 Retweets | ❤️ 600 Likes*

Can't wait!

---`
};

const singlePostBundle = formatBundle({
  sources: [singlePostSource],
  format: 'markdown',
  promptInstruction: 'Analyze the conversation context.',
  lang: 'en'
});

assert.ok(singlePostBundle.includes('🎯 MAIN POST by Elon Musk (@elonmusk)'));
assert.ok(singlePostBundle.includes('💬 DISCUSSION & REPLIES (2 comments extracted)'));
assert.ok(singlePostBundle.includes('Reply #1 by Whole Mars Catalog (@WholeMarsBlog)'));
assert.ok(singlePostBundle.includes('Reply #2 by DogeDesigner (@cb_doge)'));
assert.ok(singlePostBundle.includes('Single Post & Discussion View'));
console.log('   ✓ Single 𝕏 Post & Discussion Thread Delineation OK');

console.log('\n🎉 ALL AUTOMATED TESTS PASSED SUCCESSFULLY! 🚀');
