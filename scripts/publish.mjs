#!/usr/bin/env node
/**
 * 一键发布脚本。
 *
 * 把 src/content 等改动提交并推送到 GitHub，Cloudflare Pages 会自动重新构建部署，
 * 通常 1~3 分钟后线上生效。
 *
 * 用法：
 *   node scripts/publish.mjs                  发布全部改动
 *   node scripts/publish.mjs -m "说明"         自定义提交说明
 *   node scripts/publish.mjs --dry-run         只看不改（推荐先试一次）
 *   node scripts/publish.mjs --no-push         只提交，不推送
 *   node scripts/publish.mjs --only <路径>      只发布指定路径
 *   node scripts/publish.mjs --check           推送前先跑 pnpm check
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// 以脚本自身位置定位仓库根目录，从任何目录调用都能正常工作
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const noColor = Boolean(process.env.NO_COLOR);
const c = (code) => (noColor ? "" : `\x1b[${code}m`);
const RESET = c(0);
const BOLD = c(1);
const DIM = c(2);
const GREEN = c(32);
const YELLOW = c(33);
const RED = c(31);
const CYAN = c(36);

const log = (msg = "") => process.stdout.write(`${msg}\n`);
const step = (msg) => log(`${CYAN}▸${RESET} ${msg}`);
const ok = (msg) => log(`${GREEN}✓${RESET} ${msg}`);
const warn = (msg) => log(`${YELLOW}!${RESET} ${msg}`);
const fail = (msg) => {
  log(`${RED}✗${RESET} ${msg}`);
  process.exit(1);
};

const HELP = `
一键发布博客

  node scripts/publish.mjs                发布全部改动
  node scripts/publish.mjs -m "说明"       自定义提交说明
  node scripts/publish.mjs --dry-run      只看不改
  node scripts/publish.mjs --no-push      只提交不推送
  node scripts/publish.mjs --only <路径>   只发布指定路径
  node scripts/publish.mjs --check        推送前先跑 pnpm check
`;

/* ---------------- 参数 ---------------- */

const argv = process.argv.slice(2);
const opts = { dryRun: false, message: "", noPush: false, only: "", check: false };

for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "-h" || a === "--help") {
    log(HELP);
    process.exit(0);
  } else if (a === "--dry-run" || a === "-n") {
    opts.dryRun = true;
  } else if (a === "-m" || a === "--message") {
    opts.message = argv[i + 1] ?? "";
    i += 1;
  } else if (a.startsWith("--message=")) {
    opts.message = a.slice("--message=".length);
  } else if (a === "--no-push") {
    opts.noPush = true;
  } else if (a === "--only") {
    opts.only = argv[i + 1] ?? "";
    i += 1;
  } else if (a.startsWith("--only=")) {
    opts.only = a.slice("--only=".length);
  } else if (a === "--check") {
    opts.check = true;
  } else {
    fail(`不认识的参数：${a}\n${HELP}`);
  }
}
opts.message = opts.message.trim();

/* ---------------- git ---------------- */

function resolveGit() {
  const candidates = [
    "git",
    "C:\\Program Files\\Git\\cmd\\git.exe",
    "C:\\Program Files (x86)\\Git\\cmd\\git.exe",
    path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Git", "cmd", "git.exe"),
  ];
  for (const bin of candidates) {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return bin;
    } catch {
      /* 试下一个 */
    }
  }
  return null;
}

const GIT = resolveGit();
if (!GIT) {
  fail(
    "找不到 git。请安装 Git for Windows：https://git-scm.com/download/win\n安装后重开 VS Code 再试。",
  );
}

function git(args, allowFail = false) {
  const r = spawnSync(GIT, args, { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0 && !allowFail) {
    fail(`git ${args.join(" ")} 执行失败：\n${(r.stderr || r.stdout || "").trim()}`);
  }
  const stdout = r.stdout || "";
  return {
    out: stdout.trim(),
    // 保留行首空格：git status 的状态列和路径之间靠空格分隔，trim 会吃掉路径首字符
    raw: stdout.replace(/\r?\n+$/, ""),
    err: (r.stderr || "").trim(),
    code: r.status,
  };
}

/* ---------------- 站点配置 ---------------- */

function readSiteConfig() {
  const file = path.join(ROOT, "src", "config", "siteConfig.ts");
  const src = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const timezone = src.match(/timezone\s*:\s*["']([^"']+)["']/)?.[1] ?? "Asia/Shanghai";
  const siteUrl = src.match(/site_url\s*:\s*["']([^"']+)["']/)?.[1] ?? "";
  return { timezone, siteUrl };
}

const site = readSiteConfig();

function ymd(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: site.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/* ---------------- 变更解析 ---------------- */

function getStatus() {
  const { raw } = git(["status", "--porcelain=v1", "--untracked-files=all"]);
  if (!raw.trim()) return [];
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      const x = line[0] ?? " ";
      const y = line[1] ?? " ";
      let p = line.slice(3).trim();
      if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
      if (p.includes(" -> ")) p = p.split(" -> ").pop().trim();
      return { x, y, path: p, isNew: x === "?" || x === "A" };
    });
}

function readFrontmatter(relPath) {
  const file = path.join(ROOT, relPath);
  try {
    // 去掉可能的 UTF-8 BOM，否则开头不再是 ---，整个 frontmatter 会解析失败
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return {};
    const fm = {};
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (!kv) continue;
      let v = kv[2].trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      fm[kv[1]] = v;
    }
    return fm;
  } catch {
    return {};
  }
}

function buildMessage(changes) {
  const isPost = (c) => /^src\/content\/posts\/.+\.mdx?$/i.test(c.path);
  const isDyn = (c) => /^src\/content\/dynamic\/.+\.mdx?$/i.test(c.path);

  const newPosts = changes.filter((c) => isPost(c) && c.isNew);
  const newDyns = changes.filter((c) => isDyn(c) && c.isNew);
  const otherPosts = changes.filter((c) => isPost(c) && !c.isNew);
  const otherDyns = changes.filter((c) => isDyn(c) && !c.isNew);
  const cfgChanged = changes.some((c) => /^src\/config\//.test(c.path));

  if (newPosts.length === 1) {
    const title = readFrontmatter(newPosts[0].path).title;
    if (title) return `feat: 新增文章《${title}》`;
    return "feat: 新增文章";
  }
  if (newPosts.length > 1) return `feat: 新增 ${newPosts.length} 篇文章`;

  if (newDyns.length === 1) {
    const d = readFrontmatter(newDyns[0].path).published?.slice(0, 10);
    return `docs: 新增随记 ${d ?? ymd()}`;
  }
  if (newDyns.length > 1) return `docs: 新增 ${newDyns.length} 条随记`;

  if (otherPosts.length > 0 && otherDyns.length === 0) return `docs: 更新文章 ${ymd()}`;
  if (otherDyns.length > 0 && otherPosts.length === 0) return `docs: 更新随记 ${ymd()}`;
  if (otherPosts.length > 0 || otherDyns.length > 0) return `docs: 更新内容 ${ymd()}`;
  if (cfgChanged) return "chore: 更新站点配置";

  return `chore: 更新博客 ${ymd()}`;
}

/* ---------------- 主流程 ---------------- */

log("");
log(`${BOLD}🚀 发布博客${RESET}  ${DIM}${ROOT}${RESET}`);
log("");

const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).out;
const changes = getStatus();

const upstream = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], true);
let ahead = 0;
if (upstream.code === 0 && upstream.out) {
  ahead = Number.parseInt(git(["rev-list", "--count", "@{u}..HEAD"]).out || "0", 10) || 0;
}

if (branch !== "main") {
  warn(`当前分支是 ${branch}，不是 main —— push 之后不会触发线上部署`);
  log("");
}

if (changes.length === 0 && ahead === 0) {
  ok("没有需要发布的内容，线上已是最新");
  log("");
  process.exit(0);
}

/* 展示变更 */
if (changes.length > 0) {
  step(`检测到 ${changes.length} 处改动：`);
  for (const c2 of changes.slice(0, 30)) {
    const tag =
      c2.x === "?"
        ? "新增"
        : c2.x === "D" || c2.y === "D"
          ? "删除"
          : c2.x === "R"
            ? "重命名"
            : "修改";
    log(`   ${DIM}${tag.padEnd(4)}${RESET} ${c2.path}`);
  }
  if (changes.length > 30) log(`   ${DIM}…… 还有 ${changes.length - 30} 处${RESET}`);
  log("");
} else {
  step(`本地有 ${ahead} 个提交还没推送`);
  log("");
}

// 用 --only 时，提交说明只根据真正会被发布的文件来生成
const onlyPrefix = opts.only.replace(/\/+$/, "");
const scoped = onlyPrefix
  ? changes.filter(
      (item) => item.path === onlyPrefix || item.path.startsWith(`${onlyPrefix}/`),
    )
  : changes;
const message = opts.message || buildMessage(scoped);
step(`提交说明：${message}`);
log("");

if (opts.dryRun) {
  warn("这是 --dry-run，什么都不会改动");
  log("");
  process.exit(0);
}

/* 可选：推送前先做类型/构建检查 */
if (opts.check) {
  step("运行 pnpm check（约 30 秒）…");
  const r = spawnSync("pnpm", ["check"], { cwd: ROOT, stdio: "inherit", shell: true });
  if (r.status !== 0) fail("pnpm check 没通过，已停止发布。修好后再发。");
  ok("pnpm check 通过");
  log("");
}

/* 提交 */
if (changes.length > 0) {
  git(opts.only ? ["add", "--", opts.only] : ["add", "-A"]);
  const staged = git(["diff", "--cached", "--name-only"]).out;
  if (!staged) {
    warn("没有可提交的改动（可能被 .gitignore 忽略了）");
  } else {
    git(["commit", "-m", message]);
    ok(`已提交 ${staged.split(/\r?\n/).length} 个文件`);
  }
} else {
  step("没有新改动，只推送已有提交");
}

/* 推送 */
if (opts.noPush) {
  warn("已按 --no-push 跳过推送，线上还没更新");
  log("");
  process.exit(0);
}

step("推送到 GitHub …");
const push = spawnSync(GIT, ["push"], { cwd: ROOT, encoding: "utf8" });
if (push.status !== 0) {
  const errText = `${push.stderr || ""}${push.stdout || ""}`;
  log("");
  fail(
    `推送失败：\n${errText.trim()}\n\n` +
      "第一次推送需要先登录 GitHub：在 VS Code 终端里执行一次 `git push`，\n" +
      "弹出的窗口用 xiezaizai-0630 账号授权即可，之后就不再需要登录。",
  );
}
ok("推送成功");

log("");
log(`${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}`);
log(`  已提交并推送，Cloudflare Pages 开始构建`);
log(`  通常 1~3 分钟后线上生效`);
if (site.siteUrl) log(`  ${CYAN}${site.siteUrl}${RESET}`);
log(`${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}`);
log("");
