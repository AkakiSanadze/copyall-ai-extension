/**
 * CopyAll AI - Background Orchestrator
 * Supports Chrome (Service Worker) and Firefox (Background Script)
 */

const api = typeof browser !== 'undefined' ? browser : chrome;

// Setup Context Menus and Panel Behavior on install
api.runtime.onInstalled.addListener(() => {
  try {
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
  } catch (e) {
    // Menu item might already exist
  }

  // Restore sidebar behavior preference in Chrome
  if (api.sidePanel && api.sidePanel.setPanelBehavior) {
    api.storage.local.get(['alwaysOpenSidebar'], (res) => {
      if (res.alwaysOpenSidebar) {
        api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
      }
    });
  }
});

// Context Menu clicks
api.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'copyall_open_sidebar') {
    openSidebar(tab?.windowId);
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
    if (activeTab) {
      await quickCopyTab(activeTab);
    }
  }
});

async function openSidebar(windowId) {
  if (api.sidePanel && api.sidePanel.open) {
    const winId = windowId || (await api.windows.getCurrent()).id;
    api.sidePanel.open({ windowId: winId }).catch(() => {});
  } else if (typeof browser !== 'undefined' && browser.sidebarAction && browser.sidebarAction.open) {
    browser.sidebarAction.open().catch(() => {});
  }
}

// Quick Copy Single Tab Handler
async function quickCopyTab(tab) {
  try {
    const results = await extractSingleTab(tab.id, {
      cleanNoise: true,
      includeLinks: true,
      includeTables: true,
      ytTranscript: true,
      ytComments: true
    });

    if (results && results.content) {
      // Inject clipboard write into active tab
      await api.scripting.executeScript({
        target: { tabId: tab.id },
        func: (textToCopy) => {
          navigator.clipboard.writeText(textToCopy);
        },
        args: [results.content]
      });

      // Show temporary badge
      api.action.setBadgeText({ text: 'COPIED', tabId: tab.id });
      api.action.setBadgeBackgroundColor({ color: '#10B981', tabId: tab.id });
      setTimeout(() => {
        api.action.setBadgeText({ text: '', tabId: tab.id });
      }, 2500);
    }
  } catch (err) {
    console.error('Quick copy error:', err);
  }
}

// Helper: Check if URL can be scripted
function isScriptableUrl(url) {
  if (!url) return false;
  const restrictedProtocols = [
    'chrome:',
    'chrome-extension:',
    'about:',
    'moz-extension:',
    'edge:',
    'view-source:',
    'devtools:'
  ];
  return !restrictedProtocols.some((prefix) => url.startsWith(prefix));
}

// Helper: Extract single tab safely
async function extractSingleTab(tabId, options) {
  const tab = await api.tabs.get(tabId);
  if (!tab || !tab.url) {
    throw new Error('Tab not found');
  }

  if (!isScriptableUrl(tab.url)) {
    return {
      type: 'restricted',
      title: tab.title || 'Internal Browser Page',
      url: tab.url,
      metadata: { restricted: true },
      content: `## ⚠️ ${tab.title || 'Internal Page'}\n- **URL:** ${tab.url}\n*(Browser security prevents reading content from internal browser pages like chrome:// or about:)*`
    };
  }

  // Inject MAIN-world page bridge (for React Fiber, Polymer & subtitles)
  try {
    await api.scripting.executeScript({
      target: { tabId },
      files: ['content/page-bridge.js'],
      world: 'MAIN'
    });
  } catch (err) {
    // Graceful fallback if browser does not support world: 'MAIN'
  }

  // Inject content script bundle
  try {
    await api.scripting.executeScript({
      target: { tabId },
      files: ['content/extractor-bundle.js']
    });
  } catch (err) {
    console.warn(`Injection notice for tab ${tabId}:`, err.message);
  }

  // Send extraction message with a 45-second timeout (for deep auto-scroll and comments)
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve({
        type: 'timeout',
        title: tab.title || '',
        url: tab.url,
        metadata: { timeout: true },
        content: `## ⚠️ ${tab.title || 'Page'}\n- **URL:** ${tab.url}\n*(Extraction timed out)*`
      });
    }, 45000);

    api.tabs.sendMessage(tabId, { action: 'EXTRACT_TAB', options }, (response) => {
      clearTimeout(timeout);
      if (api.runtime.lastError || !response || !response.success) {
        const errMsg = api.runtime.lastError?.message || response?.error || 'Unknown error';
        resolve({
          type: 'error',
          title: tab.title || '',
          url: tab.url,
          metadata: { error: errMsg },
          content: `## ⚠️ ${tab.title || 'Page'}\n- **URL:** ${tab.url}\n*(Extraction error: ${errMsg})*`
        });
      } else {
        resolve(response.data);
      }
    });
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
          active: !!t.active,
          pinned: !!t.pinned,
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
        const results = [];
        for (let i = 0; i < tabIds.length; i++) {
          const tabId = tabIds[i];
          const result = await extractSingleTab(tabId, options);
          results.push(result);
        }
        sendResponse({ success: true, results });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (action === 'OPEN_SIDEBAR') {
    openSidebar(sender.tab?.windowId);
    sendResponse({ success: true });
    return true;
  }

  if (action === 'SET_SIDEBAR_DEFAULT') {
    const { alwaysOpenSidebar } = request;
    api.storage.local.set({ alwaysOpenSidebar });
    if (api.sidePanel && api.sidePanel.setPanelBehavior) {
      api.sidePanel
        .setPanelBehavior({ openPanelOnActionClick: !!alwaysOpenSidebar })
        .catch(() => {});
    }
    sendResponse({ success: true });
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
          // Wait for load completion
          await new Promise((resolve) => {
            const listener = (tabId, info) => {
              if (tabId === targetTab.id && info.status === 'complete') {
                api.tabs.onUpdated.removeListener(listener);
                resolve();
              }
            };
            api.tabs.onUpdated.addListener(listener);
            setTimeout(resolve, 8000); // 8s timeout fallback
          });
        }

        // Inject payload and injector script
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
        try {
          await api.scripting.executeScript({
            target: { tabId },
            files: ['content/page-bridge.js'],
            world: 'MAIN'
          });
        } catch (e) {}

        await api.scripting.executeScript({
          target: { tabId },
          files: ['content/extractor-bundle.js']
        });

        api.tabs.sendMessage(tabId, { action: 'YT_OPEN_TRANSCRIPT_ONLY' }, (resp) => {
          sendResponse(resp || { success: true });
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (action === 'ENSURE_X_SCRIPTS') {
    (async () => {
      try {
        const { tabId } = request;
        try {
          await api.scripting.executeScript({
            target: { tabId },
            files: ['content/page-bridge.js'],
            world: 'MAIN'
          });
        } catch (e) {}

        await api.scripting.executeScript({
          target: { tabId },
          files: ['content/extractor-bundle.js']
        });
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  return false;
});
