/**
 * CopyAll AI - Background Orchestrator
 * Supports Chrome (Service Worker) and Firefox (Background Script)
 */

import { formatBundle, getPromptInstruction } from './ui/formatters.js';
import { getTranslation } from './ui/i18n.js';
import { buildExtractionOptions, loadSettings, saveSettings } from './ui/settings.js';

const api = typeof browser !== 'undefined' ? browser : chrome;

const EXTRACTION_TIMEOUT_MS = 45000;
const BATCH_CONCURRENCY = 3;

function needsPageBridge(url) {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === 'x.com' ||
      host.endsWith('.x.com') ||
      host === 'twitter.com' ||
      host.endsWith('.twitter.com') ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com')
    );
  } catch {
    return false;
  }
}

function isScriptableUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'chromewebstore.google.com' || host === 'addons.mozilla.org') {
      return false;
    }
    if (host === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureScripts(tabId, url) {
  if (needsPageBridge(url)) {
    try {
      await api.scripting.executeScript({
        target: { tabId },
        files: ['content/page-bridge.js'],
        world: 'MAIN'
      });
    } catch {
      // Graceful fallback if host restricts MAIN-world execution
    }
  }

  await api.scripting.executeScript({
    target: { tabId },
    files: ['content/content-utils.js', 'content/extractor-bundle.js']
  });
}

async function flashBadge(tabId, text, color) {
  if (!api.action || !tabId) return;
  try {
    await api.action.setBadgeBackgroundColor({ color, tabId });
    await api.action.setBadgeText({ text, tabId });
    setTimeout(() => {
      try {
        const res = api.action.setBadgeText({ text: '', tabId });
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Tab might already be closed
      }
    }, 2500);
  } catch {
    // Ignore badge errors on closed/unsupported tabs
  }
}

async function showInPageToast(tabId, message, isSuccess) {
  try {
    await api.scripting.executeScript({
      target: { tabId },
      func: (msg, ok) => {
        const existing = document.getElementById('copyall-quickcopy-toast');
        if (existing) existing.remove();

        const toast = document.createElement('div');
        toast.id = 'copyall-quickcopy-toast';
        toast.style.cssText = `
          position: fixed;
          bottom: 24px;
          right: 24px;
          z-index: 2147483647;
          background: ${ok ? '#0f172a' : '#450a0a'};
          color: #f8fafc;
          border: 1px solid ${ok ? '#10b981' : '#ef4444'};
          border-radius: 10px;
          padding: 12px 18px;
          font-family: system-ui, -apple-system, sans-serif;
          font-size: 13px;
          font-weight: 500;
          box-shadow: 0 10px 25px rgba(0, 0, 0, 0.45);
          display: flex;
          align-items: center;
          gap: 10px;
          max-width: 380px;
          pointer-events: none;
        `;
        const iconSpan = document.createElement('span');
        iconSpan.textContent = ok ? '⚡' : '⚠️';
        const msgSpan = document.createElement('span');
        msgSpan.textContent = msg;
        toast.append(iconSpan, msgSpan);

        const host = document.body || document.documentElement;
        if (host) {
          host.appendChild(toast);
          setTimeout(() => toast.remove(), 3500);
        }
      },
      args: [message, isSuccess]
    });
  } catch {
    // Non-scriptable page or closed tab
  }
}

// Setup Context Menus and Panel Behavior on install/update
api.runtime.onInstalled.addListener(async () => {
  try {
    await api.contextMenus.removeAll();
    api.contextMenus.create({
      id: 'copyall_open_sidebar',
      title: 'Open CopyAll AI in Sidebar 📐',
      contexts: ['all']
    });
    api.contextMenus.create({
      id: 'copyall_quick_copy',
      title: 'Quick Copy Current Tab for AI ⚡',
      contexts: ['all']
    });
  } catch (err) {
    console.warn('Context menu setup error:', err);
  }

  if (api.sidePanel && api.sidePanel.setPanelBehavior) {
    try {
      const settings = await loadSettings(api);
      await api.sidePanel.setPanelBehavior({
        openPanelOnActionClick: Boolean(settings.alwaysOpenSidebar)
      });
    } catch {
      // Ignore if unsupported
    }
  }
});

// Context Menu clicks
api.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'copyall_open_sidebar') {
    await openSidebar(tab?.windowId);
  } else if (info.menuItemId === 'copyall_quick_copy') {
    if (tab && tab.id) {
      await quickCopyTab(tab);
    }
  }
});

// Keyboard Commands
api.commands.onCommand.addListener(async (command) => {
  if (command === 'extract_current_tab') {
    const [activeTab] = await api.tabs.query({ active: true, currentWindow: true });
    if (activeTab && activeTab.id) {
      await quickCopyTab(activeTab);
    }
  }
});

async function openSidebar(windowId) {
  try {
    if (api.sidePanel && api.sidePanel.open) {
      const winId = windowId || (await api.windows.getCurrent()).id;
      await api.sidePanel.open({ windowId: winId });
    } else if (typeof browser !== 'undefined' && browser.sidebarAction && browser.sidebarAction.open) {
      await browser.sidebarAction.open();
    }
  } catch {
    // Ignore errors when user gesture is missing or API unavailable
  }
}

// Quick Copy Single Tab Handler
async function quickCopyTab(tab) {
  const settings = await loadSettings(api);
  const lang = settings.lang || 'ka';

  if (!tab || !tab.id || !isScriptableUrl(tab.url)) {
    if (tab?.id) {
      await flashBadge(tab.id, 'ERR', '#EF4444');
    }
    return;
  }

  try {
    const options = buildExtractionOptions(settings);
    const result = await extractSingleTab(tab.id, options);

    if (
      !result ||
      !result.content ||
      result.type === 'error' ||
      result.type === 'timeout' ||
      result.type === 'restricted'
    ) {
      await flashBadge(tab.id, 'ERR', '#EF4444');
      await showInPageToast(tab.id, getTranslation(lang, 'quick_copy_failed'), false);
      return;
    }

    const promptInstruction = getPromptInstruction(
      settings.promptPreset,
      settings.customPrompt,
      lang
    );

    const formatted = formatBundle({
      sources: [result],
      format: settings.outputFormat || 'xml',
      promptInstruction,
      lang,
      includeMetadata: settings.includeMetadata !== false
    });

    const copyRes = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (textToCopy) => {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(textToCopy);
            return true;
          }
        } catch {
          // Fallback below when document is unfocused or Clipboard API is denied
        }

        try {
          const textarea = document.createElement('textarea');
          textarea.value = textToCopy;
          textarea.setAttribute('readonly', '');
          textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
          (document.body || document.documentElement).appendChild(textarea);
          textarea.select();
          const copied = document.execCommand('copy');
          textarea.remove();
          return copied;
        } catch {
          return false;
        }
      },
      args: [formatted]
    });

    const didCopy = Boolean(copyRes?.[0]?.result);
    if (didCopy) {
      await flashBadge(tab.id, 'OK', '#10B981');
      await showInPageToast(tab.id, getTranslation(lang, 'quick_copy_copied'), true);
    } else {
      await flashBadge(tab.id, 'ERR', '#EF4444');
      await showInPageToast(tab.id, getTranslation(lang, 'quick_copy_failed'), false);
    }
  } catch (err) {
    console.error('Quick copy error:', err);
    await flashBadge(tab.id, 'ERR', '#EF4444');
    await showInPageToast(tab.id, getTranslation(lang, 'quick_copy_failed'), false);
  }
}

// Helper: Extract single tab safely
async function extractSingleTab(tabId, options) {
  let tab;
  try {
    tab = await api.tabs.get(tabId);
  } catch (err) {
    return {
      type: 'error',
      title: '',
      url: '',
      metadata: { error: err?.message || 'Tab not found' },
      content: `## ⚠️ Page\n*(Extraction error: ${err?.message || 'Tab not found'})*`
    };
  }

  if (!tab || !tab.url) {
    return {
      type: 'error',
      title: tab?.title || '',
      url: '',
      metadata: { error: 'Tab has no URL' },
      content: `## ⚠️ ${tab?.title || 'Page'}\n*(Extraction error: Tab has no URL)*`
    };
  }

  if (!isScriptableUrl(tab.url)) {
    return {
      type: 'restricted',
      title: tab.title || 'Internal Browser Page',
      url: tab.url,
      metadata: { restricted: true },
      content: `## ⚠️ ${tab.title || 'Internal Page'}\n- **URL:** ${tab.url}\n*(Browser security prevents reading content from restricted pages)*`
    };
  }

  try {
    await ensureScripts(tabId, tab.url);
  } catch (err) {
    return {
      type: 'error',
      title: tab.title || '',
      url: tab.url,
      metadata: { error: err?.message || 'Script injection failed' },
      content: `## ⚠️ ${tab.title || 'Page'}\n- **URL:** ${tab.url}\n*(Extraction error: ${err?.message || 'Script injection failed'})*`
    };
  }

  let timeoutId;
  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => {
      resolve({
        type: 'timeout',
        title: tab.title || '',
        url: tab.url,
        metadata: { timeout: true },
        content: `## ⚠️ ${tab.title || 'Page'}\n- **URL:** ${tab.url}\n*(Extraction timed out)*`
      });
    }, EXTRACTION_TIMEOUT_MS);
  });

  const messagePromise = (async () => {
    try {
      const response = await api.tabs.sendMessage(tabId, { action: 'EXTRACT_TAB', options });
      if (!response || !response.success || !response.data) {
        const errMsg = response?.error || 'Unknown extraction error';
        return {
          type: 'error',
          title: tab.title || '',
          url: tab.url,
          metadata: { error: errMsg },
          content: `## ⚠️ ${tab.title || 'Page'}\n- **URL:** ${tab.url}\n*(Extraction error: ${errMsg})*`
        };
      }
      return response.data;
    } catch (err) {
      const errMsg = err?.message || 'Failed to communicate with tab';
      return {
        type: 'error',
        title: tab.title || '',
        url: tab.url,
        metadata: { error: errMsg },
        content: `## ⚠️ ${tab.title || 'Page'}\n- **URL:** ${tab.url}\n*(Extraction error: ${errMsg})*`
      };
    }
  })();

  try {
    return await Promise.race([messagePromise, timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function extractTabsWithConcurrency(tabIds, options, concurrency = BATCH_CONCURRENCY) {
  const results = new Array(tabIds.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < tabIds.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await extractSingleTab(tabIds[current], options);
    }
  }

  const workerCount = Math.min(concurrency, tabIds.length);
  const workers = [];
  for (let i = 0; i < workerCount; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return results;
}

async function waitForTabComplete(tabId, timeoutMs = 8000) {
  try {
    const current = await api.tabs.get(tabId);
    if (current && current.status === 'complete') {
      return;
    }
  } catch {
    return;
  }

  await new Promise((resolve) => {
    let settled = false;
    let timerId;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      api.tabs.onUpdated.removeListener(listener);
      resolve();
    };

    const listener = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === 'complete') {
        cleanup();
      }
    };

    api.tabs.onUpdated.addListener(listener);
    timerId = setTimeout(cleanup, timeoutMs);
  });
}

// Runtime Message Router
api.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const { action } = request || {};

  if (action === 'GET_ALL_TABS') {
    (async () => {
      try {
        const tabs = await api.tabs.query({ currentWindow: true });
        const cleanTabs = tabs.map((t) => ({
          id: t.id,
          title: t.title || 'Untitled',
          url: t.url || '',
          favIconUrl: t.favIconUrl || '',
          active: Boolean(t.active),
          pinned: Boolean(t.pinned),
          status: t.status || 'complete',
          scriptable: isScriptableUrl(t.url)
        }));
        sendResponse({ success: true, tabs: cleanTabs });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (action === 'EXTRACT_MULTIPLE_TABS') {
    (async () => {
      try {
        const { tabIds, options } = request;
        if (!Array.isArray(tabIds) || tabIds.length === 0) {
          sendResponse({ success: true, results: [] });
          return;
        }
        const results = await extractTabsWithConcurrency(tabIds, options);
        sendResponse({ success: true, results });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (action === 'OPEN_SIDEBAR') {
    (async () => {
      await openSidebar(request.windowId || sender.tab?.windowId);
      sendResponse({ success: true });
    })();
    return true;
  }

  if (action === 'SET_SIDEBAR_DEFAULT') {
    (async () => {
      const alwaysOpenSidebar = Boolean(request.alwaysOpenSidebar);
      await saveSettings(api, { alwaysOpenSidebar });
      if (api.sidePanel && api.sidePanel.setPanelBehavior) {
        try {
          await api.sidePanel.setPanelBehavior({ openPanelOnActionClick: alwaysOpenSidebar });
        } catch {
          // Ignore if unsupported
        }
      }
      sendResponse({ success: true });
    })();
    return true;
  }

  if (action === 'SEND_TO_VENICE') {
    (async () => {
      try {
        const { text, lang } = request;
        const veniceTabs = await api.tabs.query({ url: '*://*.venice.ai/*' });
        let targetTab = null;

        if (veniceTabs.length > 0) {
          targetTab = veniceTabs[0];
          await api.tabs.update(targetTab.id, { active: true });
          if (targetTab.windowId) {
            await api.windows.update(targetTab.windowId, { focused: true });
          }
        } else {
          targetTab = await api.tabs.create({ url: 'https://venice.ai/chat', active: true });
          await waitForTabComplete(targetTab.id, 8000);
        }

        await api.scripting.executeScript({
          target: { tabId: targetTab.id },
          func: (payloadData) => {
            window.__COPYALL_VENICE_PAYLOAD__ = payloadData;
          },
          args: [{ text, lang: lang || 'ka' }]
        });

        await api.scripting.executeScript({
          target: { tabId: targetTab.id },
          files: ['content/venice-injector.js']
        });

        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (action === 'YT_OPEN_TRANSCRIPT_NOW') {
    (async () => {
      try {
        const { tabId } = request;
        const tab = await api.tabs.get(tabId);
        if (!tab || !isScriptableUrl(tab.url)) {
          sendResponse({ success: false, hasTranscript: false, error: 'Restricted tab' });
          return;
        }
        await ensureScripts(tabId, tab.url);
        const resp = await api.tabs.sendMessage(tabId, { action: 'YT_OPEN_TRANSCRIPT_ONLY' });
        const hasTranscript = Boolean(resp?.hasTranscript);
        sendResponse({ success: hasTranscript, hasTranscript });
      } catch (err) {
        sendResponse({ success: false, hasTranscript: false, error: err.message });
      }
    })();
    return true;
  }

  if (action === 'ENSURE_X_SCRIPTS') {
    (async () => {
      try {
        const { tabId } = request;
        const tab = await api.tabs.get(tabId);
        if (!tab || !isScriptableUrl(tab.url)) {
          sendResponse({ success: false, error: 'Restricted tab' });
          return;
        }
        await ensureScripts(tabId, tab.url);
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  return false;
});
