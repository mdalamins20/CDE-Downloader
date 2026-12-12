"""
CDE Turbo v3.4 — Lean Professional Windows Setup Installer Builder
1. Builds ultra-fast ONEDIR app via PyInstaller (dist/CDE_App/CDE.exe — <1s instant startup!)
2. Generates branded Inno Setup wizard artwork from desktop_app/icons/logo.png
3. Packages Store-ready Extension ZIPs (Chrome Web Store + Free Edge Add-ons)
4. Compiles single-file Windows Installer: dist/CDE_Turbo_Setup_v<ver>.exe
5. Cleans up temporary build/ cache to keep project folder lightweight
"""
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
EXT_DIR = ROOT / "extension"
DIST_DIR = ROOT / "dist"
BUILD_DIR = ROOT / "build"
ASSETS_DIR = ROOT / "installer_assets"
ISS_FILE = ROOT / "CDE_Setup.iss"
SPEC_FILE = ROOT / "CDE_Downloader.spec"


def get_version() -> str:
    try:
        data = json.loads((EXT_DIR / "manifest.json").read_text(encoding="utf-8"))
        return str(data.get("version") or "3.4.0")
    except Exception:
        return "3.4.0"


def generate_wizard_artwork():
    """Generates 164x314 sidebar BMP and 55x55 small icon BMP in official CDE Logo Obsidian/Cyan/Gold theme."""
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    logo_path = ROOT / "desktop_app" / "icons" / "logo.png"
    if not logo_path.exists():
        logo_path = ROOT / "desktop_app" / "icons" / "icon128.png"

    def _round_mask(size_px: int, radius: int):
        mask = Image.new("L", (size_px, size_px), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size_px - 1, size_px - 1], radius=radius, fill=255)
        return mask

    # 1. Sidebar Wizard Image (164 x 314, 24-bit RGB BMP)
    w, h = 164, 314
    sidebar = Image.new("RGB", (w, h), (6, 11, 24))
    draw = ImageDraw.Draw(sidebar)

    for y in range(h):
        t = y / max(h - 1, 1)
        r = int(6 + 10 * t)
        g = int(14 + 14 * (1 - abs(t - 0.35)))
        b = int(38 + 26 * (1 - t))
        draw.line([(0, y), (w, y)], fill=(r, g, b))

    draw.rectangle([0, 0, w, 4], fill=(0, 212, 255))
    draw.rectangle([0, h - 4, w, h], fill=(255, 208, 0))
    draw.line([(w - 1, 0), (w - 1, h)], fill=(26, 56, 112))

    if logo_path.exists():
        logo = Image.open(logo_path).convert("RGBA").resize((96, 96), Image.Resampling.LANCZOS)
        bx0, by0, bx1, by1 = (w - 104) // 2, 42, (w + 104) // 2, 146
        draw.rounded_rectangle([bx0, by0, bx1, by1], radius=22, fill=(6, 11, 24), outline=(0, 212, 255), width=2)
        sidebar.paste(logo, ((w - 96) // 2, 46), _round_mask(96, 18))

    try:
        font_title = ImageFont.truetype("segoeuib.ttf", 19)
        font_sub = ImageFont.truetype("segoeuib.ttf", 11)
        font_small = ImageFont.truetype("segoeui.ttf", 10)
    except Exception:
        font_title = ImageFont.load_default()
        font_sub = font_title
        font_small = font_title

    draw.text((w // 2, 168), "CDE Turbo", fill=(0, 212, 255), anchor="mm", font=font_title)
    draw.text((w // 2, 190), "8x PARALLEL ENGINE", fill=(255, 208, 0), anchor="mm", font=font_sub)

    features = [
        "Instant <1s Launch",
        "YouTube HD & MP3",
        "FB / IG / TikTok",
        "8-Part Fast Resume",
    ]
    fy = 222
    for feat in features:
        draw.rounded_rectangle([14, fy - 10, w - 14, fy + 9], radius=5, fill=(14, 28, 60), outline=(30, 58, 110))
        draw.text((w // 2, fy), feat, fill=(226, 232, 240), anchor="mm", font=font_small)
        fy += 22

    sidebar.save(ASSETS_DIR / "wizard_sidebar.bmp", format="BMP")

    # 2. Small Top-Right Wizard Image (55 x 55, 24-bit RGB BMP)
    small = Image.new("RGB", (55, 55), (6, 11, 24))
    sdraw = ImageDraw.Draw(small)
    sdraw.rounded_rectangle([1, 1, 53, 53], radius=12, fill=(6, 11, 24), outline=(0, 212, 255), width=2)
    if logo_path.exists():
        slogo = Image.open(logo_path).convert("RGBA").resize((43, 43), Image.Resampling.LANCZOS)
        small.paste(slogo, (6, 6), _round_mask(43, 9))
    small.save(ASSETS_DIR / "wizard_small.bmp", format="BMP")
    print("[OK] Generated branded Inno Setup wizard graphics")


def build_store_packages(version: str):
    """Builds clean ZIP packages ready for Chrome Web Store & 100% Free Microsoft Edge Add-ons."""
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    targets = [
        DIST_DIR / f"CDE_Chrome_Web_Store_v{version}.zip",
        DIST_DIR / f"CDE_Edge_Addons_v{version}.zip",
    ]
    for zpath in targets:
        with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as zf:
            for root_dir, _, files in os.walk(EXT_DIR):
                for fname in files:
                    full = Path(root_dir) / fname
                    rel = full.relative_to(EXT_DIR)
                    zf.write(full, rel.as_posix())
        print(f"[OK] Packaged {zpath.name} ({zpath.stat().st_size} bytes)")


def find_iscc() -> str:
    candidates = [
        r"C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
        r"C:\Program Files\Inno Setup 6\ISCC.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"),
        shutil.which("ISCC") or "",
        shutil.which("iscc") or "",
    ]
    for c in candidates:
        if c and os.path.exists(c):
            return c
    return ""


GITHUB_REPO = "mdalamins20/CDE-Downloader"


def ensure_ffmpeg_binary():
    """Ensures desktop_app/ffmpeg.exe exists (auto-copies from imageio-ffmpeg on GitHub Actions CI!)."""
    target = ROOT / "desktop_app" / "ffmpeg.exe"
    if target.exists() and target.stat().st_size > 1_000_000:
        return
    try:
        import imageio_ffmpeg
        src = Path(imageio_ffmpeg.get_ffmpeg_exe())
        if src.exists():
            shutil.copy2(src, target)
            print(f"[OK] Prepared desktop_app/ffmpeg.exe from imageio-ffmpeg ({target.stat().st_size / (1024*1024):.1f} MB)")
    except Exception as exc:
        print(f"[WARN] Could not auto-prepare ffmpeg.exe: {exc}")


def write_version_manifest(version: str, changelog: str = ""):
    """Generates dist/version.json for zero-rate-limit GitHub Releases auto-update checks."""
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    manifest = {
        "version": version,
        "download_url": f"https://github.com/{GITHUB_REPO}/releases/download/v{version}/CDE_Turbo_Setup_v{version}.exe",
        "changelog": changelog or f"CDE Turbo v{version} — Latest speed optimizations, bug fixes & platform updates.",
        "mandatory": True,
    }
    vpath = DIST_DIR / "version.json"
    vpath.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[OK] Generated {vpath.name} for v{version}")


def ci_stamp_version_and_release_body(version: str, changelog: str):
    """Stamps exact YYYY.MM.DD version across project files and writes changelog/release body cleanly."""
    import re
    m = EXT_DIR / "manifest.json"
    d = json.loads(m.read_text(encoding="utf-8"))
    d["version"] = version
    m.write_text(json.dumps(d, indent=2) + "\n", encoding="utf-8")

    p = ROOT / "desktop_app" / "api" / "main.py"
    p.write_text(re.sub(r'APP_VERSION = "[^"]+"', f'APP_VERSION = "{version}"', p.read_text(encoding="utf-8")), encoding="utf-8")

    a = ROOT / "desktop_app" / "app.py"
    a.write_text(re.sub(r'EXPECTED_SERVER_VERSION = "[^"]+"', f'EXPECTED_SERVER_VERSION = "{version}"', a.read_text(encoding="utf-8")), encoding="utf-8")

    h = EXT_DIR / "popup.html"
    h.write_text(re.sub(r'<div class="badge">[^<]+</div>', f'<div class="badge">{version}</div>', h.read_text(encoding="utf-8")), encoding="utf-8")

    ISS_FILE.write_text(re.sub(r'#define MyAppVersion "[^"]+"', f'#define MyAppVersion "{version}"', ISS_FILE.read_text(encoding="utf-8")), encoding="utf-8")

    notes = (changelog or "• Latest improvements, performance optimizations, and bug fixes.").strip()
    (ROOT / "changelog_release.txt").write_text(notes, encoding="utf-8")
    body = (
        f"## ⚡ CDE Turbo v{version}\n"
        f"**Publisher:** Muhammad Al-amin & Muhammad Hasanat\n\n"
        f"### ✨ What's New\n"
        f"{notes}\n\n"
        f"### 📦 Downloads\n"
        f"- **`CDE_Turbo_Setup_v{version}.exe`** — Full Windows Installer (Instant <1s startup, bundled `CDE_Extension`, 12-Language Setup Guide, Silent System Tray & Mandatory Auto-Update).\n"
    )
    (ROOT / "release_body.md").write_text(body, encoding="utf-8")
    print(f"[OK] Stamped version v{version} & generated release_body.md")


def main():
    if "--ci-stamp" in sys.argv:
        ver = os.environ.get("CDE_RELEASE_VERSION", "").strip()
        notes = os.environ.get("CDE_CHANGELOG", "").strip()
        if not ver:
            print("[ERROR] CDE_RELEASE_VERSION env var is required for --ci-stamp")
            return 1
        ci_stamp_version_and_release_body(ver, notes)
        return 0

    version = get_version()
    rebuild_app = "--rebuild" in sys.argv
    keep_temp = "--keep-temp" in sys.argv
    require_installer = "--require-installer" in sys.argv
    changelog = os.environ.get("CDE_CHANGELOG", "").strip()
    changelog_file = os.environ.get("CDE_CHANGELOG_FILE", "").strip()
    if changelog_file and os.path.exists(changelog_file):
        changelog = Path(changelog_file).read_text(encoding="utf-8").strip()
    print(f"=== CDE Turbo v{version} Fast Setup Builder ===")

    ensure_ffmpeg_binary()

    onedir_exe = DIST_DIR / "CDE_App" / "CDE.exe"
    if rebuild_app or not onedir_exe.exists():
        venv_pyi = ROOT / "desktop_app" / "api" / "venv" / "Scripts" / "pyinstaller.exe"
        pyinstaller_exe = str(venv_pyi) if venv_pyi.exists() else (shutil.which("pyinstaller") or "pyinstaller")
        print("[1/4] Building ultra-fast ONEDIR app with PyInstaller...")
        r = subprocess.run([pyinstaller_exe, "--noconfirm", "--clean", str(SPEC_FILE)], cwd=str(ROOT))
        if r.returncode != 0:
            print(f"[ERROR] PyInstaller failed with code {r.returncode}")
            return r.returncode

    print("[2/4] Generating branded wizard artwork, Store ZIPs & version.json...")
    generate_wizard_artwork()
    build_store_packages(version)
    write_version_manifest(version, changelog)

    iscc = find_iscc()
    if not iscc:
        print("\n[ERROR] Inno Setup 6 (ISCC.exe) is not installed yet.")
        print("        Install via: winget install -e --id JRSoftware.InnoSetup")
        return 1 if require_installer else 0

    print("[3/4] Compiling single-file Windows Installer with Inno Setup 6...")
    res = subprocess.run([iscc, f"/DMyAppVersion={version}", str(ISS_FILE)], cwd=str(ROOT))
    if res.returncode != 0:
        print(f"[ERROR] Inno Setup compilation failed with code {res.returncode}")
        return res.returncode

    out_setup = DIST_DIR / f"CDE_Turbo_Setup_v{version}.exe"
    if not out_setup.exists() or out_setup.stat().st_size < 10 * 1024 * 1024:
        print(f"[ERROR] Expected installer missing or too small: {out_setup}")
        return 1

    size_mb = out_setup.stat().st_size / (1024 * 1024)
    print(f"[SUCCESS] Ready: {out_setup} ({size_mb:.1f} MB)")

    if not keep_temp:
        print("[4/4] Cleaning temporary build cache to keep project lightweight...")
        for junk in [BUILD_DIR, DIST_DIR / "CDE_App"]:
            if junk.exists():
                shutil.rmtree(junk, ignore_errors=True)
        print("[OK] Temporary build cache cleaned!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
