import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(WEB_DIR, "..");
const NOVELS_DIR = path.resolve(ROOT_DIR, "novels");
const OUT_DATA_DIR = path.resolve(WEB_DIR, "public", "data");

function loadDotEnv() {
  const envPath = path.resolve(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function stripFrontmatter(mdText) {
  const normalized = mdText.replace(/\r\n/g, "\n");
  if (normalized.startsWith("---\n")) {
    const endIdx = normalized.indexOf("\n---\n", 4);
    if (endIdx !== -1) {
      return normalized.slice(endIdx + 5).trim();
    }
  }
  return normalized.trim();
}

function encryptPayload(payloadObj, key, saltB64) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), "utf-8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, tag]);

  return {
    v: 1,
    salt: saltB64,
    iv: iv.toString("base64"),
    ct: combined.toString("base64"),
  };
}

function main() {
  loadDotEnv();

  const password = process.env.READER_PASSWORD;
  if (!password) {
    console.error("ERROR: READER_PASSWORD is not set. Set it in .env or environment variables.");
    process.exit(1);
  }
  if (password === "change-me-please") {
    console.warn("WARNING: Using default READER_PASSWORD 'change-me-please'. Change it before deploying!");
  }

  fs.rmSync(OUT_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT_DATA_DIR, "chapters"), { recursive: true });

  const salt = crypto.randomBytes(16);
  const saltB64 = salt.toString("base64");
  const key = crypto.pbkdf2Sync(password, salt, 150000, 32, "sha256");

  const novelsIndex = [];

  if (fs.existsSync(NOVELS_DIR)) {
    const entries = fs.readdirSync(NOVELS_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const slug = entry.name;
      const novelDir = path.join(NOVELS_DIR, slug);
      const metaPath = path.join(novelDir, "meta.json");
      if (!fs.existsSync(metaPath)) continue;

      const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
      const glossaryPath = path.join(novelDir, "glossary.json");
      const glossary = fs.existsSync(glossaryPath)
        ? JSON.parse(fs.readFileSync(glossaryPath, "utf-8"))
        : [];

      const opaqueId = crypto
        .createHmac("sha256", key)
        .update(slug)
        .digest("hex")
        .slice(0, 16);

      const novelChaptersOutDir = path.join(OUT_DATA_DIR, "chapters", opaqueId);
      fs.mkdirSync(novelChaptersOutDir, { recursive: true });

      const novelImagesSrcDir = path.join(novelDir, "images");
      if (fs.existsSync(novelImagesSrcDir) && fs.statSync(novelImagesSrcDir).isDirectory()) {
        const novelImagesOutDir = path.join(OUT_DATA_DIR, "images", opaqueId);
        fs.rmSync(novelImagesOutDir, { recursive: true, force: true });
        fs.mkdirSync(novelImagesOutDir, { recursive: true });
        for (const imgEntry of fs.readdirSync(novelImagesSrcDir, { withFileTypes: true })) {
          if (!imgEntry.isFile()) continue;
          fs.copyFileSync(
            path.join(novelImagesSrcDir, imgEntry.name),
            path.join(novelImagesOutDir, imgEntry.name)
          );
        }
      }

      const chaptersMeta = [];
      for (const ch of meta.chapters || []) {
        const translatedRel = ch.translated_file;
        const translatedAbs = translatedRel ? path.join(novelDir, translatedRel) : null;
        const hasTranslated = Boolean(translatedAbs && fs.existsSync(translatedAbs));

        if (hasTranslated) {
          const mdRaw = fs.readFileSync(translatedAbs, "utf-8");
          const body = stripFrontmatter(mdRaw);
          const chPayload = {
            index: ch.index,
            title: ch.title_zh || ch.title_raw || `第 ${ch.index} 章`,
            title_raw: ch.title_raw || "",
            source_url: ch.url || "",
            body,
          };
          const encChapter = encryptPayload(chPayload, key, saltB64);
          fs.writeFileSync(
            path.join(novelChaptersOutDir, `${ch.index}.enc.json`),
            JSON.stringify(encChapter),
            "utf-8"
          );
        }

        chaptersMeta.push({
          index: ch.index,
          title: ch.title_zh || ch.title_raw || `第 ${ch.index} 章`,
          title_raw: ch.title_raw || "",
          translated: hasTranslated,
        });
      }

      novelsIndex.push({
        id: opaqueId,
        slug,
        title: meta.title || slug,
        title_raw: meta.title_raw || "",
        author: meta.author || "",
        source_url: meta.source_url || "",
        description: meta.description || "",
        updated_at: meta.updated_at || "",
        glossary,
        sections: Array.isArray(meta.sections) ? meta.sections : [],
        chapters: chaptersMeta,
      });
    }
  }

  const encIndex = encryptPayload({ novels: novelsIndex }, key, saltB64);
  fs.writeFileSync(
    path.join(OUT_DATA_DIR, "index.enc.json"),
    JSON.stringify(encIndex),
    "utf-8"
  );

  console.log(`Encrypted ${novelsIndex.length} novel(s) into ${OUT_DATA_DIR}`);
}

main();
