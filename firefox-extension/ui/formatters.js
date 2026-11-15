/**
 * CopyAll AI - Formatters & Prompt Templates Module
 * Supports XML (LLM-Best), Markdown, JSON, Plain Text, and Preset Instructions.
 */

export const PROMPT_PRESETS = {
  venice_continue: {
    ka: 'ქვემოთ მოცემულია ჩემი სამუშაო კონტექსტი და წყაროები (ან წინა AI სესიის ისტორია). გთხოვ, სრულად გაეცნო ამ ინფორმაციას, შეინარჩუნო ყველა დეტალი და მზად იყო მუშაობის გასაგრძელებლად იმ ადგილიდან, სადაც შევჩერდით:',
    en: 'Below is my work context and source material (or previous AI session history). Please analyze all information thoroughly, retain all details, and continue assisting me seamlessly from where we left off:'
  },
  deep_analysis: {
    ka: 'გთხოვ, სიღრმისეულად გააანალიზო ქვემოთ მოცემული წყაროები. გამოყავი მთავარი ფაქტები, ძირითადი არგუმენტები, საერთო ტრენდები, შესაძლო წინააღმდეგობები და გააკეთე სტრუქტურირებული შემაჯამებელი დასკვნა:',
    en: 'Please conduct a deep, rigorous multi-source analysis of the material below. Identify key facts, central arguments, emerging trends, contradictions, and provide a structured synthesis:'
  },
  youtube_summary: {
    ka: 'გააანალიზე ამ YouTube ვიდეოს ტრანსკრიპტი, აღწერა და აუდიტორიის კომენტარები. ჩამოაყალიბე მთავარი თეზისები, დროის კოდების მიხედვით საკვანძო მომენტები და კომენტარების საერთო განწყობა/რეაქციები:',
    en: 'Analyze the YouTube video transcript, description, and audience comments below. Extract core takeaways, timestamped highlights, and summarize audience sentiment and notable perspectives:'
  },
  x_list_intel: {
    ka: 'ქვემოთ მოცემულია 𝕏 (Twitter)-ის სიიდან/ფიდიდან შეგროვებული პოსტები. გააანალიზე მთავარი ნარატივები, ყველაზე მნიშვნელოვანი სიახლეები, ავტორების პოზიციები და გამოყავი მთავარი ინსაითები:',
    en: 'Below are posts collected from an 𝕏 (Twitter) list/feed. Analyze dominant narratives, breaking updates, notable author stances, and extract high-signal insights:'
  }
};

export function getPromptInstruction(presetKey, customPrompt, lang = 'ka') {
  if (presetKey === 'none') return '';
  if (presetKey === 'custom') return customPrompt?.trim() || '';
  const preset = PROMPT_PRESETS[presetKey];
  if (!preset) return '';
  return preset[lang] || preset.en || '';
}

export function formatBundle({
  sources,
  format = 'xml',
  promptInstruction = '',
  lang = 'ka',
  includeMetadata = true
}) {
  if (!sources || sources.length === 0) return '';
  const now = new Date().toISOString();

  switch (format) {
    case 'xml':
      return formatXML(sources, promptInstruction, now, includeMetadata);
    case 'json':
      return formatJSON(sources, promptInstruction, now, includeMetadata);
    case 'text':
      return formatPlainText(sources, promptInstruction, now, includeMetadata);
    case 'markdown':
    default:
      return formatMarkdown(sources, promptInstruction, now, lang, includeMetadata);
  }
}

function escapeXML(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapCDATA(str) {
  // Split any "]]>" sequence so CDATA blocks remain strictly valid XML
  const safe = String(str ?? '').replace(/\]\]>/g, ']]]]><![CDATA[>');
  return `<![CDATA[\n${safe}\n]]>`;
}

function formatXML(sources, instruction, timestamp, includeMetadata) {
  const lines = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  const dateAttr = includeMetadata ? ` generated_at="${timestamp}"` : '';
  lines.push(`<context_bundle total_sources="${sources.length}"${dateAttr}>`);

  if (instruction) {
    lines.push(`  <instruction>`);
    lines.push(wrapCDATA(instruction));
    lines.push(`  </instruction>`);
  }

  lines.push(`  <sources>`);
  sources.forEach((src, idx) => {
    const typeAttr = ` type="${escapeXML(src.type || 'web')}"`;
    const urlAttr = includeMetadata ? ` url="${escapeXML(src.url || '')}"` : '';
    lines.push(`    <source index="${idx + 1}"${typeAttr}${urlAttr}>`);
    if (includeMetadata) {
      lines.push(`      <title>${escapeXML(src.title || 'Untitled')}</title>`);
      if (src.metadata) {
        lines.push(`      <metadata>${escapeXML(JSON.stringify(src.metadata))}</metadata>`);
      }
    }
    lines.push(`      <content>`);
    lines.push(wrapCDATA(src.content || ''));
    lines.push(`      </content>`);
    lines.push(`    </source>`);
  });
  lines.push(`  </sources>`);
  lines.push(`</context_bundle>`);

  return lines.join('\n');
}

function formatMarkdown(sources, instruction, timestamp, lang, includeMetadata) {
  const parts = [];

  if (instruction) {
    parts.push(`> 💡 **AI Instruction:**\n> ${instruction.replace(/\n/g, '\n> ')}\n`);
    parts.push(`---\n`);
  }

  if (includeMetadata) {
    const locale = lang === 'ka' ? 'ka-GE' : 'en-US';
    parts.push(
      `# 📦 CopyAll Context Bundle (${sources.length} Sources)\n*Generated: ${new Date(timestamp).toLocaleString(locale)}*\n`
    );
  } else {
    parts.push(`# 📦 CopyAll Context Bundle (${sources.length} Sources)\n`);
  }

  sources.forEach((src, idx) => {
    parts.push(`\n---\n`);
    if (includeMetadata) {
      parts.push(`## 📌 Source [${idx + 1}/${sources.length}]: ${src.title || 'Untitled'}`);
      parts.push(`- **URL:** ${src.url || 'N/A'}`);
      parts.push(`- **Type:** ${src.type || 'Web'}`);
    } else {
      parts.push(`## 📌 Source [${idx + 1}/${sources.length}]`);
    }
    parts.push(`\n${src.content || ''}\n`);
  });

  return parts.join('\n');
}

function formatJSON(sources, instruction, timestamp, includeMetadata) {
  const payload = {
    ...(includeMetadata ? { generatedAt: timestamp } : {}),
    totalSources: sources.length,
    instruction: instruction || null,
    sources: sources.map((s, idx) => ({
      index: idx + 1,
      type: s.type || 'web',
      ...(includeMetadata
        ? {
            title: s.title || '',
            url: s.url || '',
            metadata: s.metadata || {}
          }
        : {}),
      content: s.content || ''
    }))
  };
  return JSON.stringify(payload, null, 2);
}

function formatPlainText(sources, instruction, timestamp, includeMetadata) {
  const lines = [];
  if (instruction) {
    lines.push(`=== AI INSTRUCTION ===\n${instruction}\n`);
    lines.push('=================================================================\n');
  }

  lines.push(
    includeMetadata
      ? `COPYALL CONTEXT BUNDLE - ${sources.length} Sources (${timestamp})\n`
      : `COPYALL CONTEXT BUNDLE - ${sources.length} Sources\n`
  );

  sources.forEach((s, idx) => {
    lines.push(`\n=================================================================`);
    if (includeMetadata) {
      lines.push(`SOURCE ${idx + 1}: ${s.title || 'Untitled'}`);
      lines.push(`URL: ${s.url || ''}`);
      lines.push(`TYPE: ${s.type || 'web'}`);
    } else {
      lines.push(`SOURCE ${idx + 1}`);
    }
    lines.push(`=================================================================\n`);
    lines.push(s.content || '');
    lines.push('\n');
  });

  return lines.join('\n');
}
