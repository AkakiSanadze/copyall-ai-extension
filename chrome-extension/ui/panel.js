/**
 * CopyAll AI - Main UI Controller
 * Orchestrates i18n, tab management, extraction, formatting, chunking, and export.
 */

import { getTranslation } from './i18n.js';
import { formatBundle, getPromptInstruction } from './formatters.js';
import { estimateMetrics, splitIntoChunks } from './chunker.js';
import { buildExtractionOptions, loadSettings, saveSettings } from './settings.js';

const api = typeof browser !== 'undefined' ? browser : chrome;

// State
let currentLang = 'ka';
let currentWindowId = null;
let allTabs = [];
let selectedTabIds = new Set();
let activeFilter = 'all';
let searchQuery = '';
let lastExtractedSources = [];
let lastCompiledText = '';
let lastChunks = [];
let xPollInterval = null;
let tabSyncTimer = null;

// DOM Elements
const el = {
  langKa: document.getElementById('lang-ka'),
  langEn: document.getElementById('lang-en'),
  btnOpenSidebar: document.getElementById('btn-open-sidebar'),
  sidebarPrefBar: document.getElementById('sidebar-pref-bar'),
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
  metricParts: document.getElementById('metric-parts'),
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
// Initialization & Settings Hydration
// ==========================================
function applySavedSettingsToUI(settings) {
  currentLang = settings.lang || 'ka';
  document.documentElement.lang = currentLang;

  el.chkAlwaysSidebar.checked = Boolean(settings.alwaysOpenSidebar);
  el.selOutputFormat.value = settings.outputFormat || 'xml';
  el.selPromptPreset.value = settings.promptPreset || 'venice_continue';
  el.txtCustomPrompt.value = settings.customPrompt || '';
  el.selChunkLimit.value = settings.chunkLimit || '32000';

  if (el.selPromptPreset.value === 'custom') {
    el.customPromptContainer.classList.remove('hidden');
  } else {
    el.customPromptContainer.classList.add('hidden');
  }

  el.optCleanNoise.checked = settings.cleanNoise !== false;
  el.optIncludeLinks.checked = settings.includeLinks !== false;
  el.optIncludeTables.checked = settings.includeTables !== false;
  el.optMetadataHeader.checked = settings.includeMetadata !== false;

  el.optYtTranscript.checked = settings.ytTranscript !== false;
  el.optYtTimestamps.checked = Boolean(settings.ytTimestamps);
  el.optYtDesc.checked = settings.ytDescription !== false;
  el.optYtComments.checked = settings.ytComments !== false;
  el.selYtMaxComments.value = String(settings.ytMaxComments || 50);

  el.selXLimit.value = settings.xTargetLimit || 'Infinity';
  el.optXAutoScroll.checked = settings.xAutoScrollOnExtract !== false;
  el.optXComments.checked = settings.xFetchListComments !== false;
  el.optXMultimedia.checked = settings.xIncludeMultimedia !== false;
  el.optXVideoTranscript.checked = settings.xVideoTranscripts !== false;
}

function collectSettingsFromUI() {
  return {
    lang: currentLang,
    alwaysOpenSidebar: el.chkAlwaysSidebar.checked,
    outputFormat: el.selOutputFormat.value,
    promptPreset: el.selPromptPreset.value,
    customPrompt: el.txtCustomPrompt.value,
    chunkLimit: el.selChunkLimit.value,
    cleanNoise: el.optCleanNoise.checked,
    includeLinks: el.optIncludeLinks.checked,
    includeTables: el.optIncludeTables.checked,
    includeMetadata: el.optMetadataHeader.checked,
    ytTranscript: el.optYtTranscript.checked,
    ytTimestamps: el.optYtTimestamps.checked,
    ytDescription: el.optYtDesc.checked,
    ytComments: el.optYtComments.checked,
    ytMaxComments: parseInt(el.selYtMaxComments.value, 10) || 50,
    xTargetLimit: el.selXLimit.value,
    xAutoScrollOnExtract: el.optXAutoScroll.checked,
    xFetchListComments: el.optXComments.checked,
    xIncludeMultimedia: el.optXMultimedia.checked,
    xVideoTranscripts: el.optXVideoTranscript.checked
  };
}

async function persistCurrentSettings() {
  await saveSettings(api, collectSettingsFromUI());
}

async function init() {
  const settings = await loadSettings(api);
  applySavedSettingsToUI(settings);

  try {
    const win = await api.windows.getCurrent();
    currentWindowId = win?.id ?? null;
  } catch {
    currentWindowId = null;
  }

  // Detect mode (popup or sidebar)
  const urlParams = new URLSearchParams(window.location.search);
  const isSidebar = urlParams.get('mode') === 'sidebar' || window.innerWidth > 500;
  if (isSidebar) {
    el.btnOpenSidebar.classList.add('hidden');
  }

  // Hide Chrome-only "always open side panel on icon click" bar in Firefox
  const supportsSidePanel = Boolean(api.sidePanel && api.sidePanel.open);
  if (!supportsSidePanel && el.sidebarPrefBar) {
    el.sidebarPrefBar.classList.add('hidden');
  }

  applyTranslations();
  setupEventListeners();
  setupTabSyncListeners();
  await refreshTabs();
  checkActiveTabPlatform();
}

// ==========================================
// i18n & Translations
// ==========================================
function applyTranslations() {
  document.documentElement.lang = currentLang;
  el.langKa.classList.toggle('active', currentLang === 'ka');
  el.langEn.classList.toggle('active', currentLang === 'en');

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    node.textContent = getTranslation(currentLang, key);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    const key = node.getAttribute('data-i18n-placeholder');
    node.placeholder = getTranslation(currentLang, key);
  });

  document.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.getAttribute('data-i18n-title');
    node.title = getTranslation(currentLang, key);
  });
}

async function setLanguage(lang) {
  currentLang = lang;
  await saveSettings(api, { lang });
  applyTranslations();
  recompileBundlePreview();
  const activeTab = allTabs.find((t) => t.active);
  if (activeTab && getTabCategory(activeTab.url) === 'x') {
    queryXStatus(activeTab.id);
  }
}

// ==========================================
// Clipboard & Toast Helpers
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

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

// ==========================================
// Tabs Management & Live Sidebar Sync
// ==========================================
function scheduleTabSync() {
  if (tabSyncTimer) clearTimeout(tabSyncTimer);
  tabSyncTimer = setTimeout(async () => {
    await refreshTabs();
    checkActiveTabPlatform();
  }, 180);
}

function setupTabSyncListeners() {
  if (!api.tabs) return;
  const onTabChanged = () => scheduleTabSync();
  const onTabUpdated = (_tabId, changeInfo) => {
    if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.url) {
      scheduleTabSync();
    }
  };

  api.tabs.onActivated?.addListener(onTabChanged);
  api.tabs.onCreated?.addListener(onTabChanged);
  api.tabs.onRemoved?.addListener(onTabChanged);
  api.tabs.onUpdated?.addListener(onTabUpdated);

  window.addEventListener('beforeunload', () => {
    if (xPollInterval) {
      clearInterval(xPollInterval);
      xPollInterval = null;
    }
    if (tabSyncTimer) {
      clearTimeout(tabSyncTimer);
      tabSyncTimer = null;
    }
    api.tabs.onActivated?.removeListener(onTabChanged);
    api.tabs.onCreated?.removeListener(onTabChanged);
    api.tabs.onRemoved?.removeListener(onTabChanged);
    api.tabs.onUpdated?.removeListener(onTabUpdated);
  });
}

async function refreshTabs() {
  try {
    const response = await api.runtime.sendMessage({ action: 'GET_ALL_TABS' });
    if (response && response.success) {
      allTabs = response.tabs;

      // Prune closed or now-unscriptable tabs from selection
      const validIds = new Set(allTabs.filter((t) => t.scriptable).map((t) => t.id));
      for (const id of selectedTabIds) {
        if (!validIds.has(id)) {
          selectedTabIds.delete(id);
        }
      }

      // By default, select the currently active tab if none selected yet
      if (selectedTabIds.size === 0) {
        const activeTab = allTabs.find((t) => t.active && t.scriptable);
        if (activeTab) {
          selectedTabIds.add(activeTab.id);
        } else {
          const firstScriptable = allTabs.find((t) => t.scriptable);
          if (firstScriptable) {
            selectedTabIds.add(firstScriptable.id);
          }
        }
      }

      renderTabsList();
      updateMetricsDisplay();
    }
  } catch (err) {
    console.warn('refreshTabs error:', err);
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

function getBadgeInfo(cat) {
  if (cat === 'youtube') {
    return { badgeClass: 'badge-youtube', badgeText: getTranslation(currentLang, 'tab_badge_yt') };
  }
  if (cat === 'x') {
    return { badgeClass: 'badge-x', badgeText: getTranslation(currentLang, 'tab_badge_x') };
  }
  if (cat === 'ai') {
    return { badgeClass: 'badge-ai', badgeText: getTranslation(currentLang, 'tab_badge_ai') };
  }
  return { badgeClass: 'badge-web', badgeText: getTranslation(currentLang, 'tab_badge_web') };
}

function renderTabsList() {
  const defaultFavicon =
    'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🌐</text></svg>';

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
    emptyNotice.textContent = getTranslation(currentLang, 'no_tabs_found');
    el.tabsList.replaceChildren(emptyNotice);
    return;
  }

  const fragment = document.createDocumentFragment();

  filtered.forEach((tab) => {
    const isSelected = selectedTabIds.has(tab.id);
    const cat = getTabCategory(tab.url);
    const { badgeClass, badgeText } = getBadgeInfo(cat);

    let domain = '';
    try {
      domain = new URL(tab.url).hostname || tab.url;
    } catch {
      domain = tab.url;
    }

    const card = document.createElement('label');
    card.className = `tab-card${isSelected ? ' selected' : ''}${tab.active ? ' active-tab' : ''}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'tab-checkbox';
    checkbox.checked = isSelected;
    checkbox.disabled = !tab.scriptable;
    checkbox.addEventListener('change', () => {
      if (!tab.scriptable) return;
      if (checkbox.checked) {
        selectedTabIds.add(tab.id);
        card.classList.add('selected');
      } else {
        selectedTabIds.delete(tab.id);
        card.classList.remove('selected');
      }
      updateMetricsDisplay();
    });

    const img = document.createElement('img');
    img.className = 'tab-favicon';
    img.alt = '';
    img.src = tab.favIconUrl || defaultFavicon;
    img.addEventListener('error', () => {
      if (img.src !== defaultFavicon) {
        img.src = defaultFavicon;
      }
    });

    const info = document.createElement('div');
    info.className = 'tab-info';

    const titleEl = document.createElement('span');
    titleEl.className = 'tab-title';
    const titleText = tab.title || 'Untitled';
    titleEl.title = titleText;
    titleEl.textContent = titleText;

    const domainEl = document.createElement('span');
    domainEl.className = 'tab-domain';
    domainEl.textContent = domain;

    info.append(titleEl, domainEl);

    const badge = document.createElement('span');
    badge.className = `tab-badge ${badgeClass}`;
    badge.textContent = badgeText;

    card.append(checkbox, img, info, badge);
    fragment.appendChild(card);
  });

  el.tabsList.replaceChildren(fragment);
}

function stopXPolling() {
  if (xPollInterval) {
    clearInterval(xPollInterval);
    xPollInterval = null;
  }
}

function checkActiveTabPlatform() {
  const activeTab = allTabs.find((t) => t.active);
  if (!activeTab) {
    stopXPolling();
    return;
  }
  const cat = getTabCategory(activeTab.url);

  if (cat === 'x') {
    el.drawerX.open = true;
    queryXStatus(activeTab.id);
    if (!xPollInterval) {
      xPollInterval = setInterval(() => {
        const currentActive = allTabs.find((t) => t.active);
        if (el.drawerX.open && currentActive && getTabCategory(currentActive.url) === 'x') {
          queryXStatus(currentActive.id);
        } else if (!currentActive || getTabCategory(currentActive.url) !== 'x') {
          stopXPolling();
        }
      }, 1200);
    }
  } else {
    stopXPolling();
    if (cat === 'youtube') {
      el.drawerYoutube.open = true;
    }
  }
}

// ==========================================
// 𝕏 Live Harvester Interactions
// ==========================================
async function queryXStatus(tabId) {
  try {
    const res = await api.tabs.sendMessage(tabId, { action: 'PING_STATUS' });
    if (res && res.harvester) {
      updateXUI(res.harvester);
    }
  } catch {
    // Content script may not yet be injected on existing X tab
  }
}

function updateXUI(status) {
  const count = status?.count || 0;
  el.xHarvesterBadge.textContent = `${count} Posts`;
  if (status?.isHarvesting) {
    el.xLiveStatusText.textContent = getTranslation(currentLang, 'x_status_harvesting', { count });
    el.xLiveStatusText.style.color = 'var(--emerald)';
  } else {
    el.xLiveStatusText.textContent = getTranslation(currentLang, 'x_status_collected', { count });
    el.xLiveStatusText.style.color = 'var(--text-muted)';
  }
}

async function sendXCommand(action, options = {}) {
  const activeTab = allTabs.find((t) => t.active);
  if (!activeTab) return;

  try {
    await api.runtime.sendMessage({ action: 'ENSURE_X_SCRIPTS', tabId: activeTab.id });
    const res = await api.tabs.sendMessage(activeTab.id, { action, options });
    if (res && res.status) {
      updateXUI(res.status);
    }
  } catch (err) {
    showToast(`${getTranslation(currentLang, 'error_occurred')} ${err.message}`);
  }
}

// ==========================================
// Extraction & Bundle Compilation
// ==========================================
function setExtractButtonBusy(isBusy, labelText) {
  el.btnExtractCopy.disabled = isBusy;
  const labelSpan = el.btnExtractCopy.querySelector('.btn-label');
  if (labelSpan) {
    labelSpan.textContent = labelText;
  } else {
    el.btnExtractCopy.textContent = labelText;
  }
}

async function runExtraction() {
  if (selectedTabIds.size === 0) {
    showToast(getTranslation(currentLang, 'no_tabs_selected'));
    return null;
  }

  const tabIds = Array.from(selectedTabIds);
  setExtractButtonBusy(
    true,
    getTranslation(currentLang, 'extracting_progress', {
      current: 1,
      total: tabIds.length
    })
  );

  try {
    const options = buildExtractionOptions(collectSettingsFromUI());
    const response = await api.runtime.sendMessage({
      action: 'EXTRACT_MULTIPLE_TABS',
      tabIds,
      options
    });

    if (response && response.success) {
      lastExtractedSources = response.results;
      recompileBundlePreview();
      return lastExtractedSources;
    }

    showToast(`${getTranslation(currentLang, 'error_occurred')} ${response?.error || 'Unknown'}`);
    return null;
  } catch (err) {
    showToast(`${getTranslation(currentLang, 'error_occurred')} ${err.message}`);
    return null;
  } finally {
    setExtractButtonBusy(false, getTranslation(currentLang, 'btn_extract_copy'));
  }
}

function recompileBundlePreview() {
  if (!lastExtractedSources || lastExtractedSources.length === 0) {
    lastCompiledText = '';
    lastChunks = [];
    el.txtPreview.value = '';
    el.previewSizeBadge.textContent = '0 KB';
    if (el.metricParts) el.metricParts.textContent = '0';
    renderChunkPills();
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
    lang: currentLang,
    includeMetadata: el.optMetadataHeader.checked
  });

  el.txtPreview.value = lastCompiledText;
  const kb = (new TextEncoder().encode(lastCompiledText).length / 1024).toFixed(1);
  el.previewSizeBadge.textContent = `${kb} KB`;

  const maxTokens = el.selChunkLimit.value === 'Infinity' ? Infinity : parseInt(el.selChunkLimit.value, 10);
  lastChunks = splitIntoChunks(lastCompiledText, maxTokens, currentLang);
  if (el.metricParts) {
    el.metricParts.textContent = String(lastChunks.length);
  }

  renderChunkPills();
  updateMetricsDisplay();
}

function renderChunkPills() {
  el.chunksPillContainer.replaceChildren();
  if (lastChunks.length <= 1) {
    el.chunksPillContainer.classList.add('hidden');
    return;
  }

  el.chunksPillContainer.classList.remove('hidden');
  const fragment = document.createDocumentFragment();

  lastChunks.forEach((chunk, index) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'chunk-pill';
    const num = index + 1;
    const total = lastChunks.length;
    const defaultLabel = getTranslation(currentLang, 'part_btn_title', { current: num, total });
    pill.textContent = defaultLabel;

    pill.addEventListener('click', async () => {
      const copied = await copyToClipboard(chunk);
      if (!copied) {
        showToast(getTranslation(currentLang, 'quick_copy_failed'));
        return;
      }
      pill.classList.add('copied');
      pill.textContent = `✓ ${defaultLabel}`;
      showToast(getTranslation(currentLang, 'toast_copied_part', { num, total }));
      setTimeout(() => {
        pill.classList.remove('copied');
        pill.textContent = defaultLabel;
      }, 3000);
    });

    fragment.appendChild(pill);
  });

  el.chunksPillContainer.appendChild(fragment);
}

function updateMetricsDisplay() {
  el.metricTabs.textContent = String(selectedTabIds.size);
  const text = el.txtPreview.value || '';
  const metrics = estimateMetrics(text);
  el.metricChars.textContent = metrics.chars.toLocaleString();
  el.metricWords.textContent = metrics.words.toLocaleString();
  el.metricTokens.textContent = metrics.tokens.toLocaleString();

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

  // Open in Sidebar — invoke directly inside click handler to preserve user gesture!
  el.btnOpenSidebar.addEventListener('click', () => {
    if (api.sidePanel && api.sidePanel.open && currentWindowId !== null) {
      api.sidePanel
        .open({ windowId: currentWindowId })
        .then(() => window.close())
        .catch(() => {});
    } else if (typeof browser !== 'undefined' && browser.sidebarAction && browser.sidebarAction.open) {
      browser.sidebarAction
        .open()
        .then(() => window.close())
        .catch(() => {});
    } else {
      api.runtime.sendMessage({ action: 'OPEN_SIDEBAR' }).catch(() => {});
      window.close();
    }
  });

  // Always Open in Sidebar preference (Chrome)
  el.chkAlwaysSidebar.addEventListener('change', async () => {
    const alwaysOpenSidebar = el.chkAlwaysSidebar.checked;
    await persistCurrentSettings();
    api.runtime.sendMessage({ action: 'SET_SIDEBAR_DEFAULT', alwaysOpenSidebar }).catch(() => {});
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

  // Format, Prompt & Chunk Limit Changes (recompile live + persist)
  el.selPromptPreset.addEventListener('change', () => {
    if (el.selPromptPreset.value === 'custom') {
      el.customPromptContainer.classList.remove('hidden');
    } else {
      el.customPromptContainer.classList.add('hidden');
    }
    persistCurrentSettings();
    recompileBundlePreview();
  });

  el.txtCustomPrompt.addEventListener('input', () => {
    persistCurrentSettings();
    recompileBundlePreview();
  });

  el.selOutputFormat.addEventListener('change', () => {
    persistCurrentSettings();
    recompileBundlePreview();
  });

  el.selChunkLimit.addEventListener('change', () => {
    persistCurrentSettings();
    recompileBundlePreview();
  });

  el.optMetadataHeader.addEventListener('change', () => {
    persistCurrentSettings();
    recompileBundlePreview();
  });

  // YouTube Auto-Open Transcript Button
  if (el.btnYtOpenTranscript) {
    el.btnYtOpenTranscript.addEventListener('click', async () => {
      const activeTab = allTabs.find((t) => t.active);
      if (!activeTab || !activeTab.url.includes('youtube.com')) {
        showToast(getTranslation(currentLang, 'btn_yt_need_tab'));
        return;
      }
      el.btnYtOpenTranscript.disabled = true;
      showToast(getTranslation(currentLang, 'btn_yt_opening'));
      try {
        const resp = await api.runtime.sendMessage({
          action: 'YT_OPEN_TRANSCRIPT_NOW',
          tabId: activeTab.id
        });
        if (resp && resp.hasTranscript) {
          showToast(getTranslation(currentLang, 'btn_yt_opened'));
        } else {
          showToast(getTranslation(currentLang, 'btn_yt_not_found'));
        }
      } catch (e) {
        showToast(`${getTranslation(currentLang, 'error_occurred')} ${e.message}`);
      } finally {
        el.btnYtOpenTranscript.disabled = false;
      }
    });
  }

  // Extraction Option Changes: persist immediately, do NOT auto-re-extract all tabs
  [
    el.optYtTranscript,
    el.optYtTimestamps,
    el.optYtDesc,
    el.optYtComments,
    el.selYtMaxComments,
    el.optCleanNoise,
    el.optIncludeLinks,
    el.optIncludeTables,
    el.selXLimit,
    el.optXAutoScroll,
    el.optXComments,
    el.optXMultimedia,
    el.optXVideoTranscript
  ]
    .filter(Boolean)
    .forEach((input) => {
      input.addEventListener('change', () => {
        persistCurrentSettings();
        if (lastExtractedSources.length > 0) {
          showToast(getTranslation(currentLang, 'stale_options_hint'));
        }
      });
    });

  // Primary Action 1: Extract & Copy All
  el.btnExtractCopy.addEventListener('click', async () => {
    const sources = await runExtraction();
    if (!sources || sources.length === 0) return;

    if (lastChunks && lastChunks.length > 1) {
      const ok = await copyToClipboard(lastChunks[0]);
      showToast(
        ok
          ? getTranslation(currentLang, 'toast_copied_part', { num: 1, total: lastChunks.length })
          : getTranslation(currentLang, 'quick_copy_failed')
      );
    } else {
      const ok = await copyToClipboard(lastCompiledText);
      showToast(
        ok ? getTranslation(currentLang, 'toast_copied') : getTranslation(currentLang, 'quick_copy_failed')
      );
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

    // Safe clipboard backup
    await copyToClipboard(textToSend);

    el.btnSendVenice.disabled = true;
    try {
      const resp = await api.runtime.sendMessage({
        action: 'SEND_TO_VENICE',
        text: textToSend,
        lang: currentLang
      });
      if (resp && resp.success) {
        showToast(getTranslation(currentLang, 'toast_venice_sent'));
      } else {
        showToast(`${getTranslation(currentLang, 'error_occurred')} ${resp?.error || 'Unknown'}`);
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
        : format === 'text'
        ? 'text/plain'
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
    showToast(getTranslation(currentLang, 'file_saved'));
  });
}

// Run
init();
