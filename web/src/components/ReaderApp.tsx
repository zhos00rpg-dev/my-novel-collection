"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChapterContent,
  decryptBlob,
  deriveKey,
  EncryptedBlob,
  exportKeyJwk,
  importKeyJwk,
  NovelIndex,
  NovelSummary,
} from "@/lib/crypto";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const SESSION_KEY_STORAGE = "ero_novel_session_jwk";
const PROGRESS_STORAGE = "ero_novel_reading_progress";
const PREFS_STORAGE = "ero_novel_reader_prefs";

type ReaderTheme = "dark" | "sepia" | "light";

interface ReaderPrefs {
  theme: ReaderTheme;
  fontSize: number;
  lineHeight: number;
}

const DEFAULT_PREFS: ReaderPrefs = {
  theme: "dark",
  fontSize: 18,
  lineHeight: 1.9,
};

const THEME_CLASSES: Record<ReaderTheme, { page: string; card: string; muted: string; border: string }> = {
  dark: {
    page: "bg-stone-950 text-stone-100",
    card: "bg-stone-900/90 text-stone-100",
    muted: "text-stone-400",
    border: "border-stone-800",
  },
  sepia: {
    page: "bg-[#f4ecd8] text-[#3b2f1e]",
    card: "bg-[#efe4ca] text-[#3b2f1e]",
    muted: "text-[#7a6648]",
    border: "border-[#dfd0ae]",
  },
  light: {
    page: "bg-stone-50 text-stone-900",
    card: "bg-white text-stone-900",
    muted: "text-stone-500",
    border: "border-stone-200",
  },
};

export default function ReaderApp() {
  const [cryptoKey, setCryptoKey] = useState<CryptoKey | null>(null);
  const [indexData, setIndexData] = useState<NovelIndex | null>(null);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(true);

  const [selectedNovelId, setSelectedNovelId] = useState<string | null>(null);
  const [selectedChapterIdx, setSelectedChapterIdx] = useState<number | null>(null);
  const [chapterData, setChapterData] = useState<ChapterContent | null>(null);
  const [loadingChapter, setLoadingChapter] = useState(false);
  const [chapterError, setChapterError] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [showGlossary, setShowGlossary] = useState(false);
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [prefs, setPrefs] = useState<ReaderPrefs>(DEFAULT_PREFS);

  // Load saved reader preferences and reading progress
  useEffect(() => {
    try {
      const rawProg = localStorage.getItem(PROGRESS_STORAGE);
      if (rawProg) setProgressMap(JSON.parse(rawProg));
      const rawPrefs = localStorage.getItem(PREFS_STORAGE);
      if (rawPrefs) setPrefs({ ...DEFAULT_PREFS, ...JSON.parse(rawPrefs) });
    } catch {
      // Ignore storage parse errors
    }
  }, []);

  const updatePrefs = (patch: Partial<ReaderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PREFS_STORAGE, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const fetchEncryptedIndex = useCallback(async (key: CryptoKey) => {
    const res = await fetch(`${BASE_PATH}/data/index.enc.json`, { cache: "no-store" });
    if (!res.ok) throw new Error("無法載入加密索引檔");
    const blob = (await res.json()) as EncryptedBlob;
    return decryptBlob<NovelIndex>(blob, key);
  }, []);

  // Attempt auto-unlock from sessionStorage
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const savedJwk = sessionStorage.getItem(SESSION_KEY_STORAGE);
        if (!savedJwk) {
          if (active) setIsUnlocking(false);
          return;
        }
        const key = await importKeyJwk(JSON.parse(savedJwk));
        const idx = await fetchEncryptedIndex(key);
        if (!active) return;
        setCryptoKey(key);
        setIndexData(idx);
      } catch {
        sessionStorage.removeItem(SESSION_KEY_STORAGE);
      } finally {
        if (active) setIsUnlocking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchEncryptedIndex]);

  // Sync URL query params (?novel=...&ch=...)
  useEffect(() => {
    const applyFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const n = params.get("novel");
      const ch = params.get("ch");
      setSelectedNovelId(n);
      setSelectedChapterIdx(ch ? Number(ch) : null);
    };
    applyFromUrl();
    window.addEventListener("popstate", applyFromUrl);
    return () => window.removeEventListener("popstate", applyFromUrl);
  }, []);

  const navigate = useCallback((novelId: string | null, chapterIdx: number | null) => {
    const params = new URLSearchParams();
    if (novelId) params.set("novel", novelId);
    if (novelId && chapterIdx !== null) params.set("ch", String(chapterIdx));
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    window.history.pushState(null, "", nextUrl);
    setSelectedNovelId(novelId);
    setSelectedChapterIdx(chapterIdx);
    setShowGlossary(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setIsUnlocking(true);
    try {
      const res = await fetch(`${BASE_PATH}/data/index.enc.json`, { cache: "no-store" });
      if (!res.ok) throw new Error("找不到加密資料，請確認是否已執行 build-data");
      const blob = (await res.json()) as EncryptedBlob;
      const key = await deriveKey(password, blob.salt);
      const idx = await decryptBlob<NovelIndex>(blob, key);
      const jwk = await exportKeyJwk(key);
      sessionStorage.setItem(SESSION_KEY_STORAGE, JSON.stringify(jwk));
      setCryptoKey(key);
      setIndexData(idx);
      setPassword("");
    } catch {
      setAuthError("密碼錯誤或資料解密失敗");
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleLock = () => {
    sessionStorage.removeItem(SESSION_KEY_STORAGE);
    setCryptoKey(null);
    setIndexData(null);
    setChapterData(null);
    navigate(null, null);
  };

  const currentNovel: NovelSummary | null = useMemo(() => {
    if (!indexData || !selectedNovelId) return null;
    return indexData.novels.find((n) => n.id === selectedNovelId) || null;
  }, [indexData, selectedNovelId]);

  // Fetch & decrypt selected chapter
  useEffect(() => {
    if (!cryptoKey || !currentNovel || selectedChapterIdx === null) {
      setChapterData(null);
      return;
    }
    let active = true;
    setLoadingChapter(true);
    setChapterError("");
    (async () => {
      try {
        const res = await fetch(
          `${BASE_PATH}/data/chapters/${currentNovel.id}/${selectedChapterIdx}.enc.json`,
          { cache: "no-store" }
        );
        if (!res.ok) throw new Error("此章節尚未翻譯或無法載入");
        const blob = (await res.json()) as EncryptedBlob;
        const plain = await decryptBlob<ChapterContent>(blob, cryptoKey);
        if (!active) return;
        setChapterData(plain);

        setProgressMap((prev) => {
          const next = { ...prev, [currentNovel.id]: selectedChapterIdx };
          try {
            localStorage.setItem(PROGRESS_STORAGE, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
          return next;
        });
      } catch (err) {
        if (active) {
          setChapterError(err instanceof Error ? err.message : "章節解密失敗");
        }
      } finally {
        if (active) setLoadingChapter(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [cryptoKey, currentNovel, selectedChapterIdx]);

  const translatedChapters = useMemo(() => {
    if (!currentNovel) return [];
    return currentNovel.chapters.filter((c) => c.translated);
  }, [currentNovel]);

  const currentPos = useMemo(() => {
    if (selectedChapterIdx === null) return -1;
    return translatedChapters.findIndex((c) => c.index === selectedChapterIdx);
  }, [translatedChapters, selectedChapterIdx]);

  const prevChapter = currentPos > 0 ? translatedChapters[currentPos - 1] : null;
  const nextChapter =
    currentPos >= 0 && currentPos < translatedChapters.length - 1
      ? translatedChapters[currentPos + 1]
      : null;

  // Keyboard arrow navigation in reader
  useEffect(() => {
    if (!currentNovel || selectedChapterIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowLeft" && prevChapter) {
        navigate(currentNovel.id, prevChapter.index);
      } else if (e.key === "ArrowRight" && nextChapter) {
        navigate(currentNovel.id, nextChapter.index);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentNovel, selectedChapterIdx, prevChapter, nextChapter, navigate]);

  const themeStyle = THEME_CLASSES[prefs.theme];

  // 1. Unified Password Lock Screen
  if (!cryptoKey || !indexData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-950 px-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-800 bg-stone-900/90 p-8 shadow-2xl">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 text-xl font-bold">
              書
            </div>
            <h1 className="text-xl font-semibold text-stone-100">小說譯文閱讀器</h1>
            <p className="mt-1 text-sm text-stone-400">
              所有書目與章節皆已於建置期加密，請輸入閱讀密碼解鎖
            </p>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="輸入靜態閱讀密碼..."
                required
                autoFocus
                className="w-full rounded-xl border border-stone-700 bg-stone-950 px-4 py-3 text-stone-100 placeholder-stone-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
            {authError && (
              <p className="text-sm text-rose-400" role="alert">
                {authError}
              </p>
            )}
            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full rounded-xl bg-amber-500 py-3 font-medium text-stone-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {isUnlocking ? "解密驗證中..." : "解鎖進入書架"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const filteredNovels = indexData.novels.filter((n) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.title_raw.toLowerCase().includes(q) ||
      n.author.toLowerCase().includes(q)
    );
  });

  return (
    <div className={`min-h-screen transition-colors duration-200 ${themeStyle.page}`}>
      {/* Top Navigation */}
      <header className={`sticky top-0 z-20 border-b backdrop-blur ${themeStyle.border} ${themeStyle.card}`}>
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => navigate(null, null)}
              className="font-semibold tracking-wide hover:text-amber-500 transition shrink-0"
            >
              小說書架
            </button>
            {currentNovel && (
              <>
                <span className={themeStyle.muted}>/</span>
                <button
                  onClick={() => navigate(currentNovel.id, null)}
                  className="truncate text-sm font-medium hover:text-amber-500 transition"
                >
                  {currentNovel.title}
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(["dark", "sepia", "light"] as ReaderTheme[]).map((t) => (
              <button
                key={t}
                onClick={() => updatePrefs({ theme: t })}
                title={t === "dark" ? "夜間" : t === "sepia" ? "護眼" : "淺色"}
                className={`h-7 w-7 rounded-full border text-xs font-medium transition ${
                  prefs.theme === t ? "ring-2 ring-amber-500" : ""
                } ${
                  t === "dark"
                    ? "bg-stone-900 text-stone-100 border-stone-700"
                    : t === "sepia"
                    ? "bg-[#f4ecd8] text-[#3b2f1e] border-[#d3c19a]"
                    : "bg-white text-stone-900 border-stone-300"
                }`}
              >
                {t === "dark" ? "夜" : t === "sepia" ? "黃" : "白"}
              </button>
            ))}
            <button
              onClick={handleLock}
              className={`ml-2 rounded-lg border px-3 py-1 text-xs transition hover:border-rose-500 hover:text-rose-400 ${themeStyle.border}`}
            >
              鎖定
            </button>
          </div>
        </div>
      </header>

      {/* View 1: Bookshelf grouped by novel title */}
      {!currentNovel && (
        <main className="mx-auto max-w-5xl px-4 py-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold">已收錄小說</h1>
              <p className={`text-sm ${themeStyle.muted}`}>
                依小說標題分組，點擊進入章節目錄
              </p>
            </div>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜尋書名或作者..."
              className={`rounded-xl border px-4 py-2 text-sm focus:border-amber-500 focus:outline-none ${themeStyle.border} ${themeStyle.card}`}
            />
          </div>

          {filteredNovels.length === 0 ? (
            <div className={`rounded-2xl border p-12 text-center ${themeStyle.border} ${themeStyle.card}`}>
              <p className={themeStyle.muted}>目前尚無小說資料。請先透過 pipeline 抓取與翻譯章節。</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredNovels.map((novel) => {
                const translatedCount = novel.chapters.filter((c) => c.translated).length;
                const lastRead = progressMap[novel.id];
                return (
                  <div
                    key={novel.id}
                    className={`flex flex-col gap-4 rounded-2xl border p-5 transition hover:border-amber-500/60 sm:flex-row sm:items-center sm:justify-between ${themeStyle.border} ${themeStyle.card}`}
                  >
                    <div className="min-w-0 flex-1">
                      <h2
                        onClick={() => navigate(novel.id, null)}
                        className="cursor-pointer text-lg font-semibold leading-snug hover:text-amber-500"
                      >
                        {novel.title}
                      </h2>
                      {novel.title_raw &&
                        novel.title_raw !== novel.title &&
                        novel.title_raw !== novel.slug && (
                        <p className={`mt-1 text-xs line-clamp-1 ${themeStyle.muted}`}>
                          {novel.title_raw}
                        </p>
                      )}
                      {novel.author && (
                        <p className={`mt-1.5 text-xs ${themeStyle.muted}`}>作者：{novel.author}</p>
                      )}
                      {novel.description && (
                        <p className={`mt-2 text-sm line-clamp-2 ${themeStyle.muted}`}>
                          {novel.description}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-current/10 pt-3 sm:flex-col sm:items-end sm:justify-center sm:gap-2 sm:border-t-0 sm:pt-0">
                      <span className={`text-xs ${themeStyle.muted}`}>
                        已譯 {translatedCount} / {novel.chapters.length} 章
                      </span>
                      <div className="flex gap-2">
                        {lastRead !== undefined && (
                          <button
                            onClick={() => navigate(novel.id, lastRead)}
                            className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-500 hover:bg-amber-500/25"
                          >
                            續讀第 {lastRead} 章
                          </button>
                        )}
                        <button
                          onClick={() => navigate(novel.id, null)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium hover:border-amber-500 ${themeStyle.border}`}
                        >
                          目錄
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* View 2: Novel TOC & Glossary */}
      {currentNovel && selectedChapterIdx === null && (
        <main className="mx-auto max-w-4xl px-4 py-8">
          <div className={`rounded-2xl border p-6 mb-6 ${themeStyle.border} ${themeStyle.card}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold">{currentNovel.title}</h1>
                {currentNovel.title_raw && currentNovel.title_raw !== currentNovel.title && (
                  <p className={`mt-1 text-sm ${themeStyle.muted}`}>{currentNovel.title_raw}</p>
                )}
                {currentNovel.author && (
                  <p className={`mt-2 text-sm ${themeStyle.muted}`}>作者：{currentNovel.author}</p>
                )}
                {currentNovel.source_url && (
                  <p className={`mt-1 text-sm ${themeStyle.muted}`}>
                    原文網址：
                    <a
                      href={currentNovel.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-amber-500 hover:underline"
                    >
                      {currentNovel.source_url}
                    </a>
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                {currentNovel.glossary.length > 0 && (
                  <button
                    onClick={() => setShowGlossary((v) => !v)}
                    className={`rounded-xl border px-4 py-2 text-sm font-medium hover:border-amber-500 ${themeStyle.border}`}
                  >
                    術語表 ({currentNovel.glossary.length})
                  </button>
                )}
                {translatedChapters.length > 0 && (
                  <button
                    onClick={() =>
                      navigate(
                        currentNovel.id,
                        progressMap[currentNovel.id] ?? translatedChapters[0].index
                      )
                    }
                    className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-medium text-stone-950 hover:bg-amber-400"
                  >
                    {progressMap[currentNovel.id] ? "繼續閱讀" : "開始閱讀"}
                  </button>
                )}
              </div>
            </div>
            {currentNovel.description && (
              <p className={`mt-4 text-sm leading-relaxed ${themeStyle.muted}`}>
                {currentNovel.description}
              </p>
            )}
          </div>

          {showGlossary && (
            <div className={`mb-6 rounded-2xl border p-5 ${themeStyle.border} ${themeStyle.card}`}>
              <h2 className="mb-3 font-semibold">專有名稱術語表</h2>
              <div className="grid grid-cols-1 gap-2">
                {currentNovel.glossary.map((g, i) => (
                  <div
                    key={`${g.src}-${i}`}
                    className={`flex items-baseline justify-between rounded-lg border px-3 py-2 text-sm ${themeStyle.border}`}
                  >
                    <span className={themeStyle.muted}>{g.src}</span>
                    <span className="font-medium text-amber-500">{g.dst}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={`rounded-2xl border overflow-hidden ${themeStyle.border} ${themeStyle.card}`}>
            <div className={`border-b px-5 py-3 text-sm font-semibold ${themeStyle.border}`}>
              章節目錄（共 {currentNovel.chapters.length} 章）
            </div>
            {(() => {
              const renderChapterRow = (ch: NovelSummary["chapters"][number]) => {
                const isLastRead = progressMap[currentNovel.id] === ch.index;
                return (
                  <button
                    key={ch.index}
                    disabled={!ch.translated}
                    onClick={() => navigate(currentNovel.id, ch.index)}
                    className={`flex w-full items-center justify-between px-5 py-3.5 text-left transition ${
                      ch.translated
                        ? "hover:bg-amber-500/10 cursor-pointer"
                        : "opacity-45 cursor-not-allowed"
                    }`}
                  >
                    <div className="min-w-0 pr-4">
                      <span className={`mr-3 text-xs ${themeStyle.muted}`}>
                        #{String(ch.index).padStart(3, "0")}
                      </span>
                      <span className="font-medium">{ch.title}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isLastRead && (
                        <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs text-amber-500">
                          上次閱讀
                        </span>
                      )}
                      {!ch.translated && (
                        <span className={`text-xs ${themeStyle.muted}`}>未翻譯</span>
                      )}
                    </div>
                  </button>
                );
              };

              const sections = currentNovel.sections;
              if (!sections || sections.length === 0) {
                return (
                  <div className={`divide-y ${themeStyle.border}`}>
                    {currentNovel.chapters.map(renderChapterRow)}
                  </div>
                );
              }

              const assigned = new Set<number>();
              const groups = sections
                .map((sec) => {
                  const items = currentNovel.chapters.filter((ch) => {
                    if (assigned.has(ch.index)) return false;
                    const geStart = sec.start === undefined || ch.index >= sec.start;
                    const leEnd = sec.end === undefined || ch.index <= sec.end;
                    if (geStart && leEnd) {
                      assigned.add(ch.index);
                      return true;
                    }
                    return false;
                  });
                  return { title: sec.title, chapters: items };
                })
                .filter((g) => g.chapters.length > 0);

              const uncategorized = currentNovel.chapters.filter((ch) => !assigned.has(ch.index));
              if (uncategorized.length > 0) {
                groups.push({ title: "其他", chapters: uncategorized });
              }

              return (
                <div className={`divide-y ${themeStyle.border}`}>
                  {groups.map((group, gi) => (
                    <section key={`${group.title}-${gi}`}>
                      <div
                        className={`flex items-center justify-between border-b bg-current/[0.04] px-5 py-2.5 text-sm font-semibold ${themeStyle.border}`}
                      >
                        <span className="text-amber-500">{group.title}</span>
                        <span className={`text-xs font-normal ${themeStyle.muted}`}>
                          {group.chapters.length} 章
                        </span>
                      </div>
                      <div className={`divide-y ${themeStyle.border}`}>
                        {group.chapters.map(renderChapterRow)}
                      </div>
                    </section>
                  ))}
                </div>
              );
            })()}
          </div>
        </main>
      )}

      {/* View 3: Chapter Reader */}
      {currentNovel && selectedChapterIdx !== null && (
        <main className="mx-auto max-w-3xl px-4 py-8">
          {/* Reader Controls */}
          <div
            className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${themeStyle.border} ${themeStyle.card}`}
          >
            <div className="flex items-center gap-2">
              <span className={themeStyle.muted}>字級</span>
              <button
                onClick={() => updatePrefs({ fontSize: Math.max(14, prefs.fontSize - 1) })}
                className={`rounded border px-2 py-0.5 ${themeStyle.border}`}
              >
                A-
              </button>
              <span>{prefs.fontSize}px</span>
              <button
                onClick={() => updatePrefs({ fontSize: Math.min(26, prefs.fontSize + 1) })}
                className={`rounded border px-2 py-0.5 ${themeStyle.border}`}
              >
                A+
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className={themeStyle.muted}>行距</span>
              <button
                onClick={() => updatePrefs({ lineHeight: Math.max(1.5, Number((prefs.lineHeight - 0.1).toFixed(1))) })}
                className={`rounded border px-2 py-0.5 ${themeStyle.border}`}
              >
                -
              </button>
              <span>{prefs.lineHeight}</span>
              <button
                onClick={() => updatePrefs({ lineHeight: Math.min(2.5, Number((prefs.lineHeight + 0.1).toFixed(1))) })}
                className={`rounded border px-2 py-0.5 ${themeStyle.border}`}
              >
                +
              </button>
            </div>
          </div>

          {loadingChapter ? (
            <div className="py-20 text-center text-sm opacity-60">章節解密載入中...</div>
          ) : chapterError ? (
            <div className={`rounded-2xl border p-8 text-center text-rose-400 ${themeStyle.border}`}>
              {chapterError}
            </div>
          ) : (
            chapterData && (
              <article className={`rounded-2xl border px-6 py-8 sm:px-10 sm:py-12 ${themeStyle.border} ${themeStyle.card}`}>
                <h1 className="text-2xl font-bold leading-snug">{chapterData.title}</h1>
                {chapterData.title_raw && (
                  <p className={`mt-1 text-xs ${themeStyle.muted}`}>{chapterData.title_raw}</p>
                )}

                <div
                  className="mt-8 space-y-5"
                  style={{
                    fontSize: `${prefs.fontSize}px`,
                    lineHeight: prefs.lineHeight,
                    fontFamily: "var(--font-serif)",
                  }}
                >
                  {chapterData.body.split(/\n{2,}/).map((para, idx) => {
                    const imgMatch = para.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
                    if (imgMatch) {
                      const alt = imgMatch[1] || "挿絵";
                      const filename = imgMatch[2].replace(/^\.?\/?images\//, "");
                      const imgSrc = `${BASE_PATH}/data/images/${currentNovel.id}/${filename}`;
                      const themeImgClass =
                        prefs.theme === "dark"
                          ? "brightness-95"
                          : prefs.theme === "sepia"
                            ? "sepia-[.12]"
                            : "";
                      return (
                        <figure key={idx} className="my-6 flex justify-center">
                          <img
                            src={imgSrc}
                            alt={alt}
                            loading="lazy"
                            className={`h-auto max-h-[75vh] max-w-full rounded-xl border object-contain shadow-sm ${themeStyle.border} ${themeImgClass}`}
                          />
                        </figure>
                      );
                    }
                    return (
                      <p key={idx} className="whitespace-pre-line">
                        {para}
                      </p>
                    );
                  })}
                </div>
              </article>
            )
          )}

          {/* Chapter Navigation Footer */}
          <div className="mt-8 flex items-center justify-between gap-4">
            <button
              disabled={!prevChapter}
              onClick={() => prevChapter && navigate(currentNovel.id, prevChapter.index)}
              className={`flex-1 rounded-xl border px-4 py-3 text-sm font-medium transition disabled:opacity-35 ${themeStyle.border} ${themeStyle.card} hover:border-amber-500`}
            >
              ← {prevChapter ? prevChapter.title : "沒有上一章"}
            </button>
            <button
              onClick={() => navigate(currentNovel.id, null)}
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${themeStyle.border} ${themeStyle.card} hover:border-amber-500`}
            >
              目錄
            </button>
            <button
              disabled={!nextChapter}
              onClick={() => nextChapter && navigate(currentNovel.id, nextChapter.index)}
              className={`flex-1 rounded-xl border px-4 py-3 text-sm font-medium transition disabled:opacity-35 ${themeStyle.border} ${themeStyle.card} hover:border-amber-500`}
            >
              {nextChapter ? nextChapter.title : "沒有下一章"} →
            </button>
          </div>
        </main>
      )}
    </div>
  );
}
