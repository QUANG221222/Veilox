import { hostName } from './host-name.mjs';

const VERSION = 2;
const POLICY = 'stage1a-v1';
const MAX_INPUT_BYTES = 64 * 1024;
const ACTIONS = new Set(['allow', 'block', 'redact']);
const supportedUrls = chrome.runtime.getManifest().content_scripts[0].matches;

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
  const id = crypto.randomUUID();
  const request = { version: VERSION, kind: message.kind, id };
  if (message.kind === 'inspect') {
    if (typeof message.text !== 'string') return false;
    if (new TextEncoder().encode(message.text).length > MAX_INPUT_BYTES) {
      reply('too-large');
      return false;
    }
    request.policyRevision = POLICY;
    request.text = message.text;
  }

  const timeout = setTimeout(() => reply('unavailable'), 2500);
  chrome.runtime.sendNativeMessage(hostName, request, (response) => {
    clearTimeout(timeout);
    if (chrome.runtime.lastError || response?.version !== VERSION ||
        response.id !== id || response.policyRevision !== POLICY) {
      reply('unavailable');
    } else if (request.kind === 'hello' && response.status === 'ready') {
      reply('ready');
    } else if (request.kind === 'inspect' && response.status === 'ok' && ACTIONS.has(response.action)) {
      reply(response.action);
    } else {
      reply('unavailable');
    }
  });
  return true;
});
