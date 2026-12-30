# 发布指南

改完内容后，**按 `Ctrl+Shift+B`** 就发布了。

## 最快的三步

1. 写好文章或随记
2. 按 `Ctrl+Shift+B`
3. 终端跑完，等 1~3 分钟，线上生效

不需要手动 build，不需要上传文件。推送后 Cloudflare Pages 会自动重新构建部署。

## 写新内容

在命令面板（`Ctrl+Shift+P`）输入 `Run Task`，选：

| 任务 | 作用 |
| :--- | :--- |
| `✏️ 新建随记` | 输入一句话，生成 `src/content/dynamic/` 下的随记 |
| `📝 新建文章` | 输入文件名，生成 `src/content/posts/` 下的文章模板 |
| `👀 本地预览` | 起开发服务器 <http://localhost:4321>，改完自动刷新 |
| `🔍 检查代码` | 跑 `astro check` |
| `🧪 试运行发布` | 只显示会提交什么，不真的提交 |

也可以在编辑器里直接打 `post` 或 `dyn` 触发代码片段，自动补全 frontmatter。

## 快捷键改成你顺手的

`Ctrl+Shift+B` 默认就是发布。想换一个：

1. `Ctrl+Shift+P` → `Preferences: Open Keyboard Shortcuts (JSON)`
2. 加一段：

```json
{ "key": "ctrl+alt+p", "command": "workbench.action.tasks.runTask", "args": "🚀 发布博客" }
```

## 发布脚本的全部能力

```bash
node scripts/publish.mjs                # 提交全部改动并推送
node scripts/publish.mjs -m "说明"       # 自己写提交说明
node scripts/publish.mjs --dry-run      # 只看不改
node scripts/publish.mjs --no-push      # 只提交，不推送
node scripts/publish.mjs --only src/content/dynamic   # 只发布指定路径
node scripts/publish.mjs --check        # 推送前先跑 pnpm check

pnpm pub          # 等价于 node scripts/publish.mjs
pnpm pub:dry      # 等价于 --dry-run
```

提交说明会自动生成：

- 新增一篇文章 → `feat: 新增文章《标题》`
- 新增一条随记 → `docs: 新增随记 2026-12-30`
- 只改了配置 → `chore: 更新站点配置`

## 第一次发布会弹窗

本机还没有 GitHub 凭据，第一次推送会弹出浏览器登录窗口，用 `xiezaizai-0630` 账号授权一次即可，之后不再需要。

也可以在 VS Code 终端里先手动跑一次 `git push` 把登录做完。

## 文章 frontmatter

```yaml
---
title: 文章标题
published: 2026-12-30
description: 一句话简介（留空自动截取正文）
image: ""
tags:
  - 标签
category: 分类
draft: false
---
```

- `draft: true` —— 草稿，不会出现在线上
- `pinned: true` —— 置顶
- `password` + `passwordHint` —— 加密文章

## 出问题了怎么办

| 现象 | 原因 |
| :--- | :--- |
| 推送失败、提示登录 | GitHub 没授权，终端跑一次 `git push` 走完登录 |
| 推送成功但线上没变 | Cloudflare 还在构建，等 1~3 分钟；超过 10 分钟去 Cloudflare 面板看构建日志 |
| 提示 `draft` 的文章没出现 | 正常，`draft: true` 就是故意的 |
| 想撤销刚发的内容 | `git revert HEAD` 然后 `pnpm pub` |
| 本地预览起不来 | 终端里执行 `$env:HTTPS_PROXY="http://127.0.0.1:7897"; $env:HTTP_PROXY="http://127.0.0.1:7897"` 再试 |
