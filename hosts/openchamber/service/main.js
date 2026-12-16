'use strict';

// The OpenChamber panel calls this service through serviceRequest. The shared adapter uses
// its adjacent server/seamdeck.exe on Windows and a daemon socket on Unix.

const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { callCore, socketPath: coreSocketPath } = require('../../vscode/server');

const HOST = 'openchamber';
// A file moves as bytes, up to 64 MiB, plus the JSON around it.
const MAX_BODY_BYTES = 72 * 1024 * 1024;

/**
 * Where `seamdeck serve` listens. The host passes only PATH, HOME and temp to a service, so
 * XDG_RUNTIME_DIR is missing and the core's own default would point at the temp dir. Order: the
 * path the user bound in Settings → Extensions, the runtime dir of this user, the core default.
 */
function resolveSocket(env = process.env, uid = os.userInfo().uid, platform = process.platform) {
  try {
    const bound = JSON.parse(env.OPENCHAMBER_SERVICE_SOCKETS || '{}').seamdeck;
    if (typeof bound === 'string' && path.isAbsolute(bound)) return bound;
  } catch { /* a malformed map is the host's bug; fall through to the defaults */ }
  const runtime = env.XDG_RUNTIME_DIR || (platform === 'linux' ? `/run/user/${uid}` : undefined);
  return coreSocketPath({ ...env, XDG_RUNTIME_DIR: runtime }, uid);
}

function failure(code, message, kind = 'Bridge') {
  return { error: { code, message, data: { kind } } };
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function rpc(raw, socketPath) {
  let request;
  try { request = JSON.parse(raw); } catch { return failure(-32700, 'Invalid JSON', 'Parse'); }
  const { method, params, project } = request ?? {};
  if (typeof method !== 'string') return failure(-32600, 'Expected { method, params, project }', 'InvalidRequest');
  if (typeof project !== 'string' || !path.isAbsolute(project)) {
    return failure(-32000, 'Open a project in OpenChamber to use Seamdeck.');
  }
  if (method === 'insight.projects') {
    return { result: { projects: [{ path: project, name: path.basename(project) }] } };
  }
  try {
    return await callCore({ method, params, host: HOST, projectRoot: project, socketPath });
  } catch (error) {
    if (Number.isInteger(error.code)) {
      return failure(error.code, error.message, error.code === -32601 ? 'MethodNotFound' : 'InvalidParams');
    }
    if (!socketPath && process.platform === 'win32') {
      return failure(-32000, 'Cannot start the bundled core. Reinstall the Windows x64 OpenChamber ZIP.');
    }
    return failure(-32000, 'Cannot reach Seamdeck. Start the daemon with `seamdeck serve`.');
  }
}

function createServer({ token, socketPath = process.platform === 'win32' ? undefined : resolveSocket() }) {
  return http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, failure(-32000, 'Unauthorized', 'Auth'));
    const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && pathname === '/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && pathname === '/rpc') {
      try {
        return send(res, 200, await rpc(await readBody(req), socketPath));
      } catch (error) {
        return send(res, error.status ?? 500, failure(-32000, error.message));
      }
    }
    return send(res, 404, failure(-32601, 'Not found', 'MethodNotFound'));
  });
}

if (require.main === module) {
  const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  if (!Number.isInteger(port) || !token) {
    console.error('OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
    process.exit(1);
  }
  createServer({ token }).listen(port, '127.0.0.1');
}

module.exports = { createServer, resolveSocket, rpc };
