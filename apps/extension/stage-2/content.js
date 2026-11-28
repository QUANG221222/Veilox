(() => {
  const EDITOR = '#prompt-textarea, textarea#mobile-composer-prompt';
  const DESKTOP_SEND = 'button[data-testid="send-button"]';
  const TEXTAREA_SEND = 'button[type="submit"]';
  const messages = {
    connecting: 'Đang kết nối bộ quét cục bộ…',
    ready: 'Sẵn sàng kiểm tra khi gửi',
    checking: 'Đang kiểm tra bản nháp…',
    block: 'Đã giữ bản nháp. Hãy xóa dữ liệu nhạy cảm như email, khóa, token hoặc mật khẩu rồi thử lại.',
    redact: 'Đã giữ bản nháp. Hãy xóa dữ liệu nhạy cảm rồi thử lại.',
    stale: 'Bản nháp đã thay đổi. Hãy kiểm tra lại rồi bấm gửi.',
    'policy-changed': 'Đã giữ bản nháp. Chính sách vừa thay đổi. Hãy bấm gửi lại để kiểm tra.',
    released: 'Đã kiểm tra và cho phép gửi',
    unavailable: 'Đã giữ bản nháp. Bộ quét cục bộ chưa kết nối.',
    offline: 'Bộ quét cục bộ chưa kết nối',
    unsupported: 'Chưa nhận diện được ô soạn văn bản',
    'form-changed': 'Đã giữ bản nháp. Chưa nhận diện được nút gửi.',
    'too-large': 'Đã giữ bản nháp. Hãy rút gọn xuống dưới 64 KiB.',
  };
  let badge;
  let state = 'connecting';
  let host = 'connecting';
  let pending;
  let released;
  let replay;
  let revision = 0;
  let composing = false;

  window.navigation?.addEventListener('navigate', (event) => {
    if (pending && event.destination.url !== pending.href) pending.changed = true;
  });

  function editor() {
    const matches = Array.from(document.querySelectorAll(EDITOR)).filter((element) =>
      element.getClientRects().length && (element instanceof HTMLTextAreaElement || element.isContentEditable));
    return matches.length === 1 ? matches[0] : null;
  }

  function composer() {
    const element = editor();
    const form = element?.closest('form');
    const selector = element?.id === 'mobile-composer-prompt' ? TEXTAREA_SEND : DESKTOP_SEND;
    const controls = form ? Array.from(form.querySelectorAll(selector)).filter((button) =>
      button.getClientRects().length) : [];
    const button = controls.length === 1 ? controls[0] : null;
    return { element, form, button };
  }

  function readDraft(element) {
    return element instanceof HTMLTextAreaElement ? element.value : element.innerText;
  }

  function show(next) {
    state = next;
    if (!document.body) return;
    if (!badge?.isConnected) {
      badge = document.createElement('div');
      badge.id = 'veilox-stage2-status';
      badge.lang = 'vi';
      badge.setAttribute('role', 'status');
      badge.setAttribute('aria-atomic', 'true');
      document.body.append(badge);
    }
    if (badge.dataset.state === next) return;
    badge.dataset.state = next;
    badge.textContent = 'VEILOX · ' + messages[next];
  }

  function idle() {
    const { form } = composer();
    show(form ? host : 'unsupported');
  }

  async function ask(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return 'unavailable';
    }
  }

  async function askBeforeDeadline(message, deadline) {
    let timeout;
    try {
      return await Promise.race([
        ask(message),
        new Promise((resolve) => {
          timeout = setTimeout(() => resolve('unavailable'), Math.max(0, deadline - performance.now()));
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  function sameDraft(attempt, current) {
    return attempt.element === current.element && attempt.form === current.form &&
      attempt.button === current.button && attempt.href === location.href &&
      attempt.revision === revision && attempt.text === readDraft(current.element);
  }

  function hold(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  async function inspect(event, current) {
    const deadline = performance.now() + 2500;
    hold(event);
    if (pending) return;
    const { element, button } = current;
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') {
      show('form-changed');
      return;
    }

    const text = readDraft(element);
    if (!text.trim()) return;
    if (released && sameDraft(released, current)) return;

    const attempt = { ...current, text, revision, href: location.href };
    const tracksEditableMarkup = !(element instanceof HTMLTextAreaElement);
    const changes = new MutationObserver((records) => {
      // A textarea's child nodes can update defaultValue without changing the live draft.
      if (records.some((record) => (tracksEditableMarkup && element.contains(record.target)) ||
          Array.from(record.removedNodes).some((node) => node.contains(element) || node.contains(button)))) {
        attempt.changed = true;
      }
    });
    changes.observe(document, { subtree: true, childList: true, characterData: true });
    pending = attempt;
    show('checking');
    const result = await askBeforeDeadline({ kind: 'inspect', text }, deadline);
    // Deliver any queued mutation records before the final comparison.
    await Promise.resolve();
    changes.disconnect();
    pending = null;
    host = result === 'unavailable' ? 'offline' : result === 'too-large' ? host : 'ready';

    if (attempt.changed || !sameDraft(attempt, composer())) {
      show('stale');
      return;
    }
    if (result !== 'allow') {
      show(['block', 'redact', 'too-large', 'policy-changed'].includes(result) ? result : 'unavailable');
      return;
    }
    if (button.disabled || button.getAttribute('aria-disabled') === 'true') {
      show('form-changed');
      return;
    }
    show('released');
    if (performance.now() >= deadline) {
      show('unavailable');
      return;
    }
    released = attempt;
    replay = { button, form: current.form, clicked: false, submitted: false };
    try {
      button.click();
    } finally {
      replay = null;
    }
  }

  window.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button) return;
    if (replay?.button === button && !replay.clicked) {
      replay.clicked = true;
      return;
    }
    const current = composer();
    if (button === current.button || (button.matches(DESKTOP_SEND) &&
        current.element && button.closest('form') === current.form)) {
      void inspect(event, current);
    } else if (button.matches(DESKTOP_SEND) ||
        (current.element?.id === 'mobile-composer-prompt' && button.matches(TEXTAREA_SEND) &&
          button.closest('form') === current.form)) {
      hold(event);
      show('form-changed');
    }
  }, true);

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || composing || event.keyCode === 229 ||
        event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const current = composer();
    if (!current.element?.contains(event.target)) return;
    if (event.repeat) {
      hold(event);
      return;
    }
    void inspect(event, current);
  }, true);

  window.addEventListener('submit', (event) => {
    if (replay?.form === event.target && replay.clicked && !replay.submitted &&
        (!event.submitter || event.submitter === replay.button)) {
      replay.submitted = true;
      return;
    }
    const current = composer();
    if (event.target === current.form) void inspect(event, current);
  }, true);

  for (const type of ['beforeinput', 'input', 'compositionstart', 'compositionend']) {
    window.addEventListener(type, (event) => {
      if (!editor()?.contains(event.target) && !pending?.element.contains(event.target)) return;
      revision++;
      if (type === 'compositionstart') composing = true;
      if (type === 'compositionend') composing = false;
      if (!pending && state !== host) idle();
    }, true);
  }
  window.addEventListener('focusout', (event) => {
    if (editor()?.contains(event.target)) composing = false;
  }, true);

  let lastEditor;
  const discover = new MutationObserver(() => {
    const current = editor();
    if (!document.body || (badge?.isConnected && current === lastEditor)) return;
    lastEditor = current;
    composing = false;
    if (!pending) idle();
  });
  discover.observe(document, { subtree: true, childList: true });
  void ask({ kind: 'hello' }).then((result) => {
    if (host !== 'connecting') return;
    host = result === 'ready' ? 'ready' : 'offline';
    if (!pending && ['connecting', 'unsupported'].includes(state)) idle();
  });
})();
