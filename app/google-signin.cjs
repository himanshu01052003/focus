const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');

const waitTime = 180_000;
const tokenPattern = /^[\w-]+\.[\w-]+\.[\w-]+$/;

function createGoogleSignIn(openBrowser) {
  let current;

  function close(flow) {
    if (current === flow) current = undefined;
    clearTimeout(flow.timeout);
    flow.server.close();
    flow.server.closeAllConnections();
  }

  async function open({ apiKey, projectId }) {
    if (current) throw new Error('A Google sign-in request is already open.');
    if (!/^AIza[\w-]{24,}$/.test(apiKey) || !/^[a-z][a-z0-9-]{5,29}$/.test(projectId)) {
      throw new Error('Focus needs a Firebase configuration for Google sign-in.');
    }
    const key = randomUUID();
    const root = '/' + key + '/';
    const flow = { key, result: null };
    const assets = new Map([[root, ['google-signin.html', 'text/html']],
      [root + 'google-signin.mjs', ['google-signin.mjs', 'text/javascript']]]);

    flow.server = createServer({ headersTimeout: 5000, requestTimeout: 5000 }, async (request, response) => {
      const send = (code, type, data = '') => {
        response.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Opener-Policy': 'same-origin-allow-popups' });
        response.end(data);
      };
      try {
        if (request.headers.host !== new URL(flow.origin).host) return send(403, 'text/plain');
        if (request.method === 'GET' && assets.has(request.url)) {
          const [file, type] = assets.get(request.url);
          return send(200, type, await readFile(join(__dirname, 'ui', file)));
        }
        if (request.method !== 'POST' || request.url !== root + 'result') return send(404, 'text/plain');
        if (request.headers.origin !== flow.origin || request.headers['content-type'] !== 'application/json' || flow.result) {
          return send(403, 'text/plain');
        }
        let size = 0;
        const chunks = [];
        for await (const chunk of request) {
          size += chunk.length;
          if (size > 8192) return send(413, 'text/plain');
          chunks.push(chunk);
        }
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (flow.result) return send(403, 'text/plain');
        if (value?.cancelled === true) flow.result = { cancelled: true };
        else if (typeof value?.idToken === 'string' && tokenPattern.test(value.idToken)) flow.result = { idToken: value.idToken };
        else if (typeof value?.accessToken === 'string' && /^[\w.-]{16,4096}$/.test(value.accessToken)) flow.result = { accessToken: value.accessToken };
        else return send(400, 'text/plain');
        return send(200, 'text/plain', 'OK');
      } catch { if (!response.headersSent) send(400, 'text/plain'); }
    });
    flow.server.setTimeout(5000, socket => socket.destroy());
    current = flow;
    try {
      await new Promise((resolve, reject) => {
        flow.server.once('error', reject);
        flow.server.listen(0, '127.0.0.1', resolve);
      });
      flow.origin = 'http://localhost:' + flow.server.address().port;
      flow.timeout = setTimeout(() => close(flow), waitTime);
      flow.timeout.unref();
      await openBrowser(flow.origin + root + '#' + new URLSearchParams({ apiKey, projectId }));
      return key;
    } catch (error) {
      close(flow);
      throw error;
    }
  }

  function take(key) {
    if (!current || current.key !== key) return { expired: true };
    const result = current.result;
    if (result) close(current);
    return result;
  }

  function cancel(key) {
    if (current?.key === key) close(current);
    return true;
  }

  return { open, take, cancel };
}

module.exports = { createGoogleSignIn };
