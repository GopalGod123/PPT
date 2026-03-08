# HTML to Video + PPTX Upload

Animated slides with TTS, HTML import, and **direct PPTX → Video export**.

## Features

- **Upload PPTX → MP4** — Upload a PowerPoint file, get video with slides + narration
- **Animations** — PowerPoint-style staggered effects
- **TTS per section** — Hover and click play on any block
- **Play All** — Auto-play all sections with animations + TTS
- **Import HTML** — Paste HTML → animated slides with TTS
- **Export as Video** — Record as WebM (convert to MP4 online)

## Run

### PPTX → Video (recommended)

**Terminal 1** — From project root (`D:\soumyasn`):
```bash
pip install flask flask-cors
python pptx_converter_api.py
```

**Terminal 2** — React app:
```bash
cd seo-slide-tts
npm install
npm run dev
```

Open http://localhost:5173 → **Upload PPTX → Video** → select .pptx → MP4 downloads.

*Requires: LibreOffice, FFmpeg, PyMuPDF*

### Without PPTX upload

```bash
cd seo-slide-tts
npm install
npm run dev
```

Open http://localhost:5173

## Export as Video

1. Click **Export as Video**
2. Share **this tab** and enable **"Share tab audio"**
3. Click Share — animations + TTS record automatically
4. Video downloads as WebM. Use [cloudconvert.com](https://cloudconvert.com/webm-to-mp4) for MP4.

## Import HTML

1. Click **Import HTML**
2. Paste your HTML (e.g. `<h1>Title</h1><p>Content...</p>`)
3. Click **Create Slides** — each heading/block becomes an animated section with TTS
4. Export as video when ready

## Build

```bash
npm run build
```

Output in `dist/` — deploy to any static host.
