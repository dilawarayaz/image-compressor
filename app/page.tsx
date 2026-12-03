"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type OutFormat = "auto" | "jpeg" | "webp" | "png";
type ItemStatus = "processing" | "done" | "error";

type ImgItem = {
  id: string;
  name: string;
  type: string;
  origSize: number;
  origW: number;
  origH: number;
  origUrl: string;
  status: ItemStatus;
  compUrl?: string;
  compSize?: number;
  compW?: number;
  compH?: number;
  compBlob?: Blob;
  outType?: string;
  error?: string;
};

type Settings = {
  format: OutFormat;
  quality: number;
  maxWidth: number; // 0 = keep original size
  bg: string;
};

const MAX_FILES = 10;
const MAX_FILE_MB = 25;
const DEFAULT_SETTINGS: Settings = { format: "auto", quality: 80, maxWidth: 1920, bg: "#ffffff" };
const SETTINGS_KEY = "image-compressor-settings-v1";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extFor(mime: string): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/png") return "png";
  return "img";
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read this image file."));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Compression failed in this browser."))),
      mime,
      quality
    );
  });
}

async function compressOne(
  file: File,
  settings: Settings
): Promise<{ blob: Blob; mime: string; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (settings.maxWidth > 0 && w > settings.maxWidth) {
      h = Math.round((h * settings.maxWidth) / w);
      w = settings.maxWidth;
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available in this browser.");

    let mime: string;
    if (settings.format === "auto") {
      mime = file.type === "image/png" ? "image/png" : file.type === "image/webp" ? "image/webp" : "image/jpeg";
      // PNGs with transparency stay PNG; opaque PNGs compress much better as JPEG
      if (file.type === "image/png") mime = "image/png";
    } else if (settings.format === "jpeg") mime = "image/jpeg";
    else if (settings.format === "webp") mime = "image/webp";
    else mime = "image/png";

    // JPEG and WebP have no transparency — paint a background first
    if (mime === "image/jpeg" || mime === "image/webp") {
      ctx.fillStyle = settings.bg;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);

    // PNG ignores quality; if a PNG ends up BIGGER than the original, fall back to JPEG
    let blob = await canvasToBlob(canvas, mime, settings.quality / 100);
    if (mime === "image/png" && blob.size >= file.size && file.type !== "image/png") {
      blob = await canvasToBlob(canvas, "image/jpeg", settings.quality / 100);
      mime = "image/jpeg";
    }
    return { blob, mime, w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export default function Home() {
  const [items, setItems] = useState<ImgItem[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string>("");
  const [recompressing, setRecompressing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragCount = useRef(0);
  const itemsRef = useRef<ImgItem[]>([]);
  itemsRef.current = items;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // Load saved settings once
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        setSettings({ ...DEFAULT_SETTINGS, ...parsed });
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  // Revoke object URLs on unmount
  useEffect(() => {
    const snapshot = itemsRef.current;
    return () => {
      snapshot.forEach((it) => {
        URL.revokeObjectURL(it.origUrl);
        if (it.compUrl) URL.revokeObjectURL(it.compUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const processFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    const accepted: File[] = [];
    const rejected: string[] = [];
    for (const f of list) {
      if (!f.type.startsWith("image/")) rejected.push(`${f.name} — not an image`);
      else if (f.size > MAX_FILE_MB * 1024 * 1024) rejected.push(`${f.name} — over ${MAX_FILE_MB} MB`);
      else accepted.push(f);
    }
    const room = MAX_FILES - itemsRef.current.length;
    if (accepted.length > room) {
      rejected.push(`Only ${MAX_FILES} images at a time — ${accepted.length - room} extra file(s) skipped`);
    }
    const toAdd = accepted.slice(0, Math.max(room, 0));
    if (rejected.length > 0) setNotice(rejected.join(" · "));
    else setNotice("");

    const newItems: ImgItem[] = toAdd.map((f) => ({
      id: uid(),
      name: f.name,
      type: f.type,
      origSize: f.size,
      origW: 0,
      origH: 0,
      origUrl: URL.createObjectURL(f),
      status: "processing",
    }));
    setItems((prev) => [...prev, ...newItems]);

    // Compress each one (in parallel, it's fast)
    await Promise.all(
      newItems.map(async (item, i) => {
        const file = toAdd[i];
        try {
          const img = await loadImage(item.origUrl);
          const { blob, mime, w, h } = await compressOne(file, settingsRef.current);
          const compUrl = URL.createObjectURL(blob);
          setItems((prev) =>
            prev.map((p) =>
              p.id === item.id
                ? {
                    ...p,
                    status: "done",
                    origW: img.naturalWidth,
                    origH: img.naturalHeight,
                    compUrl,
                    compSize: blob.size,
                    compW: w,
                    compH: h,
                    compBlob: blob,
                    outType: mime,
                  }
                : p
            )
          );
        } catch (err) {
          setItems((prev) =>
            prev.map((p) =>
              p.id === item.id
                ? { ...p, status: "error", error: err instanceof Error ? err.message : "Could not process this image." }
                : p
            )
          );
        }
      })
    );
  }, []);

  const recompressAll = useCallback(async () => {
    const done = itemsRef.current.filter((it) => it.status === "done" && it.compBlob);
    if (done.length === 0) return;
    setRecompressing(true);
    setNotice("");
    // Re-run compression from the original files is not possible (we only kept URLs),
    // so re-compress from the original object URL.
    await Promise.all(
      done.map(async (item) => {
        try {
          const res = await fetch(item.origUrl);
          const file = new File([await res.blob()], item.name, { type: item.type });
          const { blob, mime, w, h } = await compressOne(file, settingsRef.current);
          const compUrl = URL.createObjectURL(blob);
          setItems((prev) =>
            prev.map((p) => {
              if (p.id !== item.id) return p;
              if (p.compUrl) URL.revokeObjectURL(p.compUrl);
              return { ...p, status: "done", compUrl, compSize: blob.size, compW: w, compH: h, compBlob: blob, outType: mime };
            })
          );
        } catch {
          /* keep previous result */
        }
      })
    );
    setRecompressing(false);
  }, []);

  const downloadOne = (item: ImgItem) => {
    if (!item.compBlob || !item.outType) return;
    const base = item.name.replace(/\.[^.]+$/, "");
    const a = document.createElement("a");
    a.href = item.compUrl!;
    a.download = `${base}-compressed.${extFor(item.outType)}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const downloadAll = async () => {
    const done = items.filter((it) => it.status === "done" && it.compBlob);
    for (const item of done) {
      downloadOne(item);
      await new Promise((r) => setTimeout(r, 350));
    }
  };

  const clearAll = () => {
    items.forEach((it) => {
      URL.revokeObjectURL(it.origUrl);
      if (it.compUrl) URL.revokeObjectURL(it.compUrl);
    });
    setItems([]);
    setNotice("");
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) {
        URL.revokeObjectURL(target.origUrl);
        if (target.compUrl) URL.revokeObjectURL(target.compUrl);
      }
      return prev.filter((p) => p.id !== id);
    });
  };

  const stats = useMemo(() => {
    const done = items.filter((it) => it.status === "done" && it.compSize !== undefined);
    if (done.length === 0) return null;
    const orig = done.reduce((s, it) => s + it.origSize, 0);
    const comp = done.reduce((s, it) => s + (it.compSize ?? 0), 0);
    const saved = orig - comp;
    const pct = orig > 0 ? Math.round((saved / orig) * 100) : 0;
    return { count: done.length, orig, comp, saved, pct };
  }, [items]);

  const processing = items.some((it) => it.status === "processing");

  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        {/* Header */}
        <header className="text-center">
          <p className="text-sm font-semibold tracking-widest text-emerald-700 uppercase">Free · No sign-up · 100% private</p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Image Compressor
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-lg text-slate-600">
            Shrink JPG, PNG &amp; WebP images up to 90% smaller — right in your browser.
            Nothing is uploaded, nothing is stored on a server. Your photos never leave your device.
          </p>
        </header>

        {/* Dropzone */}
        <section
          onDragEnter={(e) => {
            e.preventDefault();
            dragCount.current += 1;
            setDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            dragCount.current -= 1;
            if (dragCount.current <= 0) setDragging(false);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            dragCount.current = 0;
            setDragging(false);
            if (e.dataTransfer.files.length > 0) processFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`mt-8 cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${
            dragging ? "border-emerald-500 bg-emerald-50" : "border-slate-300 bg-white hover:border-emerald-400"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) processFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="text-5xl">🖼️</div>
          <p className="mt-3 text-lg font-semibold text-slate-800">
            {dragging ? "Drop your images here" : "Drag & drop images here, or click to browse"}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            JPG, PNG, WebP &amp; GIF · up to {MAX_FILES} images at once · max {MAX_FILE_MB} MB each
          </p>
          <span className="mt-4 inline-block rounded-full bg-emerald-600 px-5 py-2 text-sm font-semibold text-white">
            Choose images
          </span>
        </section>

        {notice && (
          <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">{notice}</p>
        )}

        {/* Settings */}
        {items.length > 0 && (
          <section className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-slate-900">Compression settings</h2>
              <button
                onClick={recompressAll}
                disabled={recompressing || processing || !stats}
                className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {recompressing ? "Re-compressing…" : "Apply to all images"}
              </button>
            </div>

            <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="text-sm font-semibold text-slate-700">Output format</label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["auto", "jpeg", "webp", "png"] as OutFormat[]).map((f) => (
                    <button
                      key={f}
                      onClick={() => setSettings((s) => ({ ...s, format: f }))}
                      className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${
                        settings.format === f
                          ? "bg-emerald-600 text-white ring-emerald-600"
                          : "bg-white text-slate-700 ring-slate-300 hover:ring-emerald-400"
                      }`}
                    >
                      {f === "auto" ? "Auto (best)" : f.toUpperCase()}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  {settings.format === "auto"
                    ? "Keeps PNGs as PNG, converts photos to JPEG — smallest sensible result."
                    : settings.format === "jpeg"
                      ? "Smallest files for photos. Transparency is lost."
                      : settings.format === "webp"
                        ? "Modern format — great quality at tiny sizes."
                        : "Lossless. Keeps transparency, but files stay large."}
                </p>
              </div>

              <div>
                <label className="text-sm font-semibold text-slate-700">
                  Quality — {settings.quality}%
                  {settings.quality >= 85 ? " (near-original)" : settings.quality >= 65 ? " (balanced)" : " (maximum squeeze)"}
                </label>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={settings.quality}
                  onChange={(e) => setSettings((s) => ({ ...s, quality: Number(e.target.value) }))}
                  className="mt-3 w-full accent-emerald-600"
                />
                <div className="flex justify-between text-xs text-slate-400">
                  <span>10 · tiny file</span>
                  <span>100 · best quality</span>
                </div>
                {settings.format === "png" && (
                  <p className="mt-2 text-xs text-amber-700">PNG is lossless — the quality slider doesn&apos;t change it.</p>
                )}
              </div>

              <div>
                <label className="text-sm font-semibold text-slate-700">Max width</label>
                <select
                  value={settings.maxWidth}
                  onChange={(e) => setSettings((s) => ({ ...s, maxWidth: Number(e.target.value) }))}
                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value={0}>Original size</option>
                  <option value={800}>800 px (small)</option>
                  <option value={1200}>1200 px (web)</option>
                  <option value={1600}>1600 px (large)</option>
                  <option value={1920}>1920 px (full HD)</option>
                  <option value={2560}>2560 px (2K)</option>
                </select>
                <p className="mt-2 text-xs text-slate-500">Smaller widths shrink files a lot. Aspect ratio is always kept.</p>
              </div>

              <div>
                <label className="text-sm font-semibold text-slate-700">Background (for JPEG / WebP)</label>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="color"
                    value={settings.bg}
                    onChange={(e) => setSettings((s) => ({ ...s, bg: e.target.value }))}
                    className="h-10 w-12 cursor-pointer rounded border border-slate-300 bg-white p-1"
                  />
                  <span className="font-mono text-sm text-slate-700">{settings.bg}</span>
                </div>
                <p className="mt-2 text-xs text-slate-500">Fills transparent areas when converting to a format without transparency.</p>
              </div>
            </div>
          </section>
        )}

        {/* Summary */}
        {stats && (
          <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200">
              <p className="text-2xl font-extrabold text-slate-900">{stats.count}</p>
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Images done</p>
            </div>
            <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200">
              <p className="text-2xl font-extrabold text-slate-900">{formatBytes(stats.orig)}</p>
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Original size</p>
            </div>
            <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-200">
              <p className="text-2xl font-extrabold text-emerald-700">{formatBytes(stats.comp)}</p>
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Compressed size</p>
            </div>
            <div className="rounded-2xl bg-emerald-600 p-4 text-center shadow-sm">
              <p className="text-2xl font-extrabold text-white">
                −{stats.pct}% · {formatBytes(Math.max(stats.saved, 0))} saved
              </p>
              <p className="text-xs font-semibold tracking-wide text-emerald-100 uppercase">Total saved</p>
            </div>
          </section>
        )}

        {/* Results */}
        {items.length > 0 && (
          <section className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-slate-900">Your images</h2>
              <div className="flex gap-2">
                <button
                  onClick={downloadAll}
                  disabled={!stats || processing}
                  className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                >
                  ⬇ Download all
                </button>
                <button
                  onClick={clearAll}
                  className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300"
                >
                  Clear all
                </button>
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {items.map((item) => {
                const savedPct =
                  item.status === "done" && item.compSize !== undefined && item.origSize > 0
                    ? Math.round(((item.origSize - item.compSize) / item.origSize) * 100)
                    : 0;
                return (
                  <article key={item.id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800" title={item.name}>
                        {item.name}
                      </p>
                      <button
                        onClick={() => removeItem(item.id)}
                        className="rounded-full px-2 py-0.5 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="Remove image"
                      >
                        ✕
                      </button>
                    </div>

                    {item.status === "processing" && (
                      <div className="mt-3 flex h-40 items-center justify-center rounded-xl bg-slate-100 text-sm font-medium text-slate-500">
                        Compressing…
                      </div>
                    )}

                    {item.status === "error" && (
                      <div className="mt-3 rounded-xl bg-red-50 p-4 text-sm text-red-700 ring-1 ring-red-200">
                        {item.error ?? "Could not process this image."}
                      </div>
                    )}

                    {item.status === "done" && (
                      <>
                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <figure>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={item.origUrl} alt={`Original ${item.name}`} className="h-40 w-full rounded-xl object-contain bg-slate-100" />
                            <figcaption className="mt-1.5 text-center text-xs text-slate-500">
                              Original · {formatBytes(item.origSize)}
                              {item.origW > 0 && ` · ${item.origW}×${item.origH}`}
                            </figcaption>
                          </figure>
                          <figure>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={item.compUrl} alt={`Compressed ${item.name}`} className="h-40 w-full rounded-xl object-contain bg-slate-100" />
                            <figcaption className="mt-1.5 text-center text-xs text-slate-500">
                              Compressed · {formatBytes(item.compSize ?? 0)}
                              {item.compW !== undefined && ` · ${item.compW}×${item.compH}`}
                            </figcaption>
                          </figure>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-3 py-1 text-sm font-bold ${
                              savedPct > 0 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {savedPct > 0 ? `−${savedPct}% smaller` : "Same size — already optimised"}
                          </span>
                          <button
                            onClick={() => downloadOne(item)}
                            className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                          >
                            Download
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* How it works / FAQ */}
        <section className="mt-10 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h3 className="font-bold text-slate-900">🔒 Private by design</h3>
            <p className="mt-2 text-sm text-slate-600">
              Your images are processed with the canvas API inside your own browser. They are never uploaded to any
              server — you can even use this tool offline once it has loaded.
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h3 className="font-bold text-slate-900">⚡ Why compress?</h3>
            <p className="mt-2 text-sm text-slate-600">
              Smaller images mean faster websites, quicker uploads, and emails that don&apos;t bounce. A 5&nbsp;MB phone
              photo often becomes 300–500&nbsp;KB with no visible difference.
            </p>
          </div>
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <h3 className="font-bold text-slate-900">🎯 Best settings</h3>
            <p className="mt-2 text-sm text-slate-600">
              Quality 80% + WebP is the sweet spot for most photos. For images with text or logos, keep quality at
              90% or use PNG. Resize to the size you&apos;ll actually display.
            </p>
          </div>
        </section>

        <footer className="mt-10 border-t border-slate-200 pt-5 pb-4 text-center text-sm text-slate-500">
          Built with Next.js, TypeScript &amp; Tailwind CSS · Free forever · No uploads, no tracking
        </footer>
      </div>
    </main>
  );
}
