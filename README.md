# dsh-gitbranch

用于 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的 Git 分支管理插件。在会话输入框底部左侧查看当前分支、切换本地分支，并以 **fast-forward only（仅快进）** 模式拉取当前分支的上游更新。

插件包名为 `@local/dsh-git-branch`，插件条目 ID 为 `git-branch`。它是 DSH 插件，不是独立运行的 Web 应用或 Git 客户端。

## 功能

- **会话级仓库定位**：使用当前会话的工作目录，支持仓库子目录和 Git worktree。
- **分支状态**：显示当前分支；游离 HEAD 时显示短提交 ID；有未提交文件时显示状态标记。
- **本地分支管理**：查看、搜索并切换已有本地分支，复制当前分支名。
- **安全拉取**：拉取当前分支已配置的上游，仅允许快进，不自动合并或变基。
- **操作反馈**：显示执行中、成功或失败通知，可展开查看 Git 输出。
- **Agent 工具**：提供 `git_branch`，与界面共用同一个 Git 服务和操作前置检查。
- **中英文界面**：随 DSH 的语言设置显示中文或英文。

## 环境与兼容性

| 项目 | 要求或验证情况 |
| --- | --- |
| DSH | 需要会话、工作目录、会话输入框、语言和 WebServer 等服务；已在 `0.3.0-rc.1` 验证 Host 路由与 Cordis 调用链 |
| Git | DSH Host 进程需要能够从 `PATH` 执行 `git`；需支持 `git switch` 和 `git rev-parse --path-format=absolute` |
| Node.js | 本地开发与测试使用 Node.js 22+；插件运行时由 DSH 提供 |
| 已验证环境 | macOS、Git `2.54.0`、Node.js `22.16.0` |

当前未声明 `engines.dsh` 版本范围；上述环境是已验证记录，不代表支持所有历史或未来版本，也不代表已完成 Windows / Linux 验证。升级 DSH 后建议重新运行测试并检查实际界面。

Git 操作在 **DSH Host 所在机器**执行。当前实现直接调用本地 Git，不提供独立的远程文件系统或执行主机适配。

## 安装

### 1. 获取代码

```bash
git clone https://github.com/lihaoran0623/dsh-gitbranch.git
cd dsh-gitbranch
```

也可以使用 SSH：

```bash
git clone git@github.com:lihaoran0623/dsh-gitbranch.git
```

### 2. 安装到 DSH

1. 打开 DSH 的 **Plugins（插件）** 页面。
2. 点击 **Add plugin（添加插件）**，安装本地目录，使用克隆后仓库的绝对路径。
3. 确认 **Git 分支管理 / Git branch manager** 插件已启用；按页面提示完成应用或重新加载。
4. 在 DSH 中打开工作目录位于 Git 仓库内的会话，查看输入框底部左侧的分支入口。

本项目没有额外 npm 依赖，也没有构建步骤；React 与客户端服务由 DSH 提供，不需要先运行 `npm install`。本地目录安装会链接代码目录，请保留该目录，不要在安装后随意移动或删除。

## 使用

1. 点击输入框底部左侧的 **分支名**，打开本地分支面板。
2. 在搜索框中筛选分支，点击一个非当前分支进行切换。
3. 点击 **复制分支名** 复制当前分支；游离 HEAD 时复制短提交 ID。
4. 点击 **拉取** 获取当前分支上游更新。
5. 通过通知查看操作结果；失败时展开 **查看 Git 输出** 获取具体原因。

面板还会显示仓库根目录、上游分支和未提交改动提示。可手动点击 **刷新**；页面可见时每 10 秒刷新分支状态，窗口重新获得焦点或页面恢复可见时也会刷新。

键盘操作：`Esc` 关闭面板；搜索框与分支列表支持上下方向键，列表支持 `Home` / `End`。点击面板外部或按 `Tab` 将焦点移出也会关闭。

> 当前工作目录不是 Git 仓库，或没有有效工作目录时，分支入口会隐藏。界面只列出 **本地分支**，不会自动创建分支或将远程分支检出为本地分支。

## 安全行为与限制

### 切换与拉取的前置条件

- 工作区必须干净：已暂存、未暂存以及未被忽略的未跟踪文件都会阻止操作。
- 不能有正在进行的 merge、rebase、cherry-pick、revert、sequencer 或 bisect 操作。
- 操作必须携带最近读取的仓库根目录和当前分支快照；会话目录、仓库或分支变化时拒绝执行，要求刷新后重试。
- 切换目标必须是仍然存在的本地分支。
- 拉取要求当前不处于游离 HEAD，且已配置有效上游。

### 插件不会做什么

- 不强制切换，不覆盖改动，不自动 stash，也不自动恢复 stash。
- 拉取不自动 merge、rebase 或 autostash；本地与上游发生分歧时停止并报告错误。
- 不提供创建 / 删除分支、提交、推送、设置上游或冲突解决功能。
- 不自动处理 SSH 首次信任、密码、私钥口令或网页登录。

如需保留未提交改动，请先在终端自行提交或 stash；需要包含未跟踪文件时留意 `git stash -u`，操作完成后再自行恢复。

### 权限、认证与执行保护

- 界面路由要求 DSH WebServer 鉴权，并且只接受 `owner` Peer；不开放匿名访问。
- 界面与 Agent 工具共用仓库级锁；同一个 Host 进程内，共享 Git common directory 的 worktree 也会互斥。该锁不阻止外部终端或其他进程操作 Git。
- 使用 `execFile` 调用 Git，不通过 shell 拼接命令；禁用 Git hooks、credential helper 和交互式认证，关闭子模块递归。
- 读取、切换与拉取中的单次 Git 子进程超时分别为 5 秒、12 秒和 60 秒；子进程输出缓冲上限为 256 KiB，展示输出约截取至 16 KiB。
- 插件卸载或调用取消时清理正在运行的 Git 子进程。网络中断不代表操作一定未执行，请先刷新状态，不要直接重复操作。

**远程拉取优先使用已配置好的 SSH 密钥 / ssh-agent。** 因为 credential helper 被禁用，依赖它完成认证的 HTTPS 远程可能无法拉取。SSH 开启批处理和严格主机密钥检查，需要预先在终端完成主机信任与认证配置。

## Agent 工具：`git_branch`

启用插件且工具已注册到当前 Agent 后，可以让 Agent 执行这些动作：

| `action` | 作用 | 附加参数 |
| --- | --- | --- |
| `status` | 读取当前分支、工作区状态及上游 | 无 |
| `branches` | 返回本地分支列表与状态快照 | 无 |
| `switch` | 切换已有本地分支 | `branch`、`expectedBranch`、`expectedRepoRoot` |
| `pull` | 拉取当前分支上游，仅快进 | `expectedBranch`、`expectedRepoRoot` |

工具只操作调用 Agent 所属会话，**不接受 `sessionId` 或任意路径参数**。

### 先读取状态

```json
{ "action": "status" }
```

也可以直接读取分支列表：

```json
{ "action": "branches" }
```

`status` 返回 `branch`、`detached`、`shortHead`、`dirty`、`changed`、`repoRoot`、`path` 和 `upstream` 等字段；`branches` 返回 `branches` 数组和 `snapshot`。

### 再执行操作

假设最新状态中 `branch` 为 `main`、`repoRoot` 为 `/path/to/repo`，可以切换到已有的 `feature/example`：

```json
{
  "action": "switch",
  "branch": "feature/example",
  "expectedBranch": "main",
  "expectedRepoRoot": "/path/to/repo"
}
```

拉取示例：

```json
{
  "action": "pull",
  "expectedBranch": "main",
  "expectedRepoRoot": "/path/to/repo"
}
```

示例值必须替换为 **最近一次读取的实际状态**，不要复用过期快照。游离 HEAD 时，切换操作的 `expectedBranch` 应为 `null`；此时不能拉取。

成功或失败由返回值的 `ok` 判断；失败包含 `reason`，Git 操作结果可能带有 `output` 和更新后的 `snapshot`。如果 `ok: true` 同时带有 `snapshotError`，代表 Git 操作成功但状态刷新失败，应重新读取状态，而不是重复执行操作。

## 开发与测试

```bash
npm test
```

测试使用 Node.js 内置的 `node:test`，无需额外依赖，会创建并清理临时 Git 仓库，通过本地 bare 仓库验证拉取，不访问 GitHub。

当前包含 23 项测试，覆盖状态与分支读取、切换、快进拉取、分歧拒绝、脏工作区、游离 HEAD、过期快照、worktree 互斥、取消 / 卸载以及 HTTP 权限和输入校验。

可额外执行语法与空白检查：

```bash
node --check index.js
node --check git-service.js
node --check client.js
git diff --check
```

更新本地安装后，应在 DSH 插件管理中重新启用插件以触发重组，或重启 DSH，并按需刷新页面。Host 代码修改不能仅靠浏览器刷新加载；测试通过也不等于实际分支面板已完成验证。

### 项目结构

```text
.
├── index.js                   # Host 入口、HTTP 路由、Agent 工具
├── git-service.js             # Git 操作与安全检查
├── client.js                  # 分支面板、状态刷新与操作通知
├── cordis.patch.yml           # DSH 插件安装声明
├── locale/                    # 中英文插件名称与说明
├── icon.svg                   # 插件图标
├── package.json               # 包声明与测试脚本
└── tests/git-service.test.js   # 回归测试
```

## 常见问题

| 现象 | 排查方式 |
| --- | --- |
| 看不到分支入口 | 确认插件已启用、当前会话有工作目录且位于 Git 仓库中，并确认 DSH Host 能执行 `git` |
| 工作区有改动，切换 / 拉取不可用 | 查看 `git status`，自行提交或 stash；未跟踪文件也会阻止操作 |
| 未配置上游，拉取不可用 | 先确认 `git branch -vv`，然后自行配置正确上游，例如 `git branch --set-upstream-to=origin/main main` |
| 游离 HEAD，拉取不可用 | 先通过面板切换到已有本地分支 |
| 提示仓库忙或状态过期 | 等待其他操作结束，点击刷新后重试；不要复用旧的仓库 / 分支快照 |
| 无法快进拉取 | 本地与上游已分歧，请在终端按项目协作规则自行处理；插件不会替你合并或变基 |
| 目标分支切换失败 | 查看 Git 输出，例如该分支可能已被另一个 worktree 检出 |
| SSH / HTTPS 认证失败 | 先在 Host 机器的终端确认远程访问正常；检查 ssh-agent、主机信任和密钥，留意插件禁用交互与 credential helper |
| `cannot get property "connection.authentication" without inject` | 更新到包含鉴权修复的代码，重新加载 Host 插件；当前实现使用 WebServer 传入的已鉴权 Peer，不再重复调用 `connection.admit()` |
| 操作成功但状态刷新失败，或网络中断 | 先重新读取分支与仓库状态，再判断是否需要重试 |

如果仍有问题，请通过 [GitHub Issues](https://github.com/lihaoran0623/dsh-gitbranch/issues) 提供 DSH / Git / 操作系统版本、复现步骤和经过脱敏的 Git 输出。不要提交令牌、私钥或其他凭据。
