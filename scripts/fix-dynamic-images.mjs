#!/usr/bin/env node
/**
 * 随记图片路径自动修正工具
 *
 * 把随记正文里各种写错的图片引用统一修成正确的 Markdown 图片：
 *   ![](（public\assets\images\x.jpg）)   ← 全角括号 / 反斜杠 / 带 public
 *   （public\assets\images\x.jpg）        ← 少了 ![]()
 *   ![]（assets/images/x.jpg）            ← 全角括号
 * 统统变成：
 *   ![](/assets/images/x.jpg)
 *
 * 用法：
 *   node scripts/fix-dynamic-images.mjs            修 src/content/dynamic/ 下所有随记
 *   node scripts/fix-dynamic-images.mjs --dry-run  只看会改什么，不动文件
 *   node scripts/fix-dynamic-images.mjs --all      连文章一起修（src/content/posts/）
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run") || argv.includes("-n");
const includePosts = argv.includes("--all");

const IMAGE_EXT = String.raw`(?:png|jpe?g|webp|gif|avif|bmp|svg)`;

/**
 * 三种写法，按「先带 ![] 的、再裸路径的」顺序匹配，避免重复处理。
 * 全角（）和半角() 都认。
 */
const WITH_ALT = new RegExp(
  String.raw`!\[([^\]]*)\]\s*[（(]\s*([^）)\s]+?\.` + IMAGE_EXT + String.raw`)\s*(?:["']([^"']*)["'])?\s*[）)]`,
  "gi",
);
const BARE_PATH = new RegExp(
  String.raw`[（(]\s*([^（）()\s]+?\.` + IMAGE_EXT + String.raw`)\s*[）)]`,
  "gi",
);

/** 把各种写法统一成站点根路径 */
function normalize(rawPath) {
  let p = rawPath.trim().replace(/\\/g, "/");
  p = p.replace(/^https?:\/\//i, ""); // 理论上不会走到这，保险
  p = p.replace(/^\.?\/+/, "");
  p = p.replace(/^public\//i, "");
  return `/${p.replace(/^\/+/, "")}`;
}

function collectImages(body) {
  const found = [];

  const withAltMatches = [...body.matchAll(WITH_ALT)];
  for (const m of withAltMatches) {
    found.push({ alt: m[1] ?? "", src: normalize(m[2]), title: m[3] ?? "" });
  }
  const bodyWithoutAlt = body.replace(WITH_ALT, "");

  const bareMatches = [...bodyWithoutAlt.matchAll(BARE_PATH)];
  for (const m of bareMatches) {
    found.push({ alt: "", src: normalize(m[1]), title: "" });
  }

  return { found, bodyWithoutAlt };
}

function main() {
  const dirs = ["src/content/dynamic"];
  if (includePosts) dirs.push("src/content/posts");

  let changedFiles = 0;
  let totalImages = 0;
  const missing = [];

  for (const dir of dirs) {
    const absDir = path.join(ROOT, dir);
    if (!fs.existsSync(absDir)) continue;

    const files = fs
      .readdirSync(absDir, { recursive: true })
      .filter((f) => /\.mdx?$/i.test(f))
      .map((f) => path.join(absDir, f));

    for (const file of files) {
      const raw = fs.readFileSync(file, "utf8");
      const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
      if (!fmMatch) continue;

      const frontmatter = fmMatch[0];
      let body = raw.slice(frontmatter.length);

      const { found, bodyWithoutAlt } = collectImages(body);
      if (found.length === 0) continue;

      // 把图片引用从正文里全部剔除，正文保持原样
      let cleaned = bodyWithoutAlt.replace(BARE_PATH, "");
      cleaned = cleaned
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

      const lines = found.map((img) => {
        const title = img.title ? ` "${img.title}"` : "";
        return `![${img.alt}](${img.src}${title})`;
      });

      for (const img of found) {
        const disk = path.join(ROOT, "public", img.src.replace(/^\/+/, ""));
        if (!fs.existsSync(disk)) missing.push(`${path.relative(ROOT, file)} -> ${img.src}`);
      }

      const next = `${frontmatter}${cleaned ? `${cleaned}\n\n` : ""}${lines.join("\n\n")}\n`;
      // 已经是对的写法时不要误报成「修正」
      if (next === raw) continue;

      const rel = path.relative(ROOT, file).replace(/\\/g, "/");
      if (dryRun) {
        console.log(`\n[试运行] ${rel}：${found.length} 张图`);
        for (const l of lines) console.log(`   ${l}`);
      } else {
        fs.writeFileSync(file, next, "utf8");
        console.log(`✓ ${rel}：修正 ${found.length} 张图`);
      }
      changedFiles += 1;
      totalImages += found.length;
    }
  }

  console.log("");
  if (changedFiles === 0) {
    console.log("没有发现需要修正的图片引用。");
  } else {
    console.log(
      `${dryRun ? "试运行，未改动" : "已修正"} ${changedFiles} 个文件，共 ${totalImages} 张图。`,
    );
  }
  if (missing.length > 0) {
    console.log(`\n⚠️ 有 ${missing.length} 张图在 public 下找不到（线上会裂图）：`);
    for (const m of missing) console.log(`   ${m}`);
  }
}

main();
