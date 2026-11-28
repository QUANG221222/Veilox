import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

export async function startReceiver(fixtureUrl, {
  composer = new URL('composer.html', import.meta.url),
  scriptPolicy = '',
} = {}) {
  const url = new URL(fixtureUrl);
  const submitPath = new URL('receive', url).pathname;
  const page = await readFile(composer);
  const received = [];

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.method === 'GET' && new URL(request.url, url).pathname === url.pathname) {
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; connect-src 'self'; form-action 'self'; base-uri 'none'" + scriptPolicy,
      });
      response.end(page);
      return;
    }
    if (request.method !== 'POST' || request.url !== submitPath) {
      response.writeHead(404).end();
      return;
    }

    // Count every attempt at the POST route, including malformed payloads.
    const entry = { text: null };
    received.push(entry);
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > 400 * 1024) {
          response.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks).toString('utf8');
      const type = request.headers['content-type'];
      const text = type === 'application/json' ? JSON.parse(body)?.text :
        type === 'application/x-www-form-urlencoded' ? new URLSearchParams(body).get('text') : null;
      if (typeof text !== 'string') {
        response.writeHead(400).end();
        return;
      }
      entry.text = text;
      entry.parsedAt = performance.now();
      response.writeHead(204).end();
    } catch {
      response.writeHead(400).end();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(url.port), url.hostname, resolve);
  });
  return { server, received };
}
