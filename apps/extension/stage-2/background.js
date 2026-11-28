import { hostName } from './host-name.mjs';

const VERSION = 3;
const MAX_INPUT_BYTES = 64 * 1024;
const ACTIONS = new Set(['allow', 'block', 'redact']);
const supportedUrls = chrome.runtime.getManifest().content_scripts[0].matches;

async function exchange(kind, fields = {}) {
  const id = crypto.randomUUID();
  const response = await chrome.runtime.sendNativeMessage(hostName, { version: VERSION, kind, id, ...fields });
  if (response?.version !== VERSION || response.id !== id) throw new Error('Incompatible local response');
  return response;
}

async function activeRevision() {
  const response = await exchange('hello');
  if (response.status !== 'ready' || typeof response.policyRevision !== 'string' ||
      !/^[0-9a-f]{32}-[1-9]\d{0,9}$/.test(response.policyRevision)) {
    throw new Error('Local policy unavailable');
  }
  return response.policyRevision;
}

async function decision(message, expired) {
  const policyRevision = await activeRevision();
  if (message.kind === 'hello') return 'ready';
  if (expired()) return 'unavailable';
  const response = await exchange('inspect', { policyRevision, text: message.text });
  if (response.status === 'error' && response.code === 'policy_changed') return 'policy-changed';
  if (response.status !== 'ok' || !ACTIONS.has(response.action) || response.policyRevision !== policyRevision) {
    return 'unavailable';
  }
  if (response.action === 'allow' && !expired() && await activeRevision() !== policyRevision) {
    return 'policy-changed';
  }
  return response.action;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
      !supportedUrls.some((pattern) => {
        if (!sender.url) return false;
        const actual = new URL(sender.url);
        const expected = new URL(pattern.slice(0, -1));
        return actual.protocol === expected.protocol && actual.hostname === expected.hostname &&
          actual.pathname.startsWith(expected.pathname);
      })) return false;

  if (message?.kind !== 'hello' && message?.kind !== 'inspect') return false;
  if (message.kind === 'inspect') {
    if (typeof message.text !== 'string') return false;
    if (new TextEncoder().encode(message.text).length > MAX_INPUT_BYTES) {
      reply('too-large');
      return false;
    }
  }

  let expired = false;
  const deadline = performance.now() + 2500;
  const timeout = setTimeout(() => {
    expired = true;
    reply('unavailable');
  }, 2500);
  void decision(message, () => expired || performance.now() >= deadline).catch(() => 'unavailable').then((result) => {
    clearTimeout(timeout);
    if (!expired) reply(performance.now() < deadline ? result : 'unavailable');
  });
  return true;
});
