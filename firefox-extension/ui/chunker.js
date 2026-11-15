/**
 * CopyAll AI - Token Estimator & Smart Auto-Chunker Module
 * Multilingual BPE token estimator (Georgian Unicode & Latin aware).
 */

const HEADER_RESERVE_TOKENS = 60;

export function estimateMetrics(text) {
  if (!text) {
    return { chars: 0, words: 0, tokens: 0 };
  }

  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;

  let asciiCount = 0;
  let unicodeCount = 0;

  // Iterate by Unicode code point so surrogate pairs (e.g. emojis) are not double-counted
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code <= 127) {
      asciiCount++;
    } else {
      unicodeCount++;
    }
  }

  const chars = asciiCount + unicodeCount;
  // Realistic BPE Token estimation: ~4 chars/token for ASCII, ~2 chars/token for Georgian/Unicode
  const tokens = Math.ceil(asciiCount / 4 + unicodeCount / 2);

  return { chars, words, tokens };
}

/**
 * Splits a single oversized block that exceeds `budget` tokens into smaller segments,
 * cascading through line breaks -> sentences -> words -> hard character chunks.
 */
function splitOversizedSegment(segment, budget) {
  if (estimateMetrics(segment).tokens <= budget) {
    return [segment];
  }

  const strategies = [
    { regex: /\n/, joiner: '\n' },
    { regex: /(?<=[.!?])\s+/, joiner: ' ' },
    { regex: /\s+/, joiner: ' ' }
  ];

  for (const { regex, joiner } of strategies) {
    const pieces = segment.split(regex).filter(Boolean);
    if (pieces.length <= 1) continue;

    const result = [];
    let current = '';

    for (const piece of pieces) {
      if (estimateMetrics(piece).tokens > budget) {
        if (current) {
          result.push(current);
          current = '';
        }
        // Recurse with finer separator or character split
        const subParts = splitOversizedSegment(piece, budget);
        result.push(...subParts);
        continue;
      }

      const candidate = current ? `${current}${joiner}${piece}` : piece;
      if (estimateMetrics(candidate).tokens > budget && current) {
        result.push(current);
        current = piece;
      } else {
        current = candidate;
      }
    }

    if (current) result.push(current);
    return result;
  }

  // Final fallback: split by code points so no chunk ever exceeds budget
  const chars = Array.from(segment);
  const result = [];
  let buf = '';
  for (const ch of chars) {
    const candidate = buf + ch;
    if (estimateMetrics(candidate).tokens > budget && buf) {
      result.push(buf);
      buf = ch;
    } else {
      buf = candidate;
    }
  }
  if (buf) result.push(buf);
  return result;
}

export function splitIntoChunks(fullText, maxTokens = Infinity, lang = 'ka') {
  if (!fullText) return [];
  if (maxTokens === Infinity || maxTokens <= 0) {
    return [fullText];
  }

  const totalMetrics = estimateMetrics(fullText);
  if (totalMetrics.tokens <= maxTokens) {
    return [fullText];
  }

  // Reserve space for the part-header synchronization prompt
  const budget = Math.max(64, maxTokens - HEADER_RESERVE_TOKENS);

  // Split by double line breaks (paragraphs/sections)
  const paragraphs = fullText.split(/\n\n+/);
  const rawChunks = [];
  let currentText = '';

  for (const para of paragraphs) {
    if (estimateMetrics(para).tokens > budget) {
      if (currentText) {
        rawChunks.push(currentText);
        currentText = '';
      }
      rawChunks.push(...splitOversizedSegment(para, budget));
      continue;
    }

    const testText = currentText ? `${currentText}\n\n${para}` : para;
    if (estimateMetrics(testText).tokens > budget && currentText) {
      rawChunks.push(currentText);
      currentText = para;
    } else {
      currentText = testText;
    }
  }

  if (currentText) {
    rawChunks.push(currentText);
  }

  const N = rawChunks.length;
  if (N <= 1) return rawChunks;

  // Wrap chunks with LLM multi-part synchronization instructions
  return rawChunks.map((chunk, index) => {
    const partNum = index + 1;
    const isLast = partNum === N;

    let header = '';
    if (lang === 'ka') {
      header = !isLast
        ? `[ნაწილი ${partNum}/${N} — ჯერ არ დაიწყო ანალიზი. უბრალოდ დამიდასტურე "მივიღე ნაწილი ${partNum}/${N}" და დაელოდე დარჩენილ ნაწილებს]\n\n`
        : `[ნაწილი ${N}/${N} — ყველა ნაწილი მიღებულია! კონტექსტი სრულია. გთხოვ, დაიწყო სრული ანალიზი]\n\n`;
    } else {
      header = !isLast
        ? `[PART ${partNum} OF ${N} — DO NOT ANALYZE YET. Just reply "Received Part ${partNum}/${N}" and wait for the remaining parts.]\n\n`
        : `[PART ${N} OF ${N} — ALL PARTS RECEIVED. You now have the complete context. Please proceed with the full analysis.]\n\n`;
    }

    return `${header}${chunk}`;
  });
}
