# Image Compressor

Shrink JPG, PNG & WebP images up to 90% smaller — **without uploading them anywhere**. Everything runs in your browser, so your photos never leave your device.

**Live demo:** https://image-compressor-dilawars-projects-825d5766.vercel.app/

## Features

- **Drag & drop / browse** — up to 10 images at once (JPG, PNG, WebP, GIF), max 25 MB each
- **Quality slider (10–100%)** — from "maximum squeeze" to "near-original"
- **Output formats** — Auto (smartest choice), JPEG, WebP, or PNG
- **Resize** — cap the max width (800 / 1200 / 1600 / 1920 / 2560 px) while keeping the aspect ratio
- **Background colour picker** — fills transparent areas when converting to JPEG/WebP
- **Before / after comparison** — original vs compressed preview, sizes, dimensions and % saved per image
- **Total savings summary** — total original size, compressed size and bytes saved
- **Download one or all** — compressed files download with a `-compressed` suffix
- **Settings remembered** — your last format, quality, size and background are saved in localStorage
- **100% private** — canvas-based compression in the browser; no server, no uploads, no tracking

## Tech stack

- Next.js 14 (App Router) + React 18 + TypeScript
- Tailwind CSS
- Canvas API for compression (no libraries, no API keys, no backend)

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000

## Build

```bash
npm run build
npm start
```

## How it works

1. Drop images onto the page.
2. Pick a format, quality and max width — the images are re-compressed instantly.
3. Change any setting and hit **"Apply to all images"** to re-compress with the new settings.
4. Download individual images or all of them at once.

A 5 MB phone photo at 80% quality + WebP typically becomes 300–500 KB with no visible difference.
