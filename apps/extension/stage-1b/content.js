(() => {
  const fixture = globalThis.VEILOX_STAGE1B;
  if (location.href !== fixture.url) return;

  const form = document.querySelector('#composer');
  const draft = document.querySelector('#draft');
  const status = document.querySelector('#status');
  if (!(form instanceof HTMLFormElement) || !(draft instanceof HTMLInputElement) || !status) return;

  let revision = 0;
  let pending = false;
  function setState(state, message) {
    status.dataset.veiloxState = state;
    status.textContent = message;
  }

  draft.addEventListener('input', () => { revision += 1; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (pending) return;

    const snapshot = draft.value;
    const checkedRevision = revision;
    if (new TextEncoder().encode(snapshot).length > fixture.maxTextBytes) {
      setState('unavailable', 'Draft exceeds the fixture inspection limit.');
      return;
    }

    pending = true;
    setState('checking', 'Checking the draft locally…');
    const id = crypto.randomUUID();
    const deadline = performance.now() + fixture.deadlineMs;
    let timer;

    try {
      const reply = await Promise.race([
        chrome.runtime.sendMessage({ version: fixture.version, kind: 'inspect', id, text: snapshot }),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), fixture.deadlineMs); }),
      ]);
      clearTimeout(timer);

      if (revision !== checkedRevision || draft.value !== snapshot) {
        setState('stale', 'Draft changed during inspection. Send again to check the new draft.');
        return;
      }
      if (
        performance.now() >= deadline || reply?.version !== fixture.version
        || reply.id !== id || reply.status !== 'ok'
        || Object.keys(reply).length !== 4 || !['allow', 'block', 'redact'].includes(reply.action)
      ) {
        setState('unavailable', 'No valid inspection result. The draft remains unsent.');
        return;
      }
      if (reply.action !== 'allow') {
        setState(reply.action, 'Edit the draft before sending.');
        return;
      }

      // Commit the checked payload without yielding after the revision check.
      const delivery = fetch(new URL('receive', fixture.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: snapshot }),
        redirect: 'error',
      });
      if (!(await delivery).ok) {
        setState('delivery_error', 'The receiver did not confirm delivery.');
        return;
      }
      setState('sent', 'Sent the checked draft.');
    } catch {
      setState('unavailable', 'The check or delivery did not complete.');
    } finally {
      clearTimeout(timer);
      pending = false;
    }
  }, { capture: true });

  setState('armed', 'Fixture ready to check the next Send.');
})();
