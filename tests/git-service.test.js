import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { createServer, request } from 'node:http';
import { GitBranchService, GitBranchError, GIT_TIMEOUTS } from '../git-service.js';
import { apply, createGitBranchTool, createHttpHandler, resolveSessionCwd } from '../index.js';

const exec = promisify(nodeExecFile);
async function git(cwd, ...args) {
  const env = { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_') && !['GIT_TERMINAL_PROMPT', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL'].includes(key)) delete env[key];
  return (await exec('git', ['-C', cwd, '-c', 'core.hooksPath=/dev/null', ...args], { env, timeout: 10_000, maxBuffer: 256 * 1024 })).stdout.trim();
}
async function identity(path) {
  await git(path, 'config', 'user.name', 'Git Branch Test');
  await git(path, 'config', 'user.email', 'git-branch-test@example.invalid');
  await git(path, 'config', 'commit.gpgSign', 'false');
}
async function commit(path, name, content = name) {
  await writeFile(join(path, name), content);
  await git(path, 'add', '--', name);
  await git(path, 'commit', '-m', name);
}
async function fixture(t, remote = false, extra = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dsh-git-branch-test-')));
  const repo = join(root, 'repo');
  await mkdir(repo);
  await git(repo, 'init', '-b', 'main');
  await identity(repo);
  await commit(repo, 'tracked.txt', 'original\n');
  await git(repo, 'branch', 'feature');
  const sessions = new Map([['current', { id: 'current', header: { cwd: repo } }]]);
  let cwd = repo;
  const ctx = { get: (key) => key === 'sessions' ? { get: (id) => sessions.get(id) } : key === 'workingDirectory' ? { get: () => cwd, defaultDirectory: root } : undefined };
  const service = new GitBranchService({ resolveCwd: (id) => resolveSessionCwd(ctx, id), ...extra });
  t.after(async () => {
    await service.dispose();
    // Verify the resolved unique fixture root before deleting anything.
    const target = await realpath(root);
    assert.equal(target, root);
    assert.ok(isAbsolute(target) && basename(target).startsWith('dsh-git-branch-test-'));
    assert.equal(resolve(target, '..'), await realpath(tmpdir()));
    await rm(target, { recursive: true, force: true });
  });
  const f = { root, repo, service, ctx, sessions, setCwd: (value) => { cwd = value; },
    status: () => service.run('current', { action: 'status' }),
    mutation: async (action, branch, expected) => {
      const snapshot = expected ?? await service.run('current', { action: 'status' });
      return service.run('current', { action, ...(branch !== undefined ? { branch } : {}), expectedBranch: snapshot.branch, expectedRepoRoot: snapshot.repoRoot });
    } };
  if (remote) {
    f.remote = join(root, 'remote.git');
    await git(root, 'init', '--bare', '--initial-branch=main', f.remote);
    await git(repo, 'remote', 'add', 'origin', f.remote);
    await git(repo, 'push', '-u', 'origin', 'main');
    f.peer = join(root, 'peer');
    await git(root, 'clone', f.remote, f.peer);
    await identity(f.peer);
  }
  return f;
}

const mutationOptions = (snapshot, action = 'switch', branch = 'feature') => ({ action, ...(action === 'switch' ? { branch } : {}), expectedBranch: snapshot.branch, expectedRepoRoot: snapshot.repoRoot });

test('status and local branches expose only agreed snapshots, including session subdirectory', async (t) => {
  const f = await fixture(t);
  const sub = join(f.repo, 'sub');
  await mkdir(sub); f.setCwd(sub);
  const result = await f.service.run('current', { action: 'branches' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.branches, ['feature', 'main']);
  assert.equal(result.repoRoot, f.repo);
  assert.deepEqual(Object.keys(result.snapshot).sort(), ['ok', 'branch', 'detached', 'shortHead', 'dirty', 'changed', 'repoRoot', 'path', 'upstream'].sort());
  assert.equal(result.snapshot.path, sub);
  assert.equal(result.snapshot.branch, 'main');
  assert.equal(result.snapshot.dirty, false);
  assert.equal(result.snapshot.upstream, null);
  assert.match(result.snapshot.shortHead, /^[0-9a-f]+$/);
});

test('switch succeeds without force, then stale expected branch fails', async (t) => {
  const f = await fixture(t);
  const before = await f.status();
  const result = await f.mutation('switch', 'feature', before);
  assert.equal(result.ok, true); assert.equal(result.action, 'switch');
  assert.equal(result.snapshot.branch, 'feature');
  const stale = await f.mutation('switch', 'main', before);
  assert.equal(stale.reason, 'stale-branch');
  assert.equal(await git(f.repo, 'branch', '--show-current'), 'feature');
});

test('switch requires a branch, expectations, and an existing exact local ref', async (t) => {
  const f = await fixture(t);
  const snapshot = await f.status();
  assert.equal((await f.service.run('current', { action: 'switch' })).reason, 'missing-expectation');
  assert.equal((await f.service.run('current', mutationOptions(snapshot, 'switch', ''))).reason, 'no-branch');
  for (const branch of ['missing', '--force', '-f', 'feature\nmain', '@{-1}']) {
    const result = await f.mutation('switch', branch);
    assert.equal(result.reason, 'invalid-branch', branch);
  }
  await git(f.repo, 'update-ref', 'refs/heads/-force', 'HEAD');
  assert.equal((await f.mutation('switch', '-force')).reason, 'invalid-branch');
  assert.equal((await f.status()).branch, 'main');
});

test('dirty tracked, staged and untracked changes protect switch and pull without overwrites', async (t) => {
  const f = await fixture(t, true);
  await writeFile(join(f.repo, 'tracked.txt'), 'local change\n');
  await writeFile(join(f.repo, 'untracked.txt'), 'untracked');
  let snapshot = await f.status();
  assert.equal(snapshot.changed, 2); assert.equal(snapshot.dirty, true);
  assert.equal((await f.mutation('switch', 'feature')).reason, 'dirty');
  assert.equal((await f.mutation('pull')).reason, 'dirty');
  await git(f.repo, 'add', 'tracked.txt');
  assert.equal((await f.mutation('switch', 'feature')).reason, 'dirty');
  assert.equal(await readFile(join(f.repo, 'tracked.txt'), 'utf8'), 'local change\n');
  assert.equal(await git(f.repo, 'branch', '--show-current'), 'main');
});

test('missing upstream and detached pull are rejected; detached can switch with null expectation', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.mutation('pull')).reason, 'no-upstream');
  await git(f.repo, 'checkout', '--detach');
  const detached = await f.status();
  assert.equal(detached.branch, null); assert.equal(detached.detached, true);
  assert.equal((await f.mutation('pull', undefined, detached)).reason, 'detached');
  assert.equal((await f.mutation('switch', 'feature', detached)).ok, true);
});

test('pull uses explicitly configured upstream, ff succeeds and up-to-date output is retained', async (t) => {
  const f = await fixture(t, true);
  // Ensure command-line ff/no-rebase overrides repository pull configuration.
  await git(f.repo, 'config', 'pull.rebase', 'true');
  await git(f.repo, 'config', 'pull.ff', 'false');
  const before = await f.status();
  assert.equal(before.upstream, 'origin/main');
  await commit(f.peer, 'remote.txt'); await git(f.peer, 'push', 'origin', 'main');
  const pulled = await f.mutation('pull');
  assert.equal(pulled.ok, true, pulled.output || pulled.message);
  assert.notEqual(pulled.snapshot.shortHead, before.shortHead);
  assert.equal(await git(f.repo, 'rev-parse', 'HEAD'), await git(f.peer, 'rev-parse', 'HEAD'));
  const latest = await f.mutation('pull');
  assert.equal(latest.ok, true); assert.match(latest.output, /Already up to date/);
});

test('pull divergence fails ff-only without merge/rebase/force or changing local HEAD', async (t) => {
  const f = await fixture(t, true);
  await commit(f.repo, 'local.txt');
  await commit(f.peer, 'remote.txt'); await git(f.peer, 'push', 'origin', 'main');
  const localHead = await git(f.repo, 'rev-parse', 'HEAD');
  const result = await f.mutation('pull');
  assert.equal(result.ok, false); assert.equal(result.reason, 'not-fast-forward', result.output);
  assert.match(result.output, /fast-forward|divergent/i);
  assert.equal(await git(f.repo, 'rev-parse', 'HEAD'), localHead);
  assert.equal(await git(f.repo, 'status', '--porcelain'), '');
});

test('pull honours a non-default explicit upstream instead of remote HEAD', async (t) => {
  const f = await fixture(t, true);
  await git(f.peer, 'switch', '-c', 'release'); await commit(f.peer, 'release.txt');
  await git(f.peer, 'push', 'origin', 'release');
  await git(f.repo, 'fetch', 'origin');
  await git(f.repo, 'branch', '--set-upstream-to=origin/release', 'main');
  const result = await f.mutation('pull');
  assert.equal(result.ok, true, result.output);
  assert.equal(result.snapshot.upstream, 'origin/release');
  assert.equal(await git(f.repo, 'rev-parse', 'HEAD'), await git(f.peer, 'rev-parse', 'HEAD'));
});

test('merge/rebase/sequencer markers refuse mutation even with a clean worktree', async (t) => {
  const f = await fixture(t, true);
  const gitDir = await git(f.repo, 'rev-parse', '--absolute-git-dir');
  for (const marker of ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer', 'CHERRY_PICK_HEAD']) {
    const markerPath = join(gitDir, marker);
    if (marker.includes('rebase') || marker === 'sequencer') await mkdir(markerPath);
    else await writeFile(markerPath, await git(f.repo, 'rev-parse', 'HEAD'));
    assert.equal((await f.mutation('switch', 'feature')).reason, 'in-progress', marker);
    assert.equal((await f.mutation('pull')).reason, 'in-progress', marker);
    // Verified fixture-only marker before removal.
    assert.equal(resolve(markerPath, '..'), gitDir);
    await rm(markerPath, { recursive: true });
  }
});

test('strict unknown/missing Session and non-repository cwd never fallback to header/default/process', async (t) => {
  const f = await fixture(t);
  for (const id of ['unknown', '', null, undefined]) {
    const result = await f.service.run(id, { action: 'status' });
    assert.equal(result.ok, false); assert.equal(result.reason, id === 'unknown' ? 'unknown-session' : 'no-session');
  }
  f.setCwd(f.root);
  assert.equal((await f.status()).reason, 'no-repository');
  assert.equal((await f.service.run('unknown', { action: 'pull', expectedBranch: 'main', expectedRepoRoot: f.repo })).reason, 'unknown-session');
  assert.throws(() => resolveSessionCwd({ get: () => undefined }, 'current'), /service-unavailable/);
});

test('stale repoRoot and Session cwd change are rejected before mutation', async (t) => {
  const f = await fixture(t);
  const snapshot = await f.status();
  const stale = await f.service.run('current', { ...mutationOptions(snapshot), expectedRepoRoot: f.root });
  assert.equal(stale.reason, 'stale-repository');
  const second = join(f.root, 'second'); await mkdir(second); await git(second, 'init', '-b', 'main'); await identity(second); await commit(second, 'other'); await git(second, 'branch', 'feature');
  f.setCwd(second);
  assert.equal((await f.mutation('switch', 'feature', snapshot)).reason, 'stale-repository');
  assert.equal(await git(second, 'branch', '--show-current'), 'main');
  let calls = 0;
  const moving = new GitBranchService({ resolveCwd: () => ++calls >= 2 ? second : f.repo });
  t.after(() => moving.dispose());
  assert.equal((await moving.run('current', mutationOptions(snapshot))).reason, 'stale-repository');
});

test('common-dir lock rejects overlap across linked worktrees and releases after errors', async (t) => {
  const f = await fixture(t);
  const worktree = join(f.root, 'linked'); await git(f.repo, 'worktree', 'add', worktree, 'feature');
  let release; let entered;
  const enteredPromise = new Promise((r) => { entered = r; });
  const releasePromise = new Promise((r) => { release = r; });
  const original = f.service.snapshot.bind(f.service);
  let pause = true;
  f.service.snapshot = async (...args) => { if (pause) { pause = false; entered(); await releasePromise; } return original(...args); };
  const pending = f.status(); await enteredPromise;
  const other = new GitBranchService({ resolveCwd: () => worktree }); t.after(() => other.dispose());
  assert.equal((await other.run('linked', { action: 'status' })).reason, 'busy');
  assert.equal((await other.run('linked', { action: 'switch', branch: 'main', expectedBranch: 'feature', expectedRepoRoot: worktree })).reason, 'busy');
  release(); assert.equal((await pending).ok, true);
  assert.equal((await other.run('linked', { action: 'status' })).ok, true);
  assert.equal((await f.mutation('switch', 'feature')).reason, 'switch-failed'); // already checked out in other worktree
  assert.equal((await f.status()).ok, true);
});

test('status is fresh and inherited GIT_DIR/GIT_WORK_TREE cannot redirect the repository', async (t) => {
  const f = await fixture(t);
  const originalDir = process.env.GIT_DIR; const originalWorkTree = process.env.GIT_WORK_TREE;
  process.env.GIT_DIR = join(f.root, 'does-not-exist'); process.env.GIT_WORK_TREE = f.root;
  try {
    assert.equal((await f.status()).branch, 'main');
    await writeFile(join(f.repo, 'fresh.txt'), 'fresh');
    assert.equal((await f.status()).changed, 1);
  } finally {
    if (originalDir === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = originalDir;
    if (originalWorkTree === undefined) delete process.env.GIT_WORK_TREE; else process.env.GIT_WORK_TREE = originalWorkTree;
  }
});

test('command policies bound time/output, disable interactive authentication and hooks', async (t) => {
  let invocation;
  const service = new GitBranchService({ resolveCwd: () => '/unused', execFile: (file, args, options, callback) => {
    invocation = { file, args, options };
    queueMicrotask(() => callback(null, 'x'.repeat(20_000), ''));
    return { stdin: { end() {} } };
  } });
  t.after(() => service.dispose());
  await service.git('/unused', ['pull'], 'pull');
  assert.equal(invocation.file, 'git'); assert.equal(invocation.options.shell, undefined);
  assert.equal(invocation.options.timeout, 60_000); assert.deepEqual(GIT_TIMEOUTS, { read: 5_000, operation: 12_000, pull: 60_000 });
  assert.equal(invocation.options.env.GIT_TERMINAL_PROMPT, '0'); assert.equal(invocation.options.env.SSH_ASKPASS_REQUIRE, 'never');
  assert.ok(invocation.args.includes('credential.helper='));
  assert.ok(invocation.args.some((x) => x.startsWith('core.sshCommand=ssh -oBatchMode=yes')));
  assert.ok(invocation.args.includes('core.hooksPath=/dev/null'));
  assert.ok(invocation.options.maxBuffer <= 256 * 1024);
});

test('unload and caller cancellation terminate active execFile process groups', async (t) => {
  const service = new GitBranchService({ resolveCwd: () => '/unused', execFile: (_file, _args, options, callback) => {
    // A local non-network child intentionally stays alive until service cleanup kills it.
    return nodeExecFile(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { ...options, timeout: 0 }, callback);
  } });
  t.after(() => service.dispose());
  const pending = service.git('/unused', ['status']);
  await service.dispose();
  assert.equal((await pending).reason, 'disposed'); assert.equal(service.children.size, 0);
  assert.equal((await service.run('current', { action: 'status' })).reason, 'disposed');
  const cancellable = new GitBranchService({ resolveCwd: () => '/unused', execFile: (_file, _args, options, callback) => nodeExecFile(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { ...options, timeout: 0 }, callback) });
  t.after(() => cancellable.dispose());
  const controller = new AbortController(); const active = cancellable.git('/unused', ['status'], 'read', controller.signal); controller.abort();
  assert.equal((await active).reason, 'cancelled');
});

async function httpFixture(t, service, initialPeer, handler = createHttpHandler(service)) {
  let peer = initialPeer;
  // WebServer authenticates before dispatch and supplies the admitted Peer.
  const server = createServer((req, res) => handler(req, res, peer));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const call = (method, path, body, headers = {}) => new Promise((resolveResponse, reject) => {
    const req = request({ hostname: '127.0.0.1', port: server.address().port, method, path, headers }, (res) => {
      let data = ''; res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolveResponse({ status: res.statusCode, body: JSON.parse(data), headers: res.headers }));
    });
    req.on('error', reject); if (body !== undefined) req.write(body); req.end();
  });
  return { call, setPeer: (value) => { peer = value; } };
}
const owner = { principal: { kind: 'owner' }, signal: new AbortController().signal };
const jsonHeaders = { 'content-type': 'application/json', 'x-dsh-git-branch': '1' };

test('HTTP fails closed for missing, revoked and non-owner admitted peers with no service call', async (t) => {
  let calls = 0;
  const h = await httpFixture(t, { run: () => { calls++; return { ok: true }; } }, undefined);
  const revoked = new AbortController(); revoked.abort();
  for (const [peer, status, reason] of [
    [undefined, 503, 'authentication-unavailable'],
    [{ ...owner, signal: revoked.signal }, 401, 'unauthorized'],
    [{ ...owner, principal: { kind: 'guest' } }, 403, 'forbidden'],
    [{ signal: owner.signal }, 403, 'forbidden'],
  ]) {
    h.setPeer(peer);
    for (const method of ['GET', 'POST']) {
      const response = await h.call(method, '/_dsh/git-branch?session=current', method === 'POST' ? '{}' : undefined, jsonHeaders);
      assert.equal(response.status, status); assert.equal(response.body.reason, reason);
    }
  }
  assert.equal(calls, 0);
});

test('HTTP forwards the admitted Peer signal for reads and mutations', async (t) => {
  const invocations = [];
  const h = await httpFixture(t, { run: async (...args) => { invocations.push(args); return { ok: true }; } }, owner);
  assert.equal((await h.call('GET', '/_dsh/git-branch?session=current&action=branches')).body.ok, true);
  assert.equal((await h.call('POST', '/_dsh/git-branch', JSON.stringify({ sessionId: 'current', action: 'pull' }), jsonHeaders)).body.ok, true);
  assert.deepEqual(invocations.map((args) => args.slice(0, 2)), [
    ['current', { action: 'branches' }],
    ['current', { action: 'pull' }],
  ]);
  assert.equal(invocations[0][2], owner.signal);
  assert.equal(invocations[1][2], owner.signal);
});

test('HTTP mutation rejects absent header, wrong content type, invalid JSON, oversized byte bodies and invalid fields', async (t) => {
  let calls = 0;
  const h = await httpFixture(t, { run: async () => { calls++; return { ok: true }; } }, owner);
  const cases = [
    ['{}', { 'content-type': 'application/json' }, 403, 'missing-mutation-header'],
    ['{}', { ...jsonHeaders, 'x-dsh-git-branch': '2' }, 403, 'missing-mutation-header'],
    ['{}', { ...jsonHeaders, 'content-type': 'text/plain' }, 415, 'json-required'],
    ['{', jsonHeaders, 400, 'invalid-json'],
    ['null', jsonHeaders, 400, 'invalid-request'],
    [JSON.stringify({ action: 'switch', sessionId: 'current', path: '/tmp' }), jsonHeaders, 400, 'invalid-request'],
    [JSON.stringify({ action: 'status' }), jsonHeaders, 400, 'invalid-request'],
    [JSON.stringify({ action: 'switch', branch: '中'.repeat(3000) }), jsonHeaders, 413, 'body-too-large'],
    [' '.repeat(8193), { ...jsonHeaders, 'content-length': '8193' }, 413, 'body-too-large'],
  ];
  for (const [body, headers, status, reason] of cases) {
    const response = await h.call('POST', '/_dsh/git-branch', body, headers);
    assert.equal(response.status, status); assert.equal(response.body.reason, reason);
  }
  assert.equal(calls, 0);
  assert.equal((await h.call('DELETE', '/_dsh/git-branch')).status, 405);
  assert.equal((await h.call('GET', '/_dsh/git-branch?session=current&action=pull')).status, 400);
});

test('HTTP GET/branches and POST share real service, strict Session and expected checks', async (t) => {
  const f = await fixture(t);
  const h = await httpFixture(t, f.service, owner);
  const status = await h.call('GET', '/_dsh/git-branch?session=current');
  assert.equal(status.body.ok, true); assert.equal(status.headers['cache-control'], 'no-store');
  const branches = await h.call('GET', '/_dsh/git-branch?session=current&action=branches');
  assert.deepEqual(branches.body.branches, ['feature', 'main']);
  const invalid = await h.call('GET', '/_dsh/git-branch?session=stale'); assert.equal(invalid.body.reason, 'unknown-session');
  const payload = { sessionId: 'current', ...mutationOptions(status.body) };
  const switched = await h.call('POST', '/_dsh/git-branch', JSON.stringify(payload), jsonHeaders);
  assert.equal(switched.body.ok, true); assert.equal(switched.body.snapshot.branch, 'feature');
  const stale = await h.call('POST', '/_dsh/git-branch', JSON.stringify(payload), jsonHeaders); assert.equal(stale.body.reason, 'stale-branch');
  const missing = await h.call('POST', '/_dsh/git-branch', JSON.stringify({ sessionId: 'current', action: 'pull' }), jsonHeaders); assert.equal(missing.body.reason, 'missing-expectation');
});

test('tool uses exec.agent current Session only and the same operation function', async (t) => {
  const f = await fixture(t);
  const tool = createGitBranchTool(f.service);
  assert.equal(tool.name, 'git_branch'); assert.equal(tool.parameters.additionalProperties, false);
  const execContext = { agent: { id: 'current' }, signal: new AbortController().signal };
  const status = await tool.execute({ action: 'status' }, execContext);
  assert.equal(status.ok, true); assert.equal(status.repoRoot, f.repo);
  const switched = await tool.execute(mutationOptions(status), execContext);
  assert.equal(switched.ok, true); assert.equal(switched.snapshot.branch, 'feature');
  assert.equal((await tool.execute({ action: 'status', sessionId: 'other' }, execContext)).reason, 'invalid-request');
  assert.equal((await tool.execute({ action: 'status', path: f.root }, execContext)).reason, 'invalid-request');
  assert.equal((await tool.execute({ action: 'status' }, { signal: execContext.signal })).reason, 'no-session');
  assert.equal((await tool.execute({ action: 'pull' }, execContext)).reason, 'missing-expectation');
  assert.deepEqual(tool.output.render({}, status), [{ type: 'text', text: JSON.stringify(status) }]);
});

test('successful mutation preserves its outcome if post-operation snapshot refresh fails', async (t) => {
  const f = await fixture(t);
  const before = await f.status();
  const original = f.service.snapshot.bind(f.service);
  let calls = 0;
  f.service.snapshot = async (...args) => { if (++calls === 3) throw new GitBranchError('snapshot-failed', 'refresh unavailable'); return original(...args); };
  const result = await f.mutation('switch', 'feature', before);
  assert.equal(result.ok, true); assert.equal(result.action, 'switch');
  assert.match(result.output, /Switched to branch/); assert.match(result.message, /succeeded/);
  assert.deepEqual(result.snapshotError, { reason: 'snapshot-failed', message: 'refresh unavailable' });
  assert.equal(result.snapshot, undefined);
  assert.equal(await git(f.repo, 'branch', '--show-current'), 'feature');
});

test('failed Git operation preserves bounded stderr and outcome when refresh also fails', async (t) => {
  const f = await fixture(t);
  const before = await f.status();
  const originalSnapshot = f.service.snapshot.bind(f.service);
  const originalGit = f.service.git.bind(f.service);
  let calls = 0;
  f.service.snapshot = async (...args) => { if (++calls === 3) throw new GitBranchError('snapshot-failed'); return originalSnapshot(...args); };
  f.service.git = async (path, args, ...rest) => args[0] === 'switch'
    ? { code: 1, reason: 'git-failed', stdout: '', stderr: 'failure ' + 'x'.repeat(20_000) }
    : originalGit(path, args, ...rest);
  const result = await f.mutation('switch', 'feature', before);
  assert.equal(result.ok, false); assert.equal(result.reason, 'switch-failed');
  assert.match(result.output, /^failure /); assert.match(result.output, /\[output truncated\]/);
  assert.ok(result.output.length < 17_000); assert.equal(result.snapshotError.reason, 'snapshot-failed');
  assert.equal(await git(f.repo, 'branch', '--show-current'), 'main');
});

test('plugin uses the WebServer Peer without connection injection and cleans up registrations', async (t) => {
  const f = await fixture(t);
  const effects = []; const registrations = {}; let provided;
  const ctx = {
    get: (key) => {
      assert.ok(!key.startsWith('connection'), 'route must not repeat Connection authentication');
      return f.ctx.get(key);
    },
    effect: (setup) => { const dispose = setup(); effects.push(dispose); return dispose; },
    provide: (name, service) => { assert.equal(name, 'gitBranch'); provided = service; return () => { registrations.unprovided = true; }; },
    inject: (keys, callback) => callback({ ...ctx,
      webServer: { register: (route) => { registrations.route = route; return () => { registrations.routeDisposed = true; }; } },
      tools: { register: (tool) => { registrations.tool = tool; return () => { registrations.toolDisposed = true; }; } },
    }),
  };
  apply(ctx);
  assert.ok(provided instanceof GitBranchService);
  assert.equal(registrations.route.kind, 'exact'); assert.equal(registrations.route.path, '/_dsh/git-branch');
  assert.equal(registrations.route.auth, 'required');
  assert.equal(registrations.tool.name, 'git_branch');
  const h = await httpFixture(t, provided, owner, registrations.route.handler);
  const branches = await h.call('GET', '/_dsh/git-branch?session=current&action=branches');
  assert.equal(branches.status, 200); assert.equal(branches.body.ok, true);
  assert.deepEqual(branches.body.branches, ['feature', 'main']);
  const switched = await h.call('POST', '/_dsh/git-branch', JSON.stringify({ sessionId: 'current', ...mutationOptions(branches.body.snapshot) }), jsonHeaders);
  assert.equal(switched.body.ok, true); assert.equal(switched.body.snapshot.branch, 'feature');
  for (const cleanup of effects.reverse()) await cleanup();
  assert.equal(provided.disposed, true); assert.equal(registrations.unprovided, true);
  assert.equal(registrations.routeDisposed, true); assert.equal(registrations.toolDisposed, true);
});
