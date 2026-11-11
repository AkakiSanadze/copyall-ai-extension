/**
 * CopyAll AI - Main UI Controller
 * Orchestrates i18n, tab management, extraction, formatting, chunking, and export.
 */

import { translations, getTranslation } from './i18n.js';
import { formatBundle, getPromptInstruction } from './formatters.js';
import { estimateMetrics, splitIntoChunks } from './chunker.js';

const api = typeof browser !== 'undefined' ? browser : chrome;

// State
let currentLang = 'ka';
let allTabs = [];
let selectedTabIds = new Set();
let activeFilter = 'all';
let searchQuery = '';
let lastExtractedSources = [];
let lastCompiledText = '';
let lastChunks = [];

// DOM Elements
const el = {
  langKa: document.getElementById('lang-ka'),
  langEn: document.getElementById('lang-en'),
  btnOpenSidebar: document.getElementById('btn-open-sidebar'),
  chkAlwaysSidebar: document.getElementById('chk-always-sidebar'),
  filterPills: document.querySelectorAll('.filter-pill'),
  tabSearch: document.getElementById('tab-search'),
  btnSelectAll: document.getElementById('btn-select-all'),
  btnDeselectAll: document.getElementById('btn-deselect-all'),
  btnRefreshTabs: document.getElementById('btn-refresh-tabs'),
  tabsList: document.getElementById('tabs-list'),

  // Drawers & Platforms
  drawerX: document.getElementById('drawer-x'),
  xHarvesterBadge: document.getElementById('x-harvester-badge'),
  btnXStart: document.getElementById('btn-x-start'),
  btnXPause: document.getElementById('btn-x-pause'),
  btnXStop: document.getElementById('btn-x-stop'),
  btnXClear: document.getElementById('btn-x-clear'),
  selXLimit: document.getElementById('sel-x-limit'),
  xLiveStatusText: document.getElementById('x-live-status-text'),
  optXAutoScroll: document.getElementById('opt-x-autoscroll'),
  optXComments: document.getElementById('opt-x-comments'),
  optXMultimedia: document.getElementById('opt-x-multimedia'),
  optXVideoTranscript: document.getElementById('opt-x-video-transcript'),

  // YouTube & General options
  drawerYoutube: document.getElementById('drawer-youtube'),
  btnYtOpenTranscript: document.getElementById('btn-yt-open-transcript'),
  optYtTranscript: document.getElementById('opt-yt-transcript'),
  optYtTimestamps: document.getElementById('opt-yt-timestamps'),
  optYtDesc: document.getElementById('opt-yt-desc'),
  optYtComments: document.getElementById('opt-yt-comments'),
  selYtMaxComments: document.getElementById('sel-yt-max-comments'),
  optCleanNoise: document.getElementById('opt-clean-noise'),
  optIncludeLinks: document.getElementById('opt-include-links'),
  optIncludeTables: document.getElementById('opt-include-tables'),
  optMetadataHeader: document.getElementById('opt-metadata-header'),

  // Formatting & Prompts
  selOutputFormat: document.getElementById('sel-output-format'),
  selPromptPreset: document.getElementById('sel-prompt-preset'),
  customPromptContainer: document.getElementById('custom-prompt-container'),
  txtCustomPrompt: document.getElementById('txt-custom-prompt'),
  selChunkLimit: document.getElementById('sel-chunk-limit'),

  // Metrics & Chunks
  metricTabs: document.getElementById('metric-tabs'),
  metricChars: document.getElementById('metric-chars'),
  metricWords: document.getElementById('metric-words'),
  metricTokens: document.getElementById('metric-tokens'),
  chunksPillContainer: document.getElementById('chunks-pill-container'),

  // Preview & Actions
  txtPreview: document.getElementById('txt-preview'),
  previewSizeBadge: document.getElementById('preview-size-badge'),
  btnExtractCopy: document.getElementById('btn-extract-copy'),
  btnSendVenice: document.getElementById('btn-send-venice'),
  btnDownloadFile: document.getElementById('btn-download-file'),
  toastNotify: document.getElementById('toast-notify'),
  toastText: document.getElementById('toast-text')
};

// ==========================================
// Initialization
// ==========================================
async function init() {
  // Load saved language and sidebar preferences
  const stored = await api.storage.local.get(['copyall_lang', 'alwaysOpenSidebar', 'customPrompt']);
  if (stored.copyall_lang) {
    currentLang = stored.copyall_lang;
  }
  if (stored.alwaysOpenSidebar) {
    el.chkAlwaysSidebar.checked = true;
  }
  if (stored.customPrompt) {
    el.txtCustomPrompt.value = stored.customPrompt;
  }

  // Detect mode (popup or sidebar)
  const urlParams = new URLSearchParams(window.location.search);
  const isSidebar = urlParams.get('mode') === 'sidebar' || window.innerWidth > 500;
  if (isSidebar) {
    el.btnOpenSidebar.style.display = 'none';
  }

  applyTranslations();
  setupEventListeners();
  await refreshTabs();
  checkActiveTabPlatform();
}

// ==========================================
// i18n & Translations
// ==========================================
function applyTranslations() {
  el.langKa.classList.toggle('active', currentLang === 'ka');
  el.langEn.classList.toggle('active', currentLang === 'en');

  // Text contents
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    node.textContent = getTranslation(currentLang, key);
  });

  // Placeholders
  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    const key = node.getAttribute('data-i18n-placeholder');
    node.placeholder = getTranslation(currentLang, key);
  });
}

function setLanguage(lang) {
  currentLang = lang;
  api.storage.local.set({ copyall_lang: lang });
  applyTranslations();
  recompileBundlePreview();
}

// ==========================================
// Toast Notification
// ==========================================
let toastTimer = null;
function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  el.toastText.textContent = message;
  el.toastNotify.classList.remove('hidden');

  toastTimer = setTimeout(() => {
    el.toastNotify.classList.add('hidden');
  }, 3000);
}

// ==========================================
// Tabs Management
// ==========================================
async function refreshTabs() {
  const response = await api.runtime.sendMessage({ action: 'GET_ALL_TABS' });
  if (response && response.success) {
    allTabs = response.tabs;

    // By default, select the currently active tab if none selected yet
    if (selectedTabIds.size === 0) {
      const activeTab = allTabs.find((t) => t.active);
      if (activeTab && activeTab.scriptable) {
        selectedTabIds.add(activeTab.id);
      } else if (allTabs.length > 0 && allTabs[0].scriptable) {
        selectedTabIds.add(allTabs[0].id);
      }
    }

    renderTabsList();
    updateMetricsDisplay();
  }
}

function getTabCategory(url) {
  const lower = (url || '').toLowerCase();
  if (lower.includes('youtube.com')) return 'youtube';
  if (lower.includes('twitter.com') || lower.includes('x.com')) return 'x';
  if (
    lower.includes('venice.ai') ||
    lower.includes('chatgpt.com') ||
    lower.includes('openai.com') ||
    lower.includes('claude.ai') ||
    lower.includes('gemini.google.com') ||
    lower.includes('deepseek.com') ||
    lower.includes('perplexity.ai')
  ) {
    return 'ai';
  }
  return 'web';
}

function renderTabsList() {
  el.tabsList.innerHTML = '';

  const filtered = allTabs.filter((tab) => {
    const cat = getTabCategory(tab.url);
    if (activeFilter === 'active' && !tab.active) return false;
    if (activeFilter === 'youtube' && cat !== 'youtube') return false;
    if (activeFilter === 'x' && cat !== 'x') return false;
    if (activeFilter === 'ai' && cat !== 'ai') return false;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchTitle = (tab.title || '').toLowerCase().includes(q);
      const matchUrl = (tab.url || '').toLowerCase().includes(q);
      if (!matchTitle && !matchUrl) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    const emptyNotice = document.createElement('div');
    emptyNotice.style.cssText = 'padding: 12px; text-align: center; color: var(--text-dim); font-size: 11px;';
    emptyNotice.textContent = currentLang === 'ka' ? 'ტაბები არ მოიძებნა' : 'No tabs found';
    el.tabsList.appendChild(emptyNotice);
    return;
  }

  filtered.forEach((tab) => {
    const card = document.createElement('div');
    const isSelected = selectedTabIds.has(tab.id);
    const cat = getTabCategory(tab.url);

    card.className = `tab-card ${isSelected ? 'selected' : ''} ${tab.active ? 'active-tab' : ''}`;

    let badgeClass = 'badge-web';
    let badgeText = getTranslation(currentLang, 'tab_badge_web');
    if (cat === 'youtube') {
      badgeClass = 'badge-youtube';
      badgeText = getTranslation(currentLang, 'tab_badge_yt');
    } else if (cat === 'x') {
      badgeClass = 'badge-x';
      badgeText = getTranslation(currentLang, 'tab_badge_x');
    } else if (cat === 'ai') {
      badgeClass = 'badge-ai';
      badgeText = getTranslation(currentLang, 'tab_badge_ai');
    }

    let domain = '';
    try {
      domain = new URL(tab.url).hostname;
    } catch (e) {
      domain = tab.url;
    }

    const defaultFavicon =
      'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🌐</text></svg>';
    const favSrc = tab.favIconUrl || defaultFavicon;

    card.innerHTML = `
      <input type="checkbox" class="tab-checkbox" ${isSelected ? 'checked' : ''} ${!tab.scriptable ? 'disabled' : ''}>
      <img src="${favSrc}" class="tab-favicon" onerror="this.src='${defaultFavicon}'">
      <div class="tab-info">
        <span class="tab-title" title="${tab.title || ''}">${tab.title || 'Untitled'}</span>
        <span class="tab-domain">${domain}</span>
      </div>
      <span class="tab-badge ${badgeClass}">${badgeText}</span>
    `;

    // Click on card toggles selection
    card.addEventListener('click', (e) => {
      if (!tab.scriptable) return;
      if (e.target.tagName.toLowerCase() !== 'input') {
        const chk = card.querySelector('.tab-checkbox');
        chk.checked = !chk.checked;
      }
      if (selectedTabIds.has(tab.id)) {
        selectedTabIds.delete(tab.id);
        card.classList.remove('selected');
      } else {
        selectedTabIds.add(tab.id);
        card.classList.add('selected');
      }
      updateMetricsDisplay();
    });

    el.tabsList.appendChild(card);
  });
}

let xPollInterval = null;

function checkActiveTabPlatform() {
  const activeTab = allTabs.find((t) => t.active);
  if (!activeTab) return;
  const cat = getTabCategory(activeTab.url);

  if (cat === 'x') {
    el.drawerX.open = true;
    queryXStatus(activeTab.id);
    if (!xPollInterval) {
      xPollInterval = setInterval(() => {
        if (el.drawerX.open) queryXStatus(activeTab.id);
      }, 1200);
    }
  } else if (cat === 'youtube') {
    el.drawerYoutube.open = true;
    if (xPollInterval) {
      clearInterval(xPollInterval);
      xPollInterval = null;
    }
  }
}

// ==========================================
// 𝕏 Live Harvester Interactions
// ==========================================
async function queryXStatus(tabId) {
  try {
    api.tabs.sendMessage(tabId, { action: 'PING_STATUS' }, (res) => {
      if (res && res.harvester) {
        updateXUI(res.harvester);
      }
    });
  } catch (e) {}
}

function updateXUI(status) {
  const count = status?.count || 0;
  el.xHarvesterBadge.textContent = `${count} Posts`;
  if (status?.isHarvesting) {
    el.xLiveStatusText.textContent = currentLang === 'ka' ? `მიმდინარეობს შეგროვება ⚡ (${count})` : `Harvesting in progress ⚡ (${count})`;
    el.xLiveStatusText.style.color = 'var(--emerald)';
  } else {
    el.xLiveStatusText.textContent = currentLang === 'ka' ? `შეგროვებულია: ${count}` : `Collected: ${count}`;
    el.xLiveStatusText.style.color = 'var(--text-muted)';
  }
}

async function sendXCommand(action, options = {}) {
  const activeTab = allTabs.find((t) => t.active);
  if (!activeTab) return;

  // Guarantee scripts are injected
  try {
    await api.runtime.sendMessage({ action: 'ENSURE_X_SCRIPTS', tabId: activeTab.id });
  } catch (e) {}

  api.tabs.sendMessage(activeTab.id, { action, options }, (res) => {
    if (res && res.status) {
      updateXUI(res.status);
    }
  });
}

// ==========================================
// Extraction & Bundle Compilation
// ==========================================
function getExtractionOptions() {
  const targetCount = el.selXLimit.value === 'Infinity' ? 100 : parseInt(el.selXLimit.value, 10);
  return {
    cleanNoise: el.optCleanNoise.checked,
    includeLinks: el.optIncludeLinks.checked,
    includeTables: el.optIncludeTables.checked,
    includeMetadata: el.optMetadataHeader.checked,
    ytTranscript: el.optYtTranscript.checked,
    ytTimestamps: el.optYtTimestamps.checked,
    ytDescription: el.optYtDesc.checked,
    ytComments: el.optYtComments.checked,
    ytMaxComments: parseInt(el.selYtMaxComments.value, 10) || 50,
    xIncludeMetrics: true,
    xIncludeReplies: true,
    xAutoScrollOnExtract: el.optXAutoScroll ? el.optXAutoScroll.checked : true,
    xTargetCount: targetCount,
    xFetchListComments: el.optXComments ? el.optXComments.checked : true,
    xIncludeMultimedia: el.optXMultimedia ? el.optXMultimedia.checked : true,
    xVideoTranscripts: el.optXVideoTranscript ? el.optXVideoTranscript.checked : true
  };
}

async function runExtraction() {
  if (selectedTabIds.size === 0) {
    showToast(getTranslation(currentLang, 'no_tabs_selected'));
    return null;
  }

  const tabIds = Array.from(selectedTabIds);
  el.btnExtractCopy.disabled = true;
  el.btnExtractCopy.textContent = getTranslation(currentLang, 'extracting_progress', {
    current: 1,
    total: tabIds.length
  });

  try {
    const response = await api.runtime.sendMessage({
      action: 'EXTRACT_MULTIPLE_TABS',
      tabIds,
      options: getExtractionOptions()
    });

    if (response && response.success) {
      lastExtractedSources = response.results;
      recompileBundlePreview();
      return lastExtractedSources;
    } else {
      showToast(`${getTranslation(currentLang, 'error_occurred')} ${response?.error || 'Unknown'}`);
      return null;
    }
  } catch (err) {
    showToast(`${getTranslation(currentLang, 'error_occurred')} ${err.message}`);
    return null;
  } finally {
    el.btnExtractCopy.disabled = false;
    el.btnExtractCopy.innerHTML = `<span class="btn-icon">⚡</span><span>${getTranslation(currentLang, 'btn_extract_copy')}</span>`;
  }
}

function recompileBundlePreview() {
  if (!lastExtractedSources || lastExtractedSources.length === 0) {
    el.txtPreview.value = '';
    updateMetricsDisplay();
    return;
  }

  const format = el.selOutputFormat.value;
  const presetKey = el.selPromptPreset.value;
  const customPrompt = el.txtCustomPrompt.value;
  const promptInstruction = getPromptInstruction(presetKey, customPrompt, currentLang);

  lastCompiledText = formatBundle({
    sources: lastExtractedSources,
    format,
    promptInstruction,
    lang: currentLang
  });

  el.txtPreview.value = lastCompiledText;
  const kb = (new TextEncoder().encode(lastCompiledText).length / 1024).toFixed(1);
  el.previewSizeBadge.textContent = `${kb} KB`;

  // Auto-Chunking check
  const maxTokens = el.selChunkLimit.value === 'Infinity' ? Infinity : parseInt(el.selChunkLimit.value, 10);
  lastChunks = splitIntoChunks(lastCompiledText, maxTokens, currentLang);

  renderChunkPills();
  updateMetricsDisplay();
}

function renderChunkPills() {
  el.chunksPillContainer.innerHTML = '';
  if (lastChunks.length <= 1) {
    el.chunksPillContainer.classList.add('hidden');
    return;
  }

  el.chunksPillContainer.classList.remove('hidden');
  lastChunks.forEach((chunk, index) => {
    const pill = document.createElement('button');
    pill.className = 'chunk-pill';
    const num = index + 1;
    const total = lastChunks.length;
    pill.textContent = getTranslation(currentLang, 'part_btn_title', { current: num, total });

    pill.addEventListener('click', async () => {
      await navigator.clipboard.writeText(chunk);
      pill.classList.add('copied');
      pill.textContent = `✓ ${getTranslation(currentLang, 'part_btn_title', { current: num, total })}`;
      showToast(getTranslation(currentLang, 'toast_copied_part', { num, total }));
      setTimeout(() => {
        pill.classList.remove('copied');
        pill.textContent = getTranslation(currentLang, 'part_btn_title', { current: num, total });
      }, 3000);
    });

    el.chunksPillContainer.appendChild(pill);
  });
}

function updateMetricsDisplay() {
  el.metricTabs.textContent = selectedTabIds.size;
  const text = el.txtPreview.value || '';
  const metrics = estimateMetrics(text);
  el.metricChars.textContent = metrics.chars.toLocaleString();
  el.metricWords.textContent = metrics.words.toLocaleString();
  el.metricTokens.textContent = metrics.tokens.toLocaleString();

  // Color code token counter based on chunk limit
  const limit = el.selChunkLimit.value === 'Infinity' ? Infinity : parseInt(el.selChunkLimit.value, 10);
  if (limit !== Infinity && metrics.tokens > limit) {
    el.metricTokens.style.color = 'var(--rose)';
  } else {
    el.metricTokens.style.color = 'var(--cyan-primary)';
  }
}

// ==========================================
// Setup Event Listeners
// ==========================================
function setupEventListeners() {
  // Language Switch
  el.langKa.addEventListener('click', () => setLanguage('ka'));
  el.langEn.addEventListener('click', () => setLanguage('en'));

  // Open in Sidebar
  el.btnOpenSidebar.addEventListener('click', () => {
    api.runtime.sendMessage({ action: 'OPEN_SIDEBAR' });
    window.close(); // Close popup when opening sidebar
  });

  // Always Open in Sidebar preference
  el.chkAlwaysSidebar.addEventListener('change', () => {
    const alwaysOpenSidebar = el.chkAlwaysSidebar.checked;
    api.runtime.sendMessage({ action: 'SET_SIDEBAR_DEFAULT', alwaysOpenSidebar });
  });

  // Filter Pills
  el.filterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      el.filterPills.forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      activeFilter = pill.getAttribute('data-filter');
      renderTabsList();
    });
  });

  // Tab Search
  el.tabSearch.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim();
    renderTabsList();
  });

  // Batch Select / Deselect / Refresh
  el.btnSelectAll.addEventListener('click', () => {
    allTabs.forEach((t) => {
      if (t.scriptable) selectedTabIds.add(t.id);
    });
    renderTabsList();
    updateMetricsDisplay();
  });

  el.btnDeselectAll.addEventListener('click', () => {
    selectedTabIds.clear();
    renderTabsList();
    updateMetricsDisplay();
  });

  el.btnRefreshTabs.addEventListener('click', refreshTabs);

  // 𝕏 Harvester Controls
  el.btnXStart.addEventListener('click', () => {
    const limit = el.selXLimit.value === 'Infinity' ? Infinity : parseInt(el.selXLimit.value, 10);
    sendXCommand('X_HARVEST_START', { targetCount: limit });
  });
  el.btnXPause.addEventListener('click', () => sendXCommand('X_HARVEST_PAUSE'));
  el.btnXStop.addEventListener('click', () => sendXCommand('X_HARVEST_STOP'));
  el.btnXClear.addEventListener('click', () => sendXCommand('X_HARVEST_CLEAR'));

  // Prompt Preset Change
  el.selPromptPreset.addEventListener('change', () => {
    if (el.selPromptPreset.value === 'custom') {
      el.customPromptContainer.classList.remove('hidden');
    } else {
      el.customPromptContainer.classList.add('hidden');
    }
    recompileBundlePreview();
  });

  el.txtCustomPrompt.addEventListener('input', () => {
    api.storage.local.set({ customPrompt: el.txtCustomPrompt.value });
    recompileBundlePreview();
  });

  // Format & Chunk Limit Change
  el.selOutputFormat.addEventListener('change', recompileBundlePreview);
  el.selChunkLimit.addEventListener('change', recompileBundlePreview);

  // YouTube Auto-Open Transcript Button
  if (el.btnYtOpenTranscript) {
    el.btnYtOpenTranscript.addEventListener('click', async () => {
      const activeTab = allTabs.find((t) => t.active);
      if (!activeTab || !activeTab.url.includes('youtube.com')) {
        showToast(currentLang === 'ka' ? 'გთხოვთ, გახსნათ YouTube ვიდეოს ტაბი' : 'Please open a YouTube video tab');
        return;
      }
      el.btnYtOpenTranscript.disabled = true;
      showToast(currentLang === 'ka' ? 'მიმდინარეობს ტრანსკრიპტის გახსნა...' : 'Opening transcript...');
      try {
        const resp = await api.runtime.sendMessage({
          action: 'YT_OPEN_TRANSCRIPT_NOW',
          tabId: activeTab.id
        });
        if (resp && resp.success) {
          showToast(currentLang === 'ka' ? 'ტრანსკრიპტი გაიხსნა! ✅' : 'Transcript opened! ✅');
        } else {
          showToast(currentLang === 'ka' ? 'ტრანსკრიპტი ვერ მოიძებნა' : 'Transcript not found');
        }
      } catch (e) {
        showToast(`Error: ${e.message}`);
      } finally {
        el.btnYtOpenTranscript.disabled = false;
      }
    });
  }

  // Checkbox option changes
  [
    el.optYtTranscript,
    el.optYtTimestamps,
    el.optYtDesc,
    el.optYtComments,
    el.selYtMaxComments,
    el.optCleanNoise,
    el.optIncludeLinks,
    el.optIncludeTables,
    el.optMetadataHeader,
    el.optXAutoScroll,
    el.optXComments,
    el.optXMultimedia,
    el.optXVideoTranscript
  ].filter(Boolean).forEach((input) => {
    input.addEventListener('change', () => {
      if (lastExtractedSources.length > 0) {
        runExtraction();
      }
    });
  });

  // Primary Action 1: Extract & Copy All
  el.btnExtractCopy.addEventListener('click', async () => {
    const sources = await runExtraction();
    if (!sources || sources.length === 0) return;

    // If chunked into multiple parts, copy Part 1 and prompt user
    if (lastChunks && lastChunks.length > 1) {
      await navigator.clipboard.writeText(lastChunks[0]);
      showToast(getTranslation(currentLang, 'toast_copied_part', { num: 1, total: lastChunks.length }));
    } else {
      await navigator.clipboard.writeText(lastCompiledText);
      showToast(getTranslation(currentLang, 'toast_copied'));
    }
  });

  // Primary Action 2: Send to Venice.ai
  el.btnSendVenice.addEventListener('click', async () => {
    let textToSend = lastCompiledText;
    if (!textToSend || lastExtractedSources.length === 0) {
      const sources = await runExtraction();
      if (!sources || sources.length === 0) return;
      textToSend = lastCompiledText;
    }

    // Always copy to clipboard as safe backup
    await navigator.clipboard.writeText(textToSend);

    // Send payload to Venice.ai
    el.btnSendVenice.disabled = true;
    try {
      const resp = await api.runtime.sendMessage({
        action: 'SEND_TO_VENICE',
        text: textToSend,
        lang: currentLang
      });
      if (resp && resp.success) {
        showToast(getTranslation(currentLang, 'toast_venice_sent'));
      }
    } catch (err) {
      showToast(`${getTranslation(currentLang, 'error_occurred')} ${err.message}`);
    } finally {
      el.btnSendVenice.disabled = false;
    }
  });

  // Primary Action 3: Download File
  el.btnDownloadFile.addEventListener('click', async () => {
    let textToDownload = lastCompiledText;
    if (!textToDownload || lastExtractedSources.length === 0) {
      const sources = await runExtraction();
      if (!sources || sources.length === 0) return;
      textToDownload = lastCompiledText;
    }

    const format = el.selOutputFormat.value;
    const ext = format === 'xml' ? 'xml' : format === 'json' ? 'json' : format === 'text' ? 'txt' : 'md';
    const mime =
      format === 'xml'
        ? 'application/xml'
        : format === 'json'
        ? 'application/json'
        : 'text/markdown';

    const blob = new Blob([textToDownload], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.href = url;
    a.download = `CopyAll-AI-${timestamp}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(currentLang === 'ka' ? 'ფაილი შენახულია! 💾' : 'File saved! 💾');
  });
}

// Run
init();
