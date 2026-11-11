/**
 * CopyAll AI - Token Estimator & Smart Auto-Chunker Module
 * Multilingual BPE token estimator (Georgian Unicode & Latin aware).
 */

export function estimateMetrics(text) {
  if (!text) {
    return { chars: 0, words: 0, tokens: 0 };
  }

  const chars = text.length;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  // Count ASCII vs Unicode/Georgian chars
  let asciiCount = 0;
  let unicodeCount = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 127) {
      asciiCount++;
    } else {
      unicodeCount++;
    }
  }

  // Realistic BPE Token estimation: ~4 chars/token for ASCII, ~2 chars/token for Georgian/Unicode
  const tokens = Math.ceil(asciiCount / 4 + unicodeCount / 2);

  return { chars, words, tokens };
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

  // Split by double line breaks (paragraphs/sections)
  const paragraphs = fullText.split(/\n\n+/);
  const rawChunks = [];
  let currentParagraphs = [];
  let currentText = '';

  for (const para of paragraphs) {
    const testText = currentText ? `${currentText}\n\n${para}` : para;
    const testMetrics = estimateMetrics(testText);

    if (testMetrics.tokens > maxTokens && currentParagraphs.length > 0) {
      rawChunks.push(currentText);
      currentParagraphs = [para];
      currentText = para;
    } else {
      currentParagraphs.push(para);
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
