// tools/serve.mjs: a bad request must get an error status, never end the process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const SERVE = fileURLToPath(new URL('../tools/serve.mjs', import.meta.url));

/** @returns {Promise<number>} a port that was free a moment ago */
function freePort() {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once('error', fail);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0;
      s.close(() => ok(port));
    });
  });
}

/**
 * GET a raw (unparsed) path, so a malformed escape reaches the server as sent.
 * @param {number} port
 * @param {string} path
 * @returns {Promise<number>} the status code
 */
function get(port, path) {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      res.resume();
      res.on('end', () => ok(res.statusCode ?? 0));
    });
    req.on('error', fail);
    req.end();
  });
}

test('serve: malformed escape gets 400 and the server keeps serving', async (t) => {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVE], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => { child.kill(); });
  await new Promise((ok, fail) => {
    child.stdout.once('data', ok);
    child.once('exit', (code) => fail(new Error(`serve exited early (${code})`)));
  });

  assert.equal(await get(port, '/README.md'), 200);
  assert.equal(await get(port, '/%E0%A4%A'), 400);
  assert.equal(await get(port, '/README.md'), 200, 'a valid path still answers after the bad one');
  assert.notEqual(await get(port, '/.git/HEAD'), 200, 'dot-paths such as .git/ are not served');
  assert.notEqual(await get(port, '/.git'), 200, 'dot-paths such as .git are not served');
});
