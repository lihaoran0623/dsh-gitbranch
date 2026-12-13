/** Host entry: one session-scoped service, shared by the owner-only route and tool. */
import { createGitBranchService, GitBranchError } from './git-service.js';

export const ROUTE_PATH = '/_dsh/git-branch';
const MAX_BODY_BYTES = 8 * 1024;

/** Resolve only a live requested Session via the committed workingDirectory service. */
export function resolveSessionCwd(ctx, sessionId) {
  if (typeof sessionId !== 'string' || !sessionId.trim()) throw new GitBranchError('no-session');
  const sessions = ctx.get('sessions');
  const workingDirectory = ctx.get('workingDirectory');
  if (typeof sessions?.get !== 'function' || typeof workingDirectory?.get !== 'function') throw new GitBranchError('service-unavailable');
  const session = sessions.get(sessionId);
  if (!session) throw new GitBranchError('unknown-session');
  return workingDirectory.get(session);
}

export function apply(ctx) {
  const service = createGitBranchService({ resolveCwd: (id) => resolveSessionCwd(ctx, id) });
  ctx.effect(() => {
    const unprovide = ctx.provide('gitBranch', service);
    return async () => { await service.dispose(); await unprovide(); };
  }, 'git-branch: service');
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact', path: ROUTE_PATH, handler: createHttpHandler(webCtx, service),
    }), 'git-branch: HTTP');
  });
  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => toolCtx.tools.register(createGitBranchTool(service)), 'git-branch: tool');
  });
}

export function createGitBranchTool(service) {
  return {
    name: 'git_branch',
    description: 'Read Git status/local branches, switch to a local branch, or pull the current upstream (fast-forward only) in this agent’s current session. Switching/pulling refuses dirty worktrees and in-progress operations.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['status', 'branches', 'switch', 'pull'] },
        branch: { type: 'string', description: 'Existing local target branch, required for switch.' },
        expectedBranch: { oneOf: [{ type: 'string' }, { type: 'null' }], description: 'Required for switch/pull: branch from the latest status; null means detached HEAD.' },
        expectedRepoRoot: { type: 'string', description: 'Required for switch/pull: repoRoot from the latest status.' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: 120_000,
    isConcurrencySafe: (args) => args?.action === 'status' || args?.action === 'branches',
    async execute(args, exec) {
      // No caller-supplied Session or path is accepted, including unadvertised keys.
      return service.run(exec.agent?.id, args, exec.signal);
    },
  };
}

export function createHttpHandler(ctx, service) {
  return async (req, res) => {
    let action;
    try {
      const connection = ctx.get('connection');
      if (typeof connection?.admit !== 'function') return sendJson(res, 503, { ok: false, reason: 'authentication-unavailable' });
      const admission = connection.admit(req);
      if (admission?.rejection !== undefined) return sendJson(res, admission.rejection, { ok: false, reason: 'unauthorized' });
      if (admission?.peer?.principal?.kind !== 'owner') return sendJson(res, 403, { ok: false, reason: 'forbidden' });
      if (req.method === 'GET') {
        const url = new URL(String(req.url ?? '/'), 'http://localhost');
        action = url.searchParams.get('action') || 'status';
        if (!['status', 'branches'].includes(action)) return sendJson(res, 400, { ok: false, reason: 'invalid-action' });
        return sendJson(res, 200, await service.run(url.searchParams.get('session'), { action }, admission.peer.signal));
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST');
        return sendJson(res, 405, { ok: false, reason: 'method-not-allowed' });
      }
      if (req.headers['x-dsh-git-branch'] !== '1') return sendJson(res, 403, { ok: false, action: null, reason: 'missing-mutation-header' });
      const type = req.headers['content-type'];
      if (typeof type !== 'string' || !/^application\/json(?:\s*;\s*charset=utf-8)?\s*$/i.test(type)) {
        return sendJson(res, 415, { ok: false, action: null, reason: 'json-required' });
      }
      const body = await readJson(req);
      action = body?.action;
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some((key) => !['sessionId', 'action', 'branch', 'expectedBranch', 'expectedRepoRoot'].includes(key))
        || !['switch', 'pull'].includes(action)) {
        return sendJson(res, 400, { ok: false, action: action ?? null, reason: 'invalid-request' });
      }
      const { sessionId, ...options } = body;
      return sendJson(res, 200, await service.run(sessionId, options, admission.peer.signal));
    } catch (error) {
      return sendJson(res, error.status || 500, { ok: false, ...(req.method === 'POST' ? { action: action ?? null } : {}),
        reason: error.reason || 'internal-error', message: error instanceof Error ? error.message : String(error) });
    } finally {
      // Drain rejected bodies without buffering them or invoking any operation.
      if (!req.complete) req.resume();
    }
  };
}

function readJson(req) {
  const bodyError = (status, reason) => Object.assign(new Error(reason), { status, reason });
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) return Promise.reject(bodyError(413, 'body-too-large'));
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    const finish = (error, body) => {
      clearTimeout(timer);
      req.off('data', onData); req.off('end', onEnd); req.off('error', onError); req.off('aborted', onAbort);
      if (error) reject(error); else resolve(body);
    };
    const onData = (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > MAX_BODY_BYTES) return finish(bodyError(413, 'body-too-large'));
      chunks.push(buffer);
    };
    const onEnd = () => {
      try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { finish(bodyError(400, 'invalid-json')); }
    };
    const onError = () => finish(bodyError(400, 'body-read-failed'));
    const onAbort = () => finish(bodyError(400, 'request-aborted'));
    const timer = setTimeout(() => finish(bodyError(408, 'body-timeout')), 10_000);
    timer.unref?.();
    req.on('data', onData); req.on('end', onEnd); req.on('error', onError); req.on('aborted', onAbort);
  });
}

function sendJson(res, status, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}
