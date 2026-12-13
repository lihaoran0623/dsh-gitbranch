/** Session-scoped Git controls in the composer's left toolbar. */
window.__ModuleLoader__.load({
  id: '@local/dsh-git-branch',
  factory(require) {
    const React = require('react');
    const { createPortal } = require('react-dom');
    const h = React.createElement;
    const NS = 'git-branch';
    const ENDPOINT = '/_dsh/git-branch';
    /** Read failures that say nothing about the repository; keep the last good state. */
    const TRANSIENT_READ_FAILURES = new Set(['busy', 'timeout', 'cancelled']);
    const EN = {
      'entry.label': 'Git branch', 'entry.choose': 'Switch local branch', 'entry.copy': 'Copy branch name',
      'entry.tooltip': 'Branch {branch} in {path}', 'entry.dirty': '{count} uncommitted file(s)',
      'status.loading': 'Reading branch…', 'status.noRepository': 'No Git repository', 'status.error': 'Branch unavailable',
      'panel.title': 'Local branches', 'panel.search': 'Search local branches', 'panel.empty': 'No matching local branches',
      'panel.current': 'Current', 'panel.close': 'Close', 'panel.retry': 'Refresh',
      'panel.upstream': 'Upstream: {branch}', 'panel.noUpstream': 'No upstream configured',
      'panel.safe': 'Switching never forces or stashes changes. Pull uses fast-forward only; it never merges or rebases.',
      'panel.dirty': 'Uncommitted changes: commit or stash them before switching or pulling.',
      'action.pull': 'Pull', 'action.pullTitle': 'Pull remote updates for the current branch (fast-forward only)',
      'action.switching': 'Switching to {branch}…', 'action.pulling': 'Pulling current branch…',
      'result.switch': 'Switched to {branch}', 'result.pull': 'Pull completed', 'result.failed': 'Operation failed',
      'result.context': 'Repository: {repo} · Branch: {branch}', 'result.output': 'Git output',
      'result.showOutput': 'Show Git output', 'result.hideOutput': 'Hide Git output',
      'panel.detached': 'Detached HEAD: select a local branch before pulling.',
      'result.copied': 'Branch name copied', 'result.copyFailed': 'Could not copy the branch name',
      'error.network': 'Connection lost. The operation may have completed; refresh the branch state before retrying.',
      'error.unknown': 'Unable to read Git state', 'error.no-session': 'No current session',
      'error.unknown-session': 'The current session is unavailable', 'error.no-directory': 'The session has no working directory',
      'error.no-repository': 'The current directory is not a Git repository', 'error.git-unavailable': 'Git is unavailable',
      'error.dirty': 'Working tree has uncommitted changes; commit or stash them first',
      'error.dirty-worktree': 'Working tree has uncommitted changes; commit or stash them first',
      'error.no-upstream': 'No upstream is configured for this branch', 'error.detached-head': 'Detached HEAD: select a local branch first',
      'error.busy': 'Another Git operation is running in this repository', 'error.stale-state': 'Repository or branch changed; refresh and retry',
      'error.repository-changed': 'The session repository changed; refresh and retry', 'error.branch-changed': 'The current branch changed; refresh and retry',
      'error.branch-not-found': 'The selected local branch no longer exists', 'error.timeout': 'Git timed out; refresh the state before retrying',
      'error.operation-in-progress': 'Finish the ongoing merge, rebase or cherry-pick first',
      'error.stale-repository': 'The session repository changed; refresh and retry', 'error.stale-branch': 'The current branch changed; refresh and retry',
      'error.in-progress': 'Finish the ongoing merge, rebase or cherry-pick first', 'error.invalid-branch': 'Choose an existing local branch',
      'error.detached': 'Detached HEAD: select a local branch first', 'error.invalid-upstream': 'The upstream configuration is invalid',
      'error.not-fast-forward': 'Local and remote branches diverged; pull cannot fast-forward. Resolve the divergence manually.',
      'error.switch-failed': 'Git refused the branch switch; see the output below', 'error.pull-failed': 'Pull failed; see the output below',
      'error.unauthorized': 'The browser connection is not authenticated', 'error.forbidden': 'Only the owner can operate this repository',
      'error.authentication-unavailable': 'Browser authentication is unavailable', 'error.service-unavailable': 'Session services are unavailable',
      'error.disposed': 'The Git plugin was reloaded; refresh and retry', 'error.cancelled': 'The operation was cancelled; refresh the state',
      'error.output-limit': 'Git output exceeded the limit; refresh the state', 'result.snapshotFailed': 'Git finished, but refreshing the state failed. Refresh before the next operation.',
    };
    const ZH = {
      'entry.label': 'Git 分支', 'entry.choose': '切换本地分支', 'entry.copy': '复制分支名',
      'entry.tooltip': '{path} 的分支 {branch}', 'entry.dirty': '{count} 个未提交文件',
      'status.loading': '读取分支…', 'status.noRepository': '非 Git 仓库', 'status.error': '分支不可用',
      'panel.title': '本地分支', 'panel.search': '搜索本地分支', 'panel.empty': '没有匹配的本地分支',
      'panel.current': '当前', 'panel.close': '关闭', 'panel.retry': '刷新',
      'panel.upstream': '上游：{branch}', 'panel.noUpstream': '未配置上游分支',
      'panel.safe': '切换不会强制覆盖或自动暂存改动。拉取仅允许快进，不自动合并或变基。',
      'panel.dirty': '有未提交改动：请先提交或暂存，再切换或拉取。',
      'action.pull': '拉取', 'action.pullTitle': '拉取当前分支的远程更新（仅快进）',
      'action.switching': '正在切换到 {branch}…', 'action.pulling': '正在拉取当前分支…',
      'result.switch': '已切换到 {branch}', 'result.pull': '拉取完成', 'result.failed': '操作失败',
      'result.context': '仓库：{repo} · 分支：{branch}', 'result.output': 'Git 输出',
      'result.showOutput': '查看 Git 输出', 'result.hideOutput': '收起 Git 输出',
      'panel.detached': '当前为游离 HEAD，请先选择本地分支再拉取。' ,
      'result.copied': '已复制分支名', 'result.copyFailed': '复制分支名失败',
      'error.network': '连接中断，操作可能已完成；请刷新分支状态后再重试。',
      'error.unknown': '无法读取 Git 状态', 'error.no-session': '没有当前会话',
      'error.unknown-session': '当前会话不可用', 'error.no-directory': '会话没有工作目录',
      'error.no-repository': '当前目录不是 Git 仓库', 'error.git-unavailable': 'Git 不可用',
      'error.dirty': '工作区有未提交改动，请先提交或暂存', 'error.dirty-worktree': '工作区有未提交改动，请先提交或暂存',
      'error.no-upstream': '当前分支未配置上游分支', 'error.detached-head': '当前为游离 HEAD，请先选择本地分支',
      'error.busy': '此仓库已有 Git 操作正在执行', 'error.stale-state': '仓库或分支已改变，请刷新后重试',
      'error.repository-changed': '会话仓库已改变，请刷新后重试', 'error.branch-changed': '当前分支已改变，请刷新后重试',
      'error.branch-not-found': '所选本地分支已不存在', 'error.timeout': 'Git 操作超时，请刷新状态后再重试',
      'error.operation-in-progress': '请先完成正在进行的合并、变基或 cherry-pick',
      'error.stale-repository': '会话仓库已改变，请刷新后重试', 'error.stale-branch': '当前分支已改变，请刷新后重试',
      'error.in-progress': '请先完成正在进行的合并、变基或 cherry-pick', 'error.invalid-branch': '请选择仍然存在的本地分支',
      'error.detached': '当前为游离 HEAD，请先选择本地分支', 'error.invalid-upstream': '上游分支配置无效',
      'error.not-fast-forward': '本地与远程分支已分歧，无法快进拉取；请手动处理分歧。',
      'error.switch-failed': 'Git 拒绝切换分支，请查看下方输出', 'error.pull-failed': '拉取失败，请查看下方输出',
      'error.unauthorized': '浏览器连接未认证', 'error.forbidden': '仅所有者可以操作此仓库',
      'error.authentication-unavailable': '浏览器认证暂不可用', 'error.service-unavailable': '会话服务暂不可用',
      'error.disposed': 'Git 插件已重载，请刷新后重试', 'error.cancelled': '操作已取消，请刷新状态',
      'error.output-limit': 'Git 输出超出限制，请刷新状态', 'result.snapshotFailed': 'Git 已执行完毕，但状态刷新失败；请刷新后再操作。',
    };
    const CSS = `
.dshgb_layer{display:inline-flex;align-items:center;justify-content:flex-start;gap:2px;flex:0 1 auto;min-width:0;margin:0;max-width:240px}
.dshgb_button{display:inline-flex;align-items:center;justify-content:flex-start;gap:6px;min-width:0;height:32px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.dshgb_button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dshgb_button:focus-visible,.dshgb_search:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dshgb_button:disabled{cursor:default;color:var(--dsw-alias-label-tertiary)}
.dshgb_branch{flex:0 1 auto;max-width:180px}.dshgb_icon{flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-brand-primary)}
.dshgb_namewrap{display:inline-flex;align-items:center;gap:4px;min-width:0}.dshgb_label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;line-height:16px}
.dshgb_caret{flex:none;display:inline-flex;align-items:center;justify-content:center;width:12px;height:12px;line-height:0;transition:transform .12s ease}
.dshgb_branch[aria-expanded="true"] .dshgb_caret{transform:rotate(180deg)}
.dshgb_dirty{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-warn-primary)}
.dshgb_panel{position:fixed;z-index:2147483000;box-sizing:border-box;width:360px;max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;border:1px solid #e3e5e8;border-radius:12px;background:#fff;color:#1f2328;padding:12px;font-family:inherit;font-size:13px;line-height:1.5;box-shadow:0 8px 24px rgba(0,0,0,.14)}
.dshgb_panel .dshgb_button{color:#1f2328}.dshgb_panel .dshgb_button:hover:not(:disabled){background:#f2f3f5;color:#1f2328}
.dshgb_panel .dshgb_button:disabled{color:#8c959f}.dshgb_panel .dshgb_path{color:#6b7280}
.dshgb_panel .dshgb_note{color:#57606a}.dshgb_panel .dshgb_search{border-color:#d0d7de;background:#fff;color:#1f2328}
.dshgb_panel .dshgb_item[data-current=true]{background:#eef4ff;color:#1a56db}.dshgb_panel .dshgb_badge{color:#57606a}
.dshgb_heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.dshgb_heading strong{font-size:14px}.dshgb_row{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.dshgb_path{font-size:11px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere;margin:4px 0 8px}
.dshgb_search{box-sizing:border-box;width:100%;height:34px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:0 10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit}
.dshgb_list{max-height:240px;overflow:auto;margin:8px 0;padding:0;list-style:none}.dshgb_item{width:100%;height:auto;min-height:34px;text-align:left;justify-content:space-between;overflow-wrap:anywhere}
.dshgb_item[data-current=true]{background:var(--dsw-alias-interactive-bg-active);color:var(--dsw-alias-brand-primary)}.dshgb_item span:first-child{min-width:0;overflow-wrap:anywhere}.dshgb_badge{flex:none;font-size:11px}
.dshgb_note{font-size:11px;color:var(--dsw-alias-label-secondary);margin:8px 0 0;overflow-wrap:anywhere}
.dshgb_toasts{position:fixed;right:16px;bottom:88px;z-index:2147483000;display:flex;flex-direction:column;gap:8px;max-width:min(380px,calc(100vw - 32px));pointer-events:none}
.dshgb_toast{pointer-events:auto;display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:1px solid #e3e5e8;border-radius:10px;background:#fff;color:#1f2328;box-shadow:0 8px 24px rgba(0,0,0,.16);font-size:12px;line-height:1.5;font-family:inherit}
.dshgb_toast[data-tone=success]{border-color:#b7e3c0}.dshgb_toast[data-tone=error]{border-color:#f2c2c6}
.dshgb_toast_head{display:flex;align-items:flex-start;gap:8px}.dshgb_toast_title{flex:1;min-width:0;font-weight:600;overflow-wrap:anywhere}
.dshgb_toast_close{border:0;background:transparent;padding:0 2px;color:#6b7280;font:inherit;font-size:14px;line-height:1;cursor:pointer}
.dshgb_toast_detail{color:#57606a;overflow-wrap:anywhere}
.dshgb_toast_output{white-space:pre-wrap;word-break:break-word;max-height:140px;overflow:auto;margin:2px 0 0;padding:6px;border-radius:6px;background:#f6f8fa;font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
.dshgb_toast_more{align-self:flex-start;border:0;background:transparent;padding:0;color:#1a56db;font:inherit;cursor:pointer}
`;
    function Icon({ pull = false }) {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        ...(pull ? [h('path', { key: 'a', d: 'M8 2v8m-3-3 3 3 3-3M3 11v3h10v-3' })] : [
          h('circle', { key: 'a', cx: 4, cy: 3, r: 1.5 }), h('circle', { key: 'b', cx: 4, cy: 13, r: 1.5 }),
          h('circle', { key: 'c', cx: 12, cy: 5, r: 1.5 }), h('path', { key: 'd', d: 'M4 4.5v7M4 9c0-2.5 2-4 6.5-4' }),
        ]));
    }
    /** Cross-component notice bus: the toolbar and the popover publish, one frame-level toast layer shows. */
    const noticeBus = (() => {
      const listeners = new Set();
      const items = new Map();
      let seq = 0;
      const emit = () => { for (const listener of listeners) listener(); };
      return {
        subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        list() { return [...items.values()]; },
        push(notice) {
          // Keep the newest few; older transient notices must not pile up.
          while (items.size >= 4) items.delete(items.keys().next().value);
          const id = `git-branch-${++seq}`;
          items.set(id, { ...notice, id });
          emit();
          return id;
        },
        update(id, patch) {
          const previous = items.get(id);
          if (previous === undefined) return;
          items.set(id, { ...previous, ...patch, id });
          emit();
        },
        dismiss(id) {
          if (items.delete(id)) emit();
        },
      };
    })();
    async function request(sessionId, action, signal, payload) {
      const url = `${ENDPOINT}?session=${encodeURIComponent(sessionId)}${action === 'branches' ? '&action=branches' : ''}`;
      const response = await fetch(url, payload ? {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
        headers: { 'content-type': 'application/json', 'x-dsh-git-branch': '1' },
        body: JSON.stringify({ ...payload, sessionId }),
      } : { credentials: 'same-origin', cache: 'no-store', signal, headers: { accept: 'application/json' } });
      const body = await response.json();
      if (!response.ok && body.ok !== false) throw new Error(`HTTP ${response.status}`);
      return body;
    }
    /** One toast row; a failure keeps its Git output until the user closes it. */
    function NoticeCard({ notice, t }) {
      const [expanded, setExpanded] = React.useState(false);
      React.useEffect(() => {
        if (!notice.autoDismiss) return undefined;
        const timer = window.setTimeout(() => noticeBus.dismiss(notice.id), notice.autoDismiss);
        return () => window.clearTimeout(timer);
      }, [notice.id, notice.autoDismiss]);
      const hasOutput = typeof notice.output === 'string' && notice.output !== '';
      return h('div', { className: 'dshgb_toast', 'data-tone': notice.tone, role: notice.tone === 'error' ? 'alert' : 'status', 'aria-live': notice.tone === 'error' ? 'assertive' : 'polite' },
        h('div', { className: 'dshgb_toast_head' },
          h('span', { className: 'dshgb_toast_title' }, notice.title),
          h('button', { type: 'button', className: 'dshgb_toast_close', onClick: () => noticeBus.dismiss(notice.id), 'aria-label': t('panel.close') }, '×')),
        notice.detail ? h('div', { className: 'dshgb_toast_detail' }, notice.detail) : null,
        notice.repo ? h('div', { className: 'dshgb_toast_detail' }, t('result.context', { repo: notice.repo, branch: notice.branch ?? '' })) : null,
        notice.snapshotFailed ? h('div', { className: 'dshgb_toast_detail' }, t('result.snapshotFailed')) : null,
        hasOutput && expanded ? h('pre', { className: 'dshgb_toast_output' }, notice.output) : null,
        hasOutput ? h('button', { type: 'button', className: 'dshgb_toast_more', onClick: () => setExpanded((value) => !value), 'aria-expanded': expanded }, expanded ? t('result.hideOutput') : t('result.showOutput')) : null);
    }
    /** Frame-level toast layer, independent from the branch popover. */
    function GitBranchToasts(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => EN[key] ?? key;
      const [notices, setNotices] = React.useState(() => noticeBus.list());
      React.useEffect(() => noticeBus.subscribe(() => setNotices(noticeBus.list())), []);
      if (notices.length === 0) return null;
      return h('div', { className: 'dshgb_toasts' },
        ...notices.map((notice) => h(NoticeCard, { key: notice.id, notice, t })));
    }
    function GitBranchEntry(props) {
      return h(SessionGitBranchEntry, { ...props, key: props.sessionId });
    }
    function SessionGitBranchEntry({ sessionId, t }) {
      const [snapshot, setSnapshot] = React.useState(null);
      const [open, setOpen] = React.useState(false);
      const [branches, setBranches] = React.useState([]);
      const [branchesRepoRoot, setBranchesRepoRoot] = React.useState(null);
      const [loading, setLoading] = React.useState(false);
      const [busy, setBusy] = React.useState(null);
      const [readError, setReadError] = React.useState(null);
      const [query, setQuery] = React.useState('');
      const [position, setPosition] = React.useState({ left: 8, top: null, bottom: 8, maxHeight: 320 });
      const trigger = React.useRef(null);
      const panel = React.useRef(null);
      const search = React.useRef(null);
      const alive = React.useRef(true);
      const inFlight = React.useRef(false);
      const reads = React.useRef(new Set());
      const revision = React.useRef(0);
      const listRevision = React.useRef(0);
      const dialogId = React.useId();
      const tr = typeof t === 'function' ? t : (key) => EN[key] ?? key;
      const errorText = (body) => {
        const key = `error.${body?.reason}`;
        return (EN[key] ? tr(key) : body?.message) || tr('error.unknown');
      };
      const refresh = React.useCallback(async (withBranches = false) => {
        if (inFlight.current) return;
        const version = ++revision.current;
        const listVersion = withBranches ? ++listRevision.current : null;
        const controller = new AbortController();
        reads.current.add(controller);
        if (withBranches) { setLoading(true); setReadError(null); }
        try {
          const body = await request(sessionId, withBranches ? 'branches' : 'status', controller.signal);
          if (!alive.current || inFlight.current) return;
          if (withBranches && listVersion === listRevision.current) {
            setBranches(body.ok && Array.isArray(body.branches) ? body.branches : []);
            setBranchesRepoRoot(body.ok ? body.snapshot?.repoRoot ?? body.repoRoot : null);
            setReadError(body.ok ? null : body);
          }
          if (version === revision.current) {
            // A transient read failure (another operation holds the repository lock) keeps the last good state.
            setSnapshot((previous) => (!body.ok && previous?.ok === true && TRANSIENT_READ_FAILURES.has(body.reason)) ? previous : (withBranches && body.ok ? body.snapshot : body));
          }
        } catch (error) {
          if (alive.current && error.name !== 'AbortError' && version === revision.current) {
            setSnapshot({ ok: false, reason: 'unknown', message: error.message });
            if (withBranches) setReadError({ ok: false, reason: 'unknown', message: error.message });
          }
        } finally {
          reads.current.delete(controller);
          if (alive.current && withBranches && listVersion === listRevision.current) setLoading(false);
        }
      }, [sessionId]);
      React.useEffect(() => {
        alive.current = true;
        void refresh();
        const onRefresh = () => { if (document.visibilityState === 'visible') void refresh(); };
        const timer = window.setInterval(onRefresh, 10000);
        window.addEventListener('focus', onRefresh);
        document.addEventListener('visibilitychange', onRefresh);
        return () => {
          alive.current = false;
          window.clearInterval(timer);
          window.removeEventListener('focus', onRefresh);
          document.removeEventListener('visibilitychange', onRefresh);
          for (const controller of reads.current) controller.abort();
        };
      }, [refresh]);
      const close = () => { setOpen(false); };
      /** Anchor from the trigger alone: an above-anchored popover grows upward instead of jumping. */
      const place = () => {
        const rect = trigger.current?.getBoundingClientRect();
        if (!rect) return;
        const width = Math.min(360, window.innerWidth - 16);
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        const spaceAbove = rect.top - 16;
        const spaceBelow = window.innerHeight - rect.bottom - 16;
        if (spaceAbove >= 200 || spaceAbove >= spaceBelow) {
          setPosition({ left, top: null, bottom: window.innerHeight - rect.top + 8, maxHeight: Math.max(160, spaceAbove) });
        } else {
          setPosition({ left, top: rect.bottom + 8, bottom: null, maxHeight: Math.max(160, spaceBelow) });
        }
      };
      React.useEffect(() => {
        if (!open) return;
        place();
        search.current?.focus({ preventScroll: true });
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        // A plain popover: a primary click outside closes it without intercepting the rest of the page.
        const onPointerDown = (event) => {
          if (event.button !== 0) return;
          if (panel.current?.contains(event.target) || trigger.current?.contains(event.target)) return;
          close();
        };
        // Tabbing out of the popover closes it instead of trapping focus.
        const onFocusIn = (event) => {
          if (panel.current?.contains(event.target) || trigger.current?.contains(event.target)) return;
          close();
        };
        const onKey = (event) => {
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
          if (event.isComposing || !panel.current) return;
          if ((['ArrowDown', 'ArrowUp'].includes(event.key) && event.target === search.current) || (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && event.target.closest?.('.dshgb_list'))) {
            const items = [...panel.current.querySelectorAll('.dshgb_item:not(:disabled)')];
            if (!items.length) return;
            event.preventDefault();
            const index = items.indexOf(document.activeElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (index + 1) % items.length : (index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length);
            items[next].focus();
          }
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('focusin', onFocusIn, true);
        document.addEventListener('keydown', onKey, true);
        return () => {
          window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true);
          document.removeEventListener('pointerdown', onPointerDown, true);
          document.removeEventListener('focusin', onFocusIn, true);
          document.removeEventListener('keydown', onKey, true);
          if (alive.current) trigger.current?.focus({ preventScroll: true });
        };
      }, [open]);
      const show = () => {
        // A second click on the trigger closes the popover.
        if (open) { setOpen(false); return; }
        place();
        setOpen(true); setQuery(''); void refresh(true);
      };
      const operate = async (action, branch) => {
        if (inFlight.current || !snapshot?.ok) return;
        const expected = snapshot;
        inFlight.current = true;
        ++revision.current;
        ++listRevision.current;
        for (const controller of reads.current) controller.abort();
        setLoading(false); setBusy({ action, branch }); setOpen(false);
        const target = action === 'switch' ? branch : expected.branch ?? expected.shortHead ?? 'HEAD';
        const noticeId = noticeBus.push({ tone: 'progress', title: tr(action === 'switch' ? 'action.switching' : 'action.pulling', { branch: target }) });
        try {
          const body = await request(sessionId, action, undefined, {
            action, ...(action === 'switch' ? { branch } : {}),
            expectedBranch: expected.detached ? null : expected.branch,
            expectedRepoRoot: expected.repoRoot,
          });
          if (alive.current) {
            if (body.snapshot) setSnapshot(body.snapshot);
            noticeBus.update(noticeId, body.ok
              ? { tone: 'success', title: tr(action === 'switch' ? 'result.switch' : 'result.pull', { branch: target }), detail: null, repo: expected.repoRoot, branch: target, output: body.output ?? null, snapshotFailed: Boolean(body.snapshotError), autoDismiss: 5000 }
              : { tone: 'error', title: tr('result.failed'), detail: errorText(body), repo: expected.repoRoot, branch: target, output: body.output ?? null, autoDismiss: 0 });
          }
        } catch {
          if (alive.current) noticeBus.update(noticeId, { tone: 'error', title: tr('result.failed'), detail: tr('error.network'), repo: expected.repoRoot, branch: target, autoDismiss: 0 });
        } finally {
          inFlight.current = false;
          if (alive.current) { setBusy(null); void refresh(true); }
        }
      };
      const copy = async () => {
        try {
          if (!navigator.clipboard) throw new Error('clipboard unavailable');
          await navigator.clipboard.writeText(snapshot.branch ?? snapshot.shortHead ?? 'HEAD');
          noticeBus.push({ tone: 'success', title: tr('result.copied'), autoDismiss: 4000 });
        } catch { noticeBus.push({ tone: 'error', title: tr('result.copyFailed'), autoDismiss: 0 }); }
      };
      const resolved = snapshot?.ok === true;
      const missingRepository = snapshot !== null && !resolved
        && (snapshot.reason === 'no-repository' || snapshot.reason === 'no-directory');
      const hidden = snapshot === null || missingRepository;
      React.useEffect(() => {
        if (hidden && open) setOpen(false);
      }, [hidden, open]);
      // A non-repository project has no branch to show at all.
      if (hidden) return null;
      const branch = resolved ? snapshot.branch ?? snapshot.shortHead ?? 'HEAD' : null;
      const label = branch ?? tr('status.error');
      const filtered = (branchesRepoRoot === snapshot.repoRoot ? branches : []).filter((name) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
      const pullDisabled = !resolved || Boolean(busy) || snapshot.detached || !snapshot.upstream || snapshot.dirty;
      return h('div', { className: 'dshgb_layer' },
        h('button', {
          ref: trigger, type: 'button', className: 'dshgb_button dshgb_branch', onClick: show,
          'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-controls': open ? dialogId : undefined,
          title: `${tr('entry.tooltip', { branch: branch ?? tr('status.error'), path: snapshot.repoRoot ?? '' })}\n${tr('entry.choose')}`,
          'aria-label': `${tr('entry.choose')}: ${label}`,
        }, h('span', { className: 'dshgb_icon' }, h(Icon)),
        h('span', { className: 'dshgb_namewrap' },
          h('span', { className: 'dshgb_label' }, label),
          snapshot.dirty === true ? h('span', { className: 'dshgb_dirty', title: tr('entry.dirty', { count: snapshot.changed }) }) : null),
        h('span', { className: 'dshgb_caret', 'aria-hidden': true },
          h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', style: { display: 'block' } },
            h('path', { d: 'M3 4.5 6 7.5 9 4.5' })))),
        open ? createPortal(h('section', { ref: panel, id: dialogId, className: 'dshgb_panel', style: { left: position.left, top: position.top ?? undefined, bottom: position.bottom ?? undefined, maxHeight: position.maxHeight }, role: 'dialog', 'aria-labelledby': `${dialogId}-title`, 'aria-busy': Boolean(busy) },
            h('div', { className: 'dshgb_heading' }, h('strong', { id: `${dialogId}-title` }, tr('panel.title')),
              h('button', { type: 'button', className: 'dshgb_button', onClick: close, 'aria-label': tr('panel.close') }, '×')),
            h('div', { className: 'dshgb_path' }, snapshot?.repoRoot ?? errorText(snapshot)),
            readError ? h('p', { className: 'dshgb_note' }, errorText(readError)) : null,
            h('input', { ref: search, className: 'dshgb_search', value: query, onChange: (event) => setQuery(event.target.value), placeholder: tr('panel.search'), 'aria-label': tr('panel.search') }),
            loading && filtered.length === 0 ? h('p', { className: 'dshgb_note', role: 'status' }, tr('status.loading')) :
              h('ul', { className: 'dshgb_list', 'aria-label': tr('panel.title') },
                ...filtered.map((name) => h('li', { key: name }, h('button', {
                  type: 'button', className: 'dshgb_button dshgb_item', 'data-current': name === snapshot?.branch,
                  'aria-current': name === snapshot?.branch ? 'true' : undefined,
                  disabled: Boolean(busy) || snapshot?.dirty || name === snapshot.branch,
                  onClick: () => void operate('switch', name),
                }, h('span', null, name), name === snapshot?.branch ? h('span', { className: 'dshgb_badge' }, tr('panel.current')) : null))),
                filtered.length === 0 ? h('li', { className: 'dshgb_note' }, tr('panel.empty')) : null),
            h('div', { className: 'dshgb_row' },
              h('button', { type: 'button', className: 'dshgb_button', disabled: Boolean(busy) || loading, onClick: () => void refresh(true) }, tr('panel.retry')),
              h('button', { type: 'button', className: 'dshgb_button', disabled: Boolean(busy), onClick: () => void copy() }, tr('entry.copy')),
              h('button', { type: 'button', className: 'dshgb_button', disabled: pullDisabled, onClick: () => void operate('pull'), title: tr('action.pullTitle') }, h(Icon, { pull: true }), tr('action.pull'))),
            h('p', { className: 'dshgb_note' }, snapshot.upstream ? tr('panel.upstream', { branch: snapshot.upstream }) : tr('panel.noUpstream')),
            snapshot?.dirty ? h('p', { className: 'dshgb_note' }, tr('panel.dirty')) : null,
            snapshot?.detached ? h('p', { className: 'dshgb_note' }, tr('panel.detached')) : null,
            h('p', { className: 'dshgb_note' }, tr('panel.safe')),
          ), document.body) : null,
      );
    }
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'git-branch: locale');
        ctx.effect(() => {
          const tag = document.createElement('style'); tag.dataset.plugin = '@local/dsh-git-branch'; tag.textContent = CSS;
          document.head.appendChild(tag); return () => tag.remove();
        }, 'git-branch: styles');
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({ name: 'conversation.input.left', id: 'git-branch', order: 20, locale: NS }, GitBranchEntry));
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'git-branch-notices', locale: NS }, GitBranchToasts));
      },
    };
  },
});
