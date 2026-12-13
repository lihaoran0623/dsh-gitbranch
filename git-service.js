/** Shared, session-scoped Git operations for the HTTP route and agent tool. */
import { execFile } from 'node:child_process';
import { access, realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

export const GIT_TIMEOUTS = Object.freeze({ read: 5_000, operation: 12_000, pull: 60_000 });
const MAX_BUFFER = 256 * 1024;
const MAX_OUTPUT = 16 * 1024;
// Shared across service instances and linked worktrees in this Host process.
const repositoryLocks = new Set();

export class GitBranchError extends Error {
  constructor(reason, message = reason) {
    super(message);
    this.reason = reason;
  }
}

const failure = (reason, message) => ({ ok: false, reason, ...(message ? { message } : {}) });
const text = (value) => String(value ?? '').trim();
const outputOf = (result) => {
  const output = [text(result.stdout), text(result.stderr)].filter(Boolean).join('\n');
  return output.length > MAX_OUTPUT ? `${output.slice(0, MAX_OUTPUT)}\n[output truncated]` : output;
};

/** No cwd defaults: the resolver must return the requested live Session's cwd. */
export class GitBranchService {
  constructor({ resolveCwd, execFile: execute = execFile } = {}) {
    if (typeof resolveCwd !== 'function') throw new TypeError('resolveCwd is required');
    this.resolveCwd = resolveCwd;
    this.execute = execute;
    this.children = new Set();
    this.disposed = false;
  }

  async dispose() {
    this.disposed = true;
    const pending = [...this.children];
    for (const child of pending) child.cancel();
    await Promise.all(pending.map((child) => child.done));
  }

  async cwd(sessionId) {
    if (this.disposed) throw new GitBranchError('disposed');
    if (typeof sessionId !== 'string' || !sessionId.trim()) throw new GitBranchError('no-session');
    const cwd = await this.resolveCwd(sessionId);
    if (typeof cwd !== 'string' || !isAbsolute(cwd)) throw new GitBranchError('no-directory');
    return cwd;
  }

  /** The only operation entry point. Mutation preconditions are shared by both callers. */
  async run(sessionId, options = {}, signal) {
    const action = options?.action;
    const mutation = action === 'switch' || action === 'pull';
    const reply = (value) => mutation ? { ...value, action } : value;
    let lock;
    let ownsLock = false;
    try {
      if (!options || typeof options !== 'object' || Array.isArray(options)
        || Object.keys(options).some((key) => !['action', 'branch', 'expectedBranch', 'expectedRepoRoot'].includes(key))
        || !['status', 'branches', 'switch', 'pull'].includes(action)) {
        return reply(failure('invalid-request'));
      }
      if (mutation && (!(typeof options.expectedBranch === 'string' || options.expectedBranch === null)
        || typeof options.expectedRepoRoot !== 'string' || !isAbsolute(options.expectedRepoRoot))) {
        return reply(failure('missing-expectation', 'expectedBranch and expectedRepoRoot are required.'));
      }
      if (action === 'switch' && (typeof options.branch !== 'string' || !options.branch)) {
        return reply(failure('no-branch'));
      }
      const path = await this.cwd(sessionId);
      const repository = await this.repository(path, signal);
      lock = repository.commonDir;
      if (repositoryLocks.has(lock)) return reply(failure('busy', 'Another Git operation is running in this repository.'));
      repositoryLocks.add(lock);
      ownsLock = true;
      // Mutation resolves the live Session again AFTER obtaining the common-dir lock.
      const currentPath = mutation ? await this.cwd(sessionId) : path;
      const currentRepository = mutation ? await this.repository(currentPath, signal) : repository;
      if (currentRepository.commonDir !== repository.commonDir || currentRepository.repoRoot !== repository.repoRoot) {
        return reply(failure('stale-repository'));
      }
      const snapshot = await this.snapshot(currentPath, currentRepository, signal);
      if (!mutation) {
        if (action === 'status') return snapshot;
        return { ok: true, branches: await this.localBranches(currentPath, signal), snapshot, repoRoot: snapshot.repoRoot };
      }
      const reject = (reason, message) => reply({ ...failure(reason, message), snapshot });
      if (snapshot.repoRoot !== options.expectedRepoRoot) return reject('stale-repository');
      if (snapshot.branch !== options.expectedBranch) return reject('stale-branch');
      if (snapshot.dirty) return reject('dirty', 'Commit or discard working-tree changes before this operation.');
      if (await this.inProgress(currentPath, signal)) return reject('in-progress', 'Finish the current merge, rebase, or sequencer operation first.');
      let args;
      if (action === 'switch') {
        const branches = await this.localBranches(currentPath, signal);
        if (options.branch.startsWith('-') || !branches.includes(options.branch)) return reject('invalid-branch', 'Choose an existing local branch.');
        args = ['switch', '--no-guess', '--no-recurse-submodules', '--', options.branch];
      } else {
        if (snapshot.detached) return reject('detached');
        const upstream = await this.upstream(currentPath, snapshot.branch, signal);
        if (!upstream) return reject('no-upstream');
        if (!upstream.remote || upstream.remote.startsWith('-') || !upstream.ref.startsWith('refs/heads/')) return reject('invalid-upstream');
        args = ['pull', '--ff-only', '--no-rebase', '--no-autostash', '--no-recurse-submodules', '--', upstream.remote, upstream.ref];
      }
      // Refuse a Session cwd change while asynchronous preflight was running.
      if (await this.cwd(sessionId) !== currentPath) return reject('stale-repository');
      const latest = await this.snapshot(currentPath, currentRepository, signal);
      if (latest.branch !== options.expectedBranch) return reply({ ...failure('stale-branch'), snapshot: latest });
      if (latest.dirty) return reply({ ...failure('dirty'), snapshot: latest });
      if (await this.inProgress(currentPath, signal)) return reply({ ...failure('in-progress'), snapshot: latest });
      if (await this.cwd(sessionId) !== currentPath) return reject('stale-repository');
      const result = await this.git(currentPath, args, action === 'pull' ? 'pull' : 'operation', signal);
      const output = outputOf(result);
      let after;
      let snapshotError;
      try { after = await this.snapshot(currentPath, currentRepository, signal); }
      catch (error) { snapshotError = { reason: error?.reason || 'snapshot-failed', message: error instanceof Error ? error.message : String(error) }; }
      const refresh = after ? { snapshot: after } : { snapshotError };
      if (result.code !== 0) {
        const reason = result.reason === 'git-failed' ? (action === 'pull' && /not possible to fast-forward|divergent branches/i.test(output) ? 'not-fast-forward' : `${action}-failed`) : result.reason;
        return reply({ ...failure(reason || `${action}-failed`), output, ...refresh });
      }
      return reply({ ok: true, output, ...refresh,
        ...(snapshotError ? { message: 'Git operation succeeded, but the status refresh failed.' } : {}) });
    } catch (error) {
      return reply(failure(error?.reason || 'internal-error', error instanceof Error ? error.message : String(error)));
    } finally {
      // A busy caller must never release another caller's lock.
      if (ownsLock) repositoryLocks.delete(lock);
    }
  }

  async repository(path, signal) {
    const inside = await this.required(path, ['rev-parse', '--is-inside-work-tree'], signal, 'no-repository');
    if (text(inside.stdout) !== 'true') throw new GitBranchError('no-repository');
    const root = await this.required(path, ['rev-parse', '--show-toplevel'], signal);
    const common = await this.required(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'], signal);
    return { repoRoot: await realpath(text(root.stdout)), commonDir: await realpath(text(common.stdout)) };
  }

  async snapshot(path, repository, signal) {
    const symbolic = await this.git(path, ['symbolic-ref', '--quiet', '--short', 'HEAD'], 'read', signal);
    if (symbolic.code !== 0 && symbolic.code !== 1) this.throwResult(symbolic);
    const branch = symbolic.code === 0 ? text(symbolic.stdout) || null : null;
    const head = await this.git(path, ['rev-parse', '--short', 'HEAD'], 'read', signal);
    if (head.reason && head.reason !== 'git-failed') this.throwResult(head);
    const status = await this.required(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], signal);
    const records = status.stdout.split('\0').filter(Boolean);
    let changed = 0;
    for (let i = 0; i < records.length; i++) {
      changed++;
      if (/^[RC]|^.[RC]/.test(records[i].slice(0, 2))) i++; // rename/copy has a second pathname
    }
    const upstream = branch ? await this.upstream(path, branch, signal) : null;
    return { ok: true, branch, detached: branch === null, shortHead: head.code === 0 ? text(head.stdout) || null : null,
      dirty: changed > 0, changed, repoRoot: repository.repoRoot, path, upstream: upstream?.name || null };
  }

  async localBranches(path, signal) {
    const result = await this.required(path, ['for-each-ref', '--format=%(refname:strip=2)', '--sort=refname', 'refs/heads/'], signal);
    return result.stdout.split('\n').filter(Boolean);
  }

  async upstream(path, branch, signal) {
    const result = await this.required(path, ['for-each-ref', '--format=%(upstream:short)%00%(upstream:remotename)%00%(upstream:remoteref)', `refs/heads/${branch}`], signal);
    const [name, remote, ref] = text(result.stdout).split('\0');
    return name && remote && ref ? { name, remote, ref } : null;
  }

  async inProgress(path, signal) {
    for (const marker of ['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer', 'BISECT_LOG']) {
      const result = await this.required(path, ['rev-parse', '--path-format=absolute', '--git-path', marker], signal);
      try { await access(text(result.stdout)); return true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return false;
  }

  throwResult(result, reason) {
    throw new GitBranchError(result.reason && result.reason !== 'git-failed' ? result.reason : reason || 'git-failed', outputOf(result) || reason || result.reason);
  }

  async required(path, args, signal, reason) {
    const result = await this.git(path, args, 'read', signal);
    if (result.code !== 0) this.throwResult(result, reason);
    return result;
  }

  git(cwd, args, kind = 'read', signal) {
    if (this.disposed || signal?.aborted) return Promise.resolve({ code: -1, reason: this.disposed ? 'disposed' : 'cancelled', stdout: '', stderr: '' });
    const env = { ...process.env };
    // Never let inherited Git routing/config variables redirect the Session cwd.
    for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
    Object.assign(env, { LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GCM_INTERACTIVE: 'never',
      GIT_ASKPASS: process.platform === 'win32' ? 'false' : '/usr/bin/false',
      SSH_ASKPASS: process.platform === 'win32' ? 'false' : '/usr/bin/false', SSH_ASKPASS_REQUIRE: 'never',
      GIT_SSH_COMMAND: 'ssh -oBatchMode=yes -oStrictHostKeyChecking=yes -oNumberOfPasswordPrompts=0 -oConnectTimeout=15', GIT_SSH_VARIANT: 'ssh' });
    delete env.DISPLAY;
    return new Promise((resolve) => {
      let child;
      let cancelled = false;
      let timedOut = false;
      let finish;
      const done = new Promise((resolveDone) => { finish = resolveDone; });
      const tracked = { done, cancel: () => {
        cancelled = true;
        if (!child?.pid) return;
        try { if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); }
        catch { child.kill('SIGKILL'); } // spawn may precede creation of its process group
      } };
      this.children.add(tracked);
      const timer = setTimeout(() => { timedOut = true; tracked.cancel(); }, GIT_TIMEOUTS[kind]);
      timer.unref?.();
      const onAbort = () => tracked.cancel();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        child = this.execute('git', ['-C', cwd, '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
          '-c', 'credential.helper=', '-c', 'credential.interactive=false', '-c', 'core.fsmonitor=false',
          '-c', 'core.sshCommand=' + env.GIT_SSH_COMMAND, '-c', 'core.askPass=' + env.GIT_ASKPASS,
          '-c', 'submodule.recurse=false', ...args],
        { timeout: GIT_TIMEOUTS[kind], killSignal: 'SIGKILL', maxBuffer: MAX_BUFFER, windowsHide: true,
          detached: process.platform !== 'win32', env }, (error, stdout, stderr) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          this.children.delete(tracked);
          finish();
          resolve({ code: error === null ? 0 : typeof error?.code === 'number' ? error.code : -1,
            ...(error ? { reason: this.disposed ? 'disposed' : timedOut ? 'timeout' : cancelled ? 'cancelled' : error.code === 'ENOENT' ? 'git-unavailable' : error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'output-limit' : error.killed ? 'timeout' : 'git-failed' } : {}),
            stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
        });
        // stdin is closed: Git/SSH cannot wait for an interactive response.
        child.stdin?.end();
        child.once?.('spawn', () => { if (cancelled || this.disposed || signal?.aborted) tracked.cancel(); });
        if (this.disposed || signal?.aborted) tracked.cancel();
      } catch (error) {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.children.delete(tracked);
        finish();
        resolve({ code: -1, reason: 'git-unavailable', stdout: '', stderr: error.message });
      }
    });
  }
}

export const createGitBranchService = (options) => new GitBranchService(options);
