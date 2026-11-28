importScripts('config.js');

const fixture = globalThis.VEILOX_STAGE1B;

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || sender.url !== fixture.url) return false;
  if (
    message?.version !== fixture.version || message.kind !== 'inspect'
    || typeof message.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(message.id)
    || typeof message.text !== 'string'
    || new TextEncoder().encode(message.text).length > fixture.maxTextBytes
  ) return false;

  const { version, kind, id, text } = message;
  chrome.runtime.sendNativeMessage(fixture.host, { version, kind, id, text }).then(
    (reply) => respond(reply),
    () => respond(null),
  );
  return true;
});
