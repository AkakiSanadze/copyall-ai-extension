/**
 * CopyAll AI - Venice.ai Direct Context Injector
 * Injects context directly into Venice.ai chat input with React state trigger & toast.
 */

(function () {
  const payload = window.__COPYALL_VENICE_PAYLOAD__;
  if (!payload || !payload.text) return;

  function showToast(message, isSuccess = true) {
    const existing = document.getElementById('copyall-venice-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'copyall-venice-toast';
    toast.style.cssText = `
      position: fixed;
      top: 24px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 9999999;
      background: ${isSuccess ? 'rgba(16, 185, 129, 0.95)' : 'rgba(239, 68, 68, 0.95)'};
      color: #FFFFFF;
      padding: 12px 24px;
      border-radius: 9999px;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 14px;
      font-weight: 600;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
      backdrop-filter: blur(8px);
      transition: all 0.3s ease;
      display: flex;
      align-items: center;
      gap: 10px;
    `;
    const iconSpan = document.createElement('span');
    iconSpan.textContent = isSuccess ? '⚡' : '⚠️';
    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    toast.append(iconSpan, msgSpan);
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-10px)';
      setTimeout(() => toast.remove(), 400);
    }, 4500);
  }

  function findChatInput() {
    // Check common selectors on Venice.ai
    const selectors = [
      'textarea[placeholder*="Ask"]',
      'textarea[placeholder*="message"]',
      'textarea[placeholder*="Venice"]',
      'textarea',
      '[contenteditable="true"][role="textbox"]',
      '[contenteditable="true"]',
      'input[type="text"][placeholder*="message"]'
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        return el;
      }
    }
    return null;
  }

  function injectText(inputEl, text) {
    inputEl.focus();

    if (inputEl.tagName.toLowerCase() === 'textarea' || inputEl.tagName.toLowerCase() === 'input') {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      )?.set || Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set;

      if (nativeSetter) {
        nativeSetter.call(inputEl, text);
      } else {
        inputEl.value = text;
      }

      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (inputEl.isContentEditable) {
      inputEl.focus();
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    }

    // Scroll to input
    inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  let attempts = 0;
  const maxAttempts = 20;

  function attemptInjection() {
    const input = findChatInput();
    if (input) {
      injectText(input, payload.text);
      const isKa = payload.lang === 'ka';
      const msg = isKa
        ? 'კონტექსტი წარმატებით ჩაისვა Venice.ai-ში! (ასევე კლიპბორდშია)'
        : 'Context successfully injected into Venice.ai! (Also in clipboard)';
      showToast(msg, true);
    } else if (attempts < maxAttempts) {
      attempts++;
      setTimeout(attemptInjection, 300);
    } else {
      const isKa = payload.lang === 'ka';
      const msg = isKa
        ? 'ტექსტი დაკოპირდა კლიპბორდში! ჩასვით (Ctrl+V) სასურველ ველში.'
        : 'Context copied to clipboard! Paste (Ctrl+V) into the chat.';
      showToast(msg, false);
    }
  }

  attemptInjection();
})();
