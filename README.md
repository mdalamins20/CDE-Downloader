# ⚡ CDE Turbo v3.4 — 8x Chrome Downloader Extension & Windows Manager

A fast, IDM-style universal media downloader combining a **Manifest V3 Browser Extension** (Chrome, Edge, Brave, Opera, Vivaldi) with a lightweight **Windows Desktop Engine** (FastAPI + yt-dlp + curl_cffi + FFmpeg + CustomTkinter).

---

## ✨ Key Features

- **⚡ True 8-Part Parallel Download Engine:** Splits large files into 8 simultaneous byte-range segments with live **Pause / Resume / Cancel** and real-time per-connection progress bars.
- **🎬 Universal Platform Support:**
  - **YouTube:** 8-thread HLS (`1080p` down to `144p` H.264/AAC MP4 + `MP3` Audio) with strict playing-video lock.
  - **Instagram:** Authenticated 3-tier resolver (`curl_cffi` + browser cookie sync) for **Photos, Carousels, and Reels**.
  - **Facebook:** Reels & Videos with strict permalink validation and thumbnail filtering.
  - **TikTok, Twitter/X, Reddit, Pinterest & Direct HTTP Files.**
- **🎨 Official CDE Cosmic Theme:** Deep Obsidian (`#060B18`), Frosted Navy (`#0F1C3A`), Electric Cyan (`#00D4FF`), Solar Gold (`#FFD000`), and Chrome Emerald (`#16C956`) across floating buttons, modals, extension popup, and desktop dashboard.
- **🚀 Instant Startup & Silent System Tray Mode:** Built in PyInstaller `--onedir` layout wrapped in **Inno Setup 6** — launches in `<1s` silently into the Windows System Tray (`--background`).
- **🌐 12-Language Post-Install Setup Guide:** Automatically extracts `CDE_Extension` right beside the Setup `.exe` and opens an offline guide supporting **বাংলা, English, हिन्दी, العربية, اردو, Español, Français, Português, Русский, Türkçe, Indonesia, 中文**.

---

## 📁 Project Structure

```text
CDE-Downloader-main/
├── desktop_app/
│   ├── app.py                 # CustomTkinter Desktop UI & System Tray Manager
│   ├── api/
│   │   ├── main.py            # FastAPI 8-Part Turbo Engine & Media Resolvers
│   │   └── requirements.txt   # Python dependencies
│   └── icons/                 # Branded logo & app icons
├── extension/
│   ├── manifest.json          # Chrome/Edge Manifest V3
│   ├── background.js          # Service worker, heartbeat & cookie sync
│   ├── content.js / .css      # Floating buttons, quality menu & 8-part modal
│   ├── popup.html / .js / .css# Extension popup UI
│   └── icons/
├── installer_assets/
│   ├── setup_guide.html       # 12-language interactive post-install guide
│   ├── wizard_sidebar.bmp     # Branded Inno Setup wizard banner
│   └── wizard_small.bmp       # Branded Inno Setup wizard icon
├── CDE_Downloader.spec        # PyInstaller ONEDIR build spec
├── CDE_Setup.iss              # Inno Setup 6 Windows Installer script
├── build_installer.py         # Automated build + Store ZIP + ISCC compiler
└── Build_CDE_Setup.bat        # 1-Click Windows Setup builder
```

---

## 🛠️ Setup & Build From Source (Windows)

### 1. Create Virtual Environment & Install Dependencies
```powershell
python -m venv desktop_app\api\venv
desktop_app\api\venv\Scripts\pip install -r desktop_app\api\requirements.txt
```

> **FFmpeg Note:** `desktop_app/ffmpeg.exe` is excluded from Git due to GitHub's 100 MB file limit. The app automatically falls back to `imageio-ffmpeg` (included in `requirements.txt`), or you can copy `ffmpeg.exe` into `desktop_app/ffmpeg.exe` before building the standalone Windows installer.

### 2. Run Locally (Development Mode)
```powershell
desktop_app\api\venv\Scripts\python.exe desktop_app\app.py
```

### 3. Build Production Windows Installer (`CDE_Turbo_Setup_v3.4.0.exe`)
Simply double-click **`Build_CDE_Setup.bat`** (auto-installs Inno Setup 6 via `winget` if missing) or run:
```powershell
desktop_app\api\venv\Scripts\python.exe build_installer.py --rebuild
```
Output installer will be generated in `dist/CDE_Turbo_Setup_v3.4.0.exe` (recommended for distribution via **GitHub Releases**).

---

## 👤 Publishers

**Muhammad Al-amin & Muhammad Hasanat**  
GitHub: [@mdalamins20](https://github.com/mdalamins20)
