import os
import sys

# Fix for PyInstaller --windowed mode where sys.stdout and sys.stderr are None
class NullWriter:
    def write(self, s): pass
    def flush(self): pass
    def isatty(self): return False

if sys.stdout is None:
    sys.stdout = NullWriter()
if sys.stderr is None:
    sys.stderr = NullWriter()

import threading
import time
import webbrowser
from PIL import Image
import pystray
import customtkinter as ctk
import urllib.request
import json
import re
from datetime import datetime

ctk.set_appearance_mode("Dark")
ctk.set_default_color_theme("blue")

# This forces PyInstaller to analyze and include main.py and ALL its dependencies
if False:
    from api import main

def get_resource_base():
    if getattr(sys, 'frozen', False):
        return getattr(sys, '_MEIPASS', os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))

# Optional Chrome Web Store 32-char Extension ID (once published to CWS, enables zero-click IDM-style auto-install!)
DEFAULT_CWS_EXTENSION_ID = ""

def get_permanent_app_dir() -> str:
    if os.name == 'nt':
        base = os.environ.get('LOCALAPPDATA') or os.path.expanduser('~')
        return os.path.join(base, "CDE_Downloader")
    return os.path.join(os.path.expanduser('~'), ".cde_downloader")

def get_cws_config_path() -> str:
    return os.path.join(get_permanent_app_dir(), "cws_config.json")

def load_cws_extension_id() -> str:
    cfg_path = get_cws_config_path()
    if os.path.exists(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                cid = str(json.load(f).get("cws_extension_id") or "").strip().lower()
                if len(cid) == 32 and cid.isalpha():
                    return cid
        except Exception:
            pass
    return DEFAULT_CWS_EXTENSION_ID

def register_cws_extension_in_registry(cws_id: str) -> bool:
    """
    Official Google Chrome / Microsoft Edge External Extension Registry method (same official mechanism as IDM).
    Requires a 32-character Chrome Web Store Extension ID.
    """
    if os.name != 'nt' or not cws_id or len(cws_id) != 32 or not cws_id.isalpha():
        return False
    try:
        import winreg
        cws_update_url = "https://clients2.google.com/service/update2/crx"
        reg_paths = [
            rf"Software\Google\Chrome\Extensions\{cws_id}",
            rf"Software\Microsoft\Edge\Extensions\{cws_id}",
            rf"Software\BraveSoftware\Brave-Browser\Extensions\{cws_id}",
        ]
        for rp in reg_paths:
            try:
                key = winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, rp, 0, winreg.KEY_SET_VALUE)
                winreg.SetValueEx(key, "update_url", 0, winreg.REG_SZ, cws_update_url)
                winreg.CloseKey(key)
            except Exception:
                pass
        return True
    except Exception:
        return False

def ensure_permanent_extension() -> str:
    """
    Extracts/syncs the bundled Chrome extension into a PERMANENT folder (%LOCALAPPDATA%\\CDE_Downloader\\extension)
    so it NEVER vanishes when PyInstaller's temp folder closes and auto-updates on every new CDE.exe install!
    """
    import shutil
    perm_root = get_permanent_app_dir()
    perm_ext = os.path.join(perm_root, "extension")
    os.makedirs(perm_root, exist_ok=True)

    # Find bundled extension source
    candidates = []
    if getattr(sys, 'frozen', False):
        exe_dir = os.path.dirname(sys.executable)
        candidates.append(os.path.join(exe_dir, "CDE_Extension"))
        candidates.append(os.path.join(exe_dir, "extension"))
        meipass = getattr(sys, '_MEIPASS', '')
        if meipass:
            candidates.append(os.path.join(meipass, "extension"))
    else:
        candidates.append(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "extension"))
        candidates.append(os.path.join(os.path.abspath("."), "extension"))

    src_ext = next((c for c in candidates if os.path.exists(os.path.join(c, "manifest.json"))), None)
    if src_ext:
        try:
            if os.path.abspath(src_ext) != os.path.abspath(perm_ext):
                shutil.copytree(src_ext, perm_ext, dirs_exist_ok=True)
        except Exception as e:
            print("Permanent extension sync notice:", e)

    # Also check if Inno Setup placed CDE_Extension next to the Setup EXE
    saved_path_file = os.path.join(perm_root, "ext_location.txt")
    if os.path.exists(saved_path_file):
        try:
            ext_loc = open(saved_path_file, "r", encoding="utf-8").read().strip()
            if ext_loc and os.path.exists(os.path.join(ext_loc, "manifest.json")):
                return ext_loc
        except Exception:
            pass

    # If a Chrome Web Store ID is configured, automatically register official Chrome/Edge External Extension keys!
    cws_id = load_cws_extension_id()
    if cws_id:
        register_cws_extension_in_registry(cws_id)

    return perm_ext if os.path.exists(os.path.join(perm_ext, "manifest.json")) else (src_ext or perm_ext)

def is_extension_installed_in_chrome() -> bool:
    """Read-only check across Chrome/Edge/Brave profiles to see if CDE Extension is installed."""
    try:
        import glob as _glob
        browser_roots = [
            os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\User Data"),
            os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Edge\User Data"),
            os.path.expandvars(r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\User Data"),
        ]
        for root in browser_roots:
            if not os.path.exists(root):
                continue
            for pref_name in ("Preferences", "Secure Preferences"):
                for pref_path in _glob.glob(os.path.join(root, "*", pref_name)):
                    try:
                        with open(pref_path, "r", encoding="utf-8", errors="ignore") as f:
                            data = json.load(f)
                        ext_settings = ((data.get("extensions") or {}).get("settings")) or {}
                        for _, ext_obj in ext_settings.items():
                            if not isinstance(ext_obj, dict):
                                continue
                            manifest = ext_obj.get("manifest") or {}
                            name = str(manifest.get("name") or "")
                            path_str = str(ext_obj.get("path") or "")
                            if "Chrome Downloader Extension" in name or "CDE_Downloader" in path_str:
                                return True
                    except Exception:
                        continue
    except Exception:
        pass
    return False

EXPECTED_SERVER_VERSION = "2026.12.12"
GITHUB_REPO = "mdalamins20/CDE-Downloader"
UPDATE_MANIFEST_URL = f"https://github.com/{GITHUB_REPO}/releases/latest/download/version.json"
GITHUB_API_LATEST_URL = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"

def _parse_version_tuple(ver_str: str):
    """Supports both semver (3.5.0) and date-based versions (2026.12.12 or 2026.12.12.1)."""
    cleaned = re.sub(r'^[^0-9]*', '', str(ver_str or '').strip())
    nums = [int(x) for x in re.findall(r'\d+', cleaned)[:4]]
    while len(nums) < 4:
        nums.append(0)
    return tuple(nums)

def fetch_latest_github_release():
    """Checks GitHub Releases (version.json primary + GitHub API fallback) for a newer version."""
    headers = {"User-Agent": f"CDE-Turbo-Updater/{EXPECTED_SERVER_VERSION}", "Accept": "application/json"}
    # 1. Primary: Direct release asset version.json (no API rate limit!)
    try:
        req = urllib.request.Request(UPDATE_MANIFEST_URL, headers=headers)
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            remote_ver = str(data.get("version") or "").lstrip("vV").strip()
            dl_url = str(data.get("download_url") or "").strip()
            if remote_ver and dl_url.startswith("http") and _parse_version_tuple(remote_ver) > _parse_version_tuple(EXPECTED_SERVER_VERSION):
                return {
                    "version": remote_ver,
                    "download_url": dl_url,
                    "changelog": str(data.get("changelog") or "Performance improvements, bug fixes, and latest platform support."),
                    "mandatory": bool(data.get("mandatory", True))
                }
    except Exception:
        pass

    # 2. Fallback: GitHub Releases Latest API
    try:
        req2 = urllib.request.Request(GITHUB_API_LATEST_URL, headers=headers)
        with urllib.request.urlopen(req2, timeout=8) as resp2:
            rel = json.loads(resp2.read().decode("utf-8", errors="ignore"))
            remote_ver = str(rel.get("tag_name") or "").lstrip("vV").strip()
            if not remote_ver or _parse_version_tuple(remote_ver) <= _parse_version_tuple(EXPECTED_SERVER_VERSION):
                return None
            assets = rel.get("assets") or []
            dl_url = ""
            for a in assets:
                aname = str(a.get("name") or "").lower()
                if aname.endswith(".exe") and "setup" in aname:
                    dl_url = str(a.get("browser_download_url") or "")
                    break
            if not dl_url:
                for a in assets:
                    if str(a.get("name") or "").lower().endswith(".exe"):
                        dl_url = str(a.get("browser_download_url") or "")
                        break
            if dl_url.startswith("http"):
                return {
                    "version": remote_ver,
                    "download_url": dl_url,
                    "changelog": str(rel.get("body") or "New update available from GitHub Releases."),
                    "mandatory": True
                }
    except Exception:
        pass
    return None

# Official CDE Logo Brand Theme Palette (60-30-10 Rule)
THEME = {
    "bg_obsidian": "#060B18",     # 60% Primary deep cosmic canvas
    "bg_sidebar": "#0A1226",      # Sidebar midnight panel
    "bg_card": "#0F1C3A",         # 30% Elevated frosted navy card
    "bg_card_alt": "#132347",     # Subtle interactive surface
    "bg_input": "#070F22",        # Deep input background
    "border": "#1E3A6E",          # Crisp cyan-tinted border
    "border_gold": "#FFD000",     # Solar gold logo highlight
    "cyan": "#00D4FF",            # Electric cyan neon (left logo glow)
    "blue": "#0077FF",            # Primary action blue
    "blue_hover": "#0095FF",      # Hover bright blue
    "gold": "#FFD000",            # Solar gold (turbo swoosh / pill)
    "gold_hover": "#E6B800",      # Hover gold
    "emerald": "#16C956",         # Chrome emerald (active / start)
    "emerald_hover": "#12A847",   # Hover emerald
    "crimson": "#FF3B30",         # Chrome red (cancel / danger)
    "crimson_bg": "#2B1218",      # Subtle dark red button bg
    "text": "#F8FAFC",            # High-contrast primary text
    "text_muted": "#94A3B8",      # Secondary readable slate
}

def run_fastapi_server():
    try:
        import urllib.request
        # Check if an up-to-date server is already running on port 8000; if older/stale, shut it down cleanly!
        try:
            with urllib.request.urlopen("http://127.0.0.1:8000/api/status", timeout=0.8) as st_resp:
                st_data = json.loads(st_resp.read().decode("utf-8", errors="ignore"))
                if st_data.get("version") == EXPECTED_SERVER_VERSION:
                    print(f"Server v{EXPECTED_SERVER_VERSION} already running on port 8000.")
                    return
                # Older server detected: request graceful shutdown so new server takes port 8000!
                try:
                    sd_req = urllib.request.Request(
                        "http://127.0.0.1:8000/api/shutdown",
                        data=b"{}",
                        headers={"X-Extension-Key": "HD-SECURE-KEY-2026"},
                        method="POST"
                    )
                    urllib.request.urlopen(sd_req, timeout=1.0)
                except Exception:
                    pass
                time.sleep(1.0)
        except Exception:
            pass

        base_dir = get_resource_base()
        if base_dir not in sys.path:
            sys.path.insert(0, base_dir)
        api_dir = os.path.join(base_dir, 'api')
        if api_dir not in sys.path:
            sys.path.insert(0, api_dir)

        import uvicorn
        from api import main
        # log_config=None completely avoids uvicorn's default color formatter checking isatty
        uvicorn.run(main.app, host="127.0.0.1", port=8000, log_config=None, log_level="warning")
    except Exception as e:
        import traceback
        import tempfile
        error_file = os.path.join(tempfile.gettempdir(), 'cde_server_startup_error.txt')
        with open(error_file, 'w') as f:
            f.write(traceback.format_exc())
        print(f"Server error: {e}")

class HDVideoDownloaderApp(ctk.CTk):
    def __init__(self, start_hidden: bool = False):
        super().__init__()
        self.start_hidden = start_hidden
        self.tray_icon = None
        if self.start_hidden:
            # Start 100% silently in the background system tray with ZERO window flash!
            self.withdraw()
        self.title(f"CDE Turbo v{EXPECTED_SERVER_VERSION} — 8x Chrome Downloader Extension")
        self.geometry("880x560")
        self.resizable(False, False)
        self.configure(fg_color=THEME["bg_obsidian"])
        
        try:
            base_dir = get_resource_base()
            self.icon_path = os.path.join(base_dir, "icons", "icon128.png")
            ico_file = os.path.join(base_dir, "icons", "app_icon.ico")
            if not os.path.exists(self.icon_path):
                self.icon_path = os.path.join(os.path.dirname(sys.executable), "icons", "icon128.png")
                ico_file = os.path.join(os.path.dirname(sys.executable), "icons", "app_icon.ico")
            if os.path.exists(self.icon_path):
                from PIL import ImageTk
                tk_img = ImageTk.PhotoImage(Image.open(self.icon_path))
                self.iconphoto(True, tk_img)
            if os.name == 'nt' and os.path.exists(ico_file):
                self.iconbitmap(ico_file)
        except Exception as e:
            print("Icon load error:", e)
        
        self.protocol("WM_DELETE_WINDOW", self.hide_window)
        
        self.current_history_count = -1
        self.is_connected = False
        self.all_history = []
        self.current_filter = "all"
        self.filter_btns = {}
        self.auto_setup_prompted = False
        self.update_locked = False
        self.update_screen_frame = None

        # Immediately extract/update extension to permanent %LOCALAPPDATA%\CDE_Downloader\extension
        self.permanent_ext_path = ensure_permanent_extension()
        
        self.setup_ui()
        
        self.server_thread = threading.Thread(target=run_fastapi_server, daemon=True)
        self.server_thread.start()
        
        self.check_status_and_history()
        # Keep system tray icon always active so app can run silently in background
        self.ensure_tray_icon()
        if self.start_hidden:
            self.withdraw()
        # Automatic GitHub Release Mandatory Update Check (on startup + every 30 min)
        self.after(2500, self.check_for_github_update)

    def setup_ui(self):
        # Sidebar (Midnight Obsidian + Subtle Electric Cyan Divider)
        self.sidebar = ctk.CTkFrame(
            self, width=220, corner_radius=0,
            fg_color=THEME["bg_sidebar"],
            border_width=1, border_color="#13254A"
        )
        self.sidebar.pack(side="left", fill="y")
        self.sidebar.pack_propagate(False)
        
        # Logo Hero Area
        logo_frame = ctk.CTkFrame(self.sidebar, fg_color="transparent")
        logo_frame.pack(pady=(20, 18), fill="x")
        
        try:
            base_dir = get_resource_base()
            logo_img_path = os.path.join(base_dir, "icons", "icon128.png")
            if not os.path.exists(logo_img_path):
                logo_img_path = os.path.join(base_dir, "icons", "icon48.png")
            if not os.path.exists(logo_img_path):
                logo_img_path = os.path.join(os.path.dirname(sys.executable), "icons", "icon128.png")
            if os.path.exists(logo_img_path):
                pil_logo = Image.open(logo_img_path)
                self.ctk_sidebar_logo = ctk.CTkImage(light_image=pil_logo, dark_image=pil_logo, size=(62, 62))
                logo_ring = ctk.CTkFrame(
                    logo_frame, fg_color=THEME["bg_card"],
                    border_width=2, border_color=THEME["cyan"],
                    corner_radius=16, width=72, height=72
                )
                logo_ring.pack(pady=(0, 8))
                logo_ring.pack_propagate(False)
                self.logo_icon_lbl = ctk.CTkLabel(logo_ring, image=self.ctk_sidebar_logo, text="")
                self.logo_icon_lbl.pack(expand=True)
        except Exception:
            pass

        self.logo_label = ctk.CTkLabel(
            logo_frame, text="⚡ CDE Turbo",
            font=ctk.CTkFont(size=21, weight="bold"),
            text_color=THEME["cyan"]
        )
        self.logo_label.pack()
        self.sub_logo = ctk.CTkLabel(
            logo_frame, text="8x Turbo Download Manager",
            font=ctk.CTkFont(size=11, weight="bold"),
            text_color=THEME["gold"]
        )
        self.sub_logo.pack(pady=(2, 6))

        # Version Pill Badge
        ver_pill = ctk.CTkLabel(
            logo_frame, text=f"  v{EXPECTED_SERVER_VERSION}  ",
            font=ctk.CTkFont(size=10, weight="bold"),
            fg_color=THEME["bg_card"], text_color=THEME["cyan"],
            corner_radius=10
        )
        ver_pill.pack()

        # Divider
        ctk.CTkFrame(self.sidebar, height=1, fg_color="#172D5A").pack(fill="x", padx=18, pady=(0, 14))

        # Nav Buttons
        self.btn_dashboard = ctk.CTkButton(
            self.sidebar, text="📊  Dashboard", anchor="w",
            fg_color=THEME["blue"], hover_color=THEME["blue_hover"], text_color="white",
            corner_radius=10, font=ctk.CTkFont(size=14, weight="bold"), height=40,
            command=self.show_dashboard
        )
        self.btn_dashboard.pack(pady=4, padx=16, fill="x")
        
        self.btn_history = ctk.CTkButton(
            self.sidebar, text="📁  History", anchor="w",
            fg_color="transparent", text_color=THEME["text_muted"], hover_color=THEME["bg_card"],
            corner_radius=10, font=ctk.CTkFont(size=14, weight="bold"), height=40,
            command=self.show_history
        )
        self.btn_history.pack(pady=4, padx=16, fill="x")

        # IDM-Style Add URL primary CTA
        self.btn_add_url = ctk.CTkButton(
            self.sidebar, text="⬇  Add URL (8x)", anchor="w",
            fg_color=THEME["emerald"], hover_color=THEME["emerald_hover"], text_color="#04150A",
            corner_radius=10, font=ctk.CTkFont(size=14, weight="bold"), height=40,
            command=self.open_add_download_dialog
        )
        self.btn_add_url.pack(pady=(16, 6), padx=16, fill="x")

        # Chrome Extension Integration button (Logo Gold Accent)
        self.btn_chrome_ext = ctk.CTkButton(
            self.sidebar, text="🔌  Add to Chrome", anchor="w",
            fg_color=THEME["bg_card"], hover_color=THEME["bg_card_alt"],
            border_width=1, border_color=THEME["gold"],
            text_color=THEME["gold"], corner_radius=10,
            font=ctk.CTkFont(size=13, weight="bold"), height=38,
            command=self.install_extension
        )
        self.btn_chrome_ext.pack(pady=(4, 8), padx=16, fill="x")

        # Bottom Engine Badge
        footer_badge = ctk.CTkFrame(
            self.sidebar, fg_color=THEME["bg_card"],
            border_width=1, border_color="#1A3366", corner_radius=10
        )
        footer_badge.pack(side="bottom", fill="x", padx=16, pady=16)
        ctk.CTkLabel(
            footer_badge, text="⚡ 8-Part Parallel Engine",
            font=ctk.CTkFont(size=11, weight="bold"), text_color=THEME["cyan"]
        ).pack(pady=(7, 1))
        ctk.CTkLabel(
            footer_badge, text="YouTube • FB • IG • TikTok",
            font=ctk.CTkFont(size=10), text_color=THEME["text_muted"]
        ).pack(pady=(0, 7))

        # Main Container
        self.main_container = ctk.CTkFrame(self, fg_color=THEME["bg_obsidian"], corner_radius=0)
        self.main_container.pack(side="right", fill="both", expand=True)
        
        self.build_dashboard_frame()
        self.build_history_frame()
        
        self.show_dashboard()

    def build_dashboard_frame(self):
        self.dashboard_frame = ctk.CTkFrame(self.main_container, fg_color="transparent")
        
        # Header Row
        hdr_row = ctk.CTkFrame(self.dashboard_frame, fg_color="transparent")
        hdr_row.pack(fill="x", pady=(8, 18))
        ctk.CTkLabel(
            hdr_row, text="Dashboard Overview",
            font=ctk.CTkFont(size=26, weight="bold"), text_color=THEME["text"]
        ).pack(side="left")
        ctk.CTkLabel(
            hdr_row, text="  ⚡ CDE TURBO ENGINE  ",
            font=ctk.CTkFont(size=11, weight="bold"),
            fg_color=THEME["gold"], text_color="#060B18", corner_radius=8
        ).pack(side="right", pady=6)
        
        # Status Hero Card
        self.status_card = ctk.CTkFrame(
            self.dashboard_frame, fg_color=THEME["bg_card"],
            border_width=1.5, border_color=THEME["border"], corner_radius=16
        )
        self.status_card.pack(fill="x", pady=(4, 16), ipady=18)
        
        self.status_label = ctk.CTkLabel(
            self.status_card, text="Checking connection...",
            font=ctk.CTkFont(size=20, weight="bold"), text_color=THEME["cyan"]
        )
        self.status_label.pack(pady=(12, 6))
        
        self.info_text = ctk.CTkLabel(
            self.status_card, text="", text_color=THEME["text_muted"],
            font=ctk.CTkFont(size=13)
        )
        self.info_text.pack(pady=(0, 6))
        
        self.install_ext_btn = ctk.CTkButton(
            self.status_card, text="🔌 Chrome Extension Setup",
            font=ctk.CTkFont(size=13, weight="bold"),
            fg_color=THEME["blue"], hover_color=THEME["blue_hover"],
            corner_radius=10, height=40, command=self.install_extension
        )
        
        # 3-Column Logo-Themed KPI Stats Grid
        self.stats_card = ctk.CTkFrame(self.dashboard_frame, fg_color="transparent")
        self.stats_card.pack(fill="x", pady=(4, 16))
        
        self.stat_box1 = ctk.CTkFrame(
            self.stats_card, fg_color=THEME["bg_card"],
            border_width=1, border_color=THEME["border"], corner_radius=14, height=112
        )
        self.stat_box1.pack(side="left", padx=(0, 8), expand=True, fill="both")
        self.stat_box1.pack_propagate(False)
        ctk.CTkLabel(self.stat_box1, text="TOTAL DOWNLOADS", text_color=THEME["text_muted"], font=ctk.CTkFont(size=11, weight="bold")).pack(pady=(18, 2))
        self.val_total = ctk.CTkLabel(self.stat_box1, text="0", font=ctk.CTkFont(size=32, weight="bold"), text_color=THEME["cyan"])
        self.val_total.pack(pady=4)

        self.stat_box_turbo = ctk.CTkFrame(
            self.stats_card, fg_color=THEME["bg_card"],
            border_width=1, border_color="#6B5600", corner_radius=14, height=112
        )
        self.stat_box_turbo.pack(side="left", padx=8, expand=True, fill="both")
        self.stat_box_turbo.pack_propagate(False)
        ctk.CTkLabel(self.stat_box_turbo, text="TURBO MODE", text_color=THEME["text_muted"], font=ctk.CTkFont(size=11, weight="bold")).pack(pady=(18, 2))
        ctk.CTkLabel(self.stat_box_turbo, text="8x Parallel", font=ctk.CTkFont(size=24, weight="bold"), text_color=THEME["gold"]).pack(pady=8)
        
        self.stat_box2 = ctk.CTkFrame(
            self.stats_card, fg_color=THEME["bg_card"],
            border_width=1, border_color="#145A32", corner_radius=14, height=112
        )
        self.stat_box2.pack(side="right", padx=(8, 0), expand=True, fill="both")
        self.stat_box2.pack_propagate(False)
        ctk.CTkLabel(self.stat_box2, text="SERVER PORT", text_color=THEME["text_muted"], font=ctk.CTkFont(size=11, weight="bold")).pack(pady=(18, 2))
        ctk.CTkLabel(self.stat_box2, text="8000", font=ctk.CTkFont(size=32, weight="bold"), text_color=THEME["emerald"]).pack(pady=4)

        # Quick Action Strip
        quick_card = ctk.CTkFrame(
            self.dashboard_frame, fg_color=THEME["bg_card"],
            border_width=1, border_color="#172F60", corner_radius=14
        )
        quick_card.pack(fill="x", pady=(4, 0), ipady=10)
        ctk.CTkLabel(
            quick_card, text="Quick Actions",
            font=ctk.CTkFont(size=13, weight="bold"), text_color=THEME["text"]
        ).pack(anchor="w", padx=18, pady=(8, 8))
        q_row = ctk.CTkFrame(quick_card, fg_color="transparent")
        q_row.pack(fill="x", padx=18, pady=(0, 8))
        ctk.CTkButton(
            q_row, text="⬇ Paste & Download URL", height=38, corner_radius=10,
            fg_color=THEME["blue"], hover_color=THEME["blue_hover"],
            font=ctk.CTkFont(size=13, weight="bold"), command=self.open_add_download_dialog
        ).pack(side="left", expand=True, fill="x", padx=(0, 8))
        ctk.CTkButton(
            q_row, text="📁 View Downloads History", height=38, corner_radius=10,
            fg_color=THEME["bg_card_alt"], hover_color="#1A3264",
            border_width=1, border_color=THEME["border"],
            font=ctk.CTkFont(size=13, weight="bold"), command=self.show_history
        ).pack(side="right", expand=True, fill="x", padx=(8, 0))

    def build_history_frame(self):
        self.history_frame = ctk.CTkFrame(self.main_container, fg_color="transparent")
        
        header_row = ctk.CTkFrame(self.history_frame, fg_color="transparent")
        header_row.pack(fill="x", pady=(8, 12))
        
        header = ctk.CTkLabel(header_row, text="Downloads History", font=ctk.CTkFont(size=24, weight="bold"), text_color=THEME["text"])
        header.pack(side="left")
        
        clear_btn = ctk.CTkButton(
            header_row, text="🗑 Clear All", width=86, height=32, corner_radius=8,
            fg_color=THEME["crimson_bg"], hover_color=THEME["crimson"],
            border_width=1, border_color="#6E1E24", text_color="#FCA5A5",
            font=ctk.CTkFont(size=11, weight="bold"), command=self.clear_all_history
        )
        clear_btn.pack(side="right")

        # Category Filter Tabs (CDE Logo Theme)
        filter_row = ctk.CTkFrame(self.history_frame, fg_color="transparent")
        filter_row.pack(fill="x", pady=(0, 12))

        self.filter_btns = {}
        for cat, label in [("all", "All"), ("video", "🎬 Videos"), ("audio", "🎵 Audio"), ("image", "🖼 Images")]:
            btn = ctk.CTkButton(
                filter_row,
                text=label,
                width=86,
                height=32,
                corner_radius=8,
                fg_color=THEME["blue"] if cat == "all" else THEME["bg_card"],
                hover_color=THEME["blue_hover"],
                border_width=1,
                border_color=THEME["cyan"] if cat == "all" else THEME["border"],
                font=ctk.CTkFont(size=11, weight="bold"),
                command=lambda c=cat: self.set_history_filter(c)
            )
            btn.pack(side="left", padx=(0, 6))
            self.filter_btns[cat] = btn
        
        self.history_scroll = ctk.CTkScrollableFrame(self.history_frame, fg_color="transparent")
        self.history_scroll.pack(fill="both", expand=True)

    def set_history_filter(self, cat):
        self.current_filter = cat
        for c, btn in self.filter_btns.items():
            btn.configure(
                fg_color=THEME["blue"] if c == cat else THEME["bg_card"],
                border_color=THEME["cyan"] if c == cat else THEME["border"]
            )
        self.render_filtered_history()

    def clear_all_history(self):
        self.all_history = []
        self.update_history_ui([])
        def _sync():
            try:
                data = json.dumps({"history": []}).encode()
                req = urllib.request.Request("http://127.0.0.1:8000/api/sync-history", data=data,
                                             headers={"Content-Type": "application/json", "X-Extension-Key": "HD-SECURE-KEY-2026"})
                urllib.request.urlopen(req, timeout=1.5)
            except Exception:
                pass
        threading.Thread(target=_sync, daemon=True).start()

    def delete_history_item(self, item):
        self.all_history = [x for x in self.all_history if x.get("filename") != item.get("filename")]
        self.update_history_ui(self.all_history)
        def _sync():
            try:
                data = json.dumps({"history": self.all_history}).encode()
                req = urllib.request.Request("http://127.0.0.1:8000/api/sync-history", data=data,
                                             headers={"Content-Type": "application/json", "X-Extension-Key": "HD-SECURE-KEY-2026"})
                urllib.request.urlopen(req, timeout=1.5)
            except Exception:
                pass
        threading.Thread(target=_sync, daemon=True).start()

    def update_history_ui(self, history):
        self.all_history = history
        self.val_total.configure(text=str(len(history)))
        self.render_filtered_history()

    def render_filtered_history(self):
        for widget in self.history_scroll.winfo_children():
            widget.destroy()

        cat = self.current_filter
        filtered = self.all_history if cat == "all" else [x for x in self.all_history if x.get("type", "video") == cat]

        if not filtered:
            msg = "No downloads yet." if cat == "all" else f"No {cat} downloads found."
            lbl = ctk.CTkLabel(self.history_scroll, text=msg, text_color="gray", font=ctk.CTkFont(size=15))
            lbl.pack(pady=40)
            return

        for item in filtered:
            card = ctk.CTkFrame(
                self.history_scroll, fg_color=THEME["bg_card"],
                border_width=1, border_color="#1A3366", corner_radius=12
            )
            card.pack(fill="x", pady=5, padx=4, ipady=6)
            
            # File Type Icon
            itype = item.get("type", "video")
            if itype == "audio":
                icon_text = "🎵"
                icon_color = THEME["gold"]
            elif itype == "video":
                icon_text = "🎬"
                icon_color = THEME["cyan"]
            else:
                icon_text = "🖼"
                icon_color = THEME["emerald"]
            
            icon_lbl = ctk.CTkLabel(card, text=icon_text, font=ctk.CTkFont(size=22), text_color=icon_color)
            icon_lbl.pack(side="left", padx=12)
            
            # Details
            details_frame = ctk.CTkFrame(card, fg_color="transparent")
            details_frame.pack(side="left", fill="x", expand=True)
            
            fname = item.get("filename", "Unknown")
            if len(fname) > 36: fname = fname[:33] + "..."
            
            ctk.CTkLabel(details_frame, text=fname, font=ctk.CTkFont(size=13, weight="bold"), text_color=THEME["text"], anchor="w").pack(fill="x")
            
            ts = item.get("timestamp", 0)
            date_str = datetime.fromtimestamp(ts/1000).strftime('%b %d, %Y - %I:%M %p') if ts else "Unknown Date"
            src = item.get("url", "")
            src_domain = src.split("/")[2] if src.startswith("http") and len(src.split("/")) > 2 else src
            folder_name = item.get("folder", "PhotoDownloads")
            sub_text = f"{itype.capitalize()} • {date_str} • {src_domain}"
            ctk.CTkLabel(details_frame, text=sub_text, font=ctk.CTkFont(size=11), text_color=THEME["text_muted"], anchor="w").pack(fill="x")
            
            folder_text = f"📁 {folder_name}" if os.path.isabs(folder_name) or (len(folder_name) >= 2 and folder_name[1] == ':') else f"📁 Downloads/{folder_name}"
            ctk.CTkLabel(details_frame, text=folder_text, font=ctk.CTkFont(size=10), text_color=THEME["cyan"], anchor="w").pack(fill="x")

            # Actions
            actions_frame = ctk.CTkFrame(card, fg_color="transparent")
            actions_frame.pack(side="right", padx=10)

            play_text = "▶ Play" if itype != "image" else "🖼 View"
            play_btn = ctk.CTkButton(
                actions_frame, 
                text=play_text, 
                width=68, 
                height=30,
                corner_radius=8,
                font=ctk.CTkFont(size=11, weight="bold"),
                fg_color=THEME["emerald"] if itype == "video" else THEME["blue"],
                hover_color=THEME["emerald_hover"] if itype == "video" else THEME["blue_hover"],
                text_color="#04150A" if itype == "video" else "white",
                command=lambda it=item: self.play_media(it)
            )
            play_btn.pack(side="left", padx=3)

            folder_btn = ctk.CTkButton(
                actions_frame, 
                text="📁 Folder", 
                width=72, 
                height=30,
                corner_radius=8,
                font=ctk.CTkFont(size=11, weight="bold"),
                fg_color=THEME["bg_card_alt"], 
                hover_color="#1D3870",
                border_width=1,
                border_color=THEME["border"],
                command=lambda it=item: self.open_folder(it)
            )
            folder_btn.pack(side="left", padx=3)

            del_btn = ctk.CTkButton(
                actions_frame, 
                text="✕", 
                width=30, 
                height=30,
                corner_radius=8,
                font=ctk.CTkFont(size=11, weight="bold"),
                fg_color=THEME["crimson_bg"], 
                hover_color=THEME["crimson"],
                command=lambda it=item: self.delete_history_item(it)
            )
            del_btn.pack(side="left", padx=3)

    def open_add_download_dialog(self):
        dialog = ctk.CTkToplevel(self)
        dialog.title("⬇ Add URL — CDE 8x Turbo Downloader")
        dialog.geometry("580x500")
        dialog.resizable(False, False)
        dialog.configure(fg_color=THEME["bg_obsidian"])
        dialog.transient(self)

        ctk.CTkLabel(dialog, text="⚡ Download Video / Audio / Photo (8x Turbo)", font=ctk.CTkFont(size=18, weight="bold"), text_color=THEME["cyan"]).pack(pady=(18, 10))

        ctk.CTkLabel(dialog, text="Media URL or Web Page Address:", font=ctk.CTkFont(size=12, weight="bold"), text_color=THEME["text"], anchor="w").pack(fill="x", padx=30, pady=(4, 4))
        url_entry = ctk.CTkEntry(dialog, fg_color=THEME["bg_input"], border_color=THEME["border"], height=36, placeholder_text="Paste YouTube, Facebook, Instagram, TikTok or Direct link...")
        url_entry.pack(fill="x", padx=30, pady=(0, 10))

        def clean_url_string(u: str) -> str:
            u = (u or "").strip()
            indices = [m.start() for m in re.finditer(r'https?://', u)]
            if len(indices) > 1:
                u = u[indices[-1]:]
            elif len(indices) == 1 and indices[0] > 0:
                u = u[indices[0]:]
            u = u.split()[0] if u.split() else u
            if "instagram.com" in u:
                bm = re.search(r'instagram\.com/(?:[^/?#]+/)?(p|reel|reels|tv)/([A-Za-z0-9_-]+)', u, re.I)
                if bm:
                    kind = "reel" if bm.group(1).lower() == "reels" else bm.group(1).lower()
                    u = f"https://www.instagram.com/{kind}/{bm.group(2)}/"
                elif "/stories/" in u and "?" in u:
                    u = u.split("?")[0]
            elif "facebook.com" in u or "fb.watch" in u:
                try:
                    from urllib.parse import urlparse, parse_qs, urlencode, urlunparse
                    parsed = urlparse(u)
                    qs = parse_qs(parsed.query, keep_blank_values=True)
                    tracking_keys = {'fbclid', 'mibextid', 'rdid', '__tn__', '__cft__', 'ref', 'source', 'sfnsn'}
                    cleaned_qs = {k: v for k, v in qs.items() if k not in tracking_keys}
                    new_query = urlencode(cleaned_qs, doseq=True)
                    u = urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, new_query, parsed.fragment)).rstrip('?')
                except Exception:
                    pass
            elif "tiktok.com" in u:
                if "?" in u:
                    u = u.split("?")[0]
            elif "youtu.be" in u or "youtube.com" in u:
                try:
                    from urllib.parse import urlparse, parse_qs, urlencode, urlunparse
                    parsed = urlparse(u)
                    qs = parse_qs(parsed.query, keep_blank_values=True)
                    tracking_keys = {'si', 'feature', 'app'}
                    cleaned_qs = {k: v for k, v in qs.items() if k not in tracking_keys}
                    new_query = urlencode(cleaned_qs, doseq=True)
                    u = urlunparse((parsed.scheme, parsed.netloc, parsed.path, parsed.params, new_query, parsed.fragment)).rstrip('?')
                except Exception:
                    pass
            return u

        try:
            raw_clip = self.clipboard_get().strip()
            clip = clean_url_string(raw_clip)
            if clip.startswith("http://") or clip.startswith("https://"):
                url_entry.insert(0, clip)
                url_entry.select_range(0, 'end')
                url_entry.focus_set()
        except Exception:
            pass

        ctk.CTkLabel(dialog, text="Download Mode:", font=ctk.CTkFont(size=12, weight="bold"), anchor="w").pack(fill="x", padx=30, pady=(4, 2))
        mode_var = ctk.StringVar(value="⚡ Auto Detect (Smart)")
        mode_segmented = ctk.CTkSegmentedButton(dialog, values=["⚡ Auto Detect (Smart)", "🎬 Video", "🎵 Audio", "🖼️ Photo"], variable=mode_var)
        mode_segmented.pack(fill="x", padx=30, pady=(0, 10))

        quality_label = ctk.CTkLabel(dialog, text="Quality & Speed:", font=ctk.CTkFont(size=12, weight="bold"), anchor="w")
        quality_label.pack(fill="x", padx=30, pady=(4, 2))
        quality_menu = ctk.CTkOptionMenu(dialog, values=["⚡ Best Quality (8x Turbo IDM)", "1080p Full HD", "720p HD"])
        quality_menu.pack(fill="x", padx=30, pady=(0, 10))

        def on_mode_change(val):
            if "Auto" in val:
                quality_label.configure(text="Quality & Speed:")
                quality_menu.configure(values=["⚡ Best Quality (8x Turbo IDM)", "1080p Full HD", "720p HD"])
                quality_menu.set("⚡ Best Quality (8x Turbo IDM)")
            elif "Audio" in val:
                quality_label.configure(text="Audio Bitrate / Quality:")
                quality_menu.configure(values=["bestaudio_320", "bestaudio_192", "bestaudio_128"])
                quality_menu.set("bestaudio_192")
            elif "Photo" in val:
                quality_label.configure(text="Photo Format & Quality:")
                quality_menu.configure(values=["Original (Full Res / 4K)", "JPG (High Quality)", "PNG (Lossless)", "WebP"])
                quality_menu.set("Original (Full Res / 4K)")
            else:
                quality_label.configure(text="Resolution / Quality:")
                quality_menu.configure(values=["best", "1080p", "720p", "480p", "360p"])
                quality_menu.set("best")

        mode_segmented.configure(command=on_mode_change)

        ctk.CTkLabel(dialog, text="Save Location (Drive / Folder):", font=ctk.CTkFont(size=12, weight="bold"), anchor="w").pack(fill="x", padx=30, pady=(4, 2))
        folder_frame = ctk.CTkFrame(dialog, fg_color="transparent")
        folder_frame.pack(fill="x", padx=30, pady=(0, 15))

        default_dl = os.path.join(os.path.expanduser('~'), 'Downloads', 'PhotoDownloads')
        folder_entry = ctk.CTkEntry(folder_frame)
        folder_entry.insert(0, default_dl)
        folder_entry.pack(side="left", fill="x", expand=True, padx=(0, 8))

        def browse_dir():
            from tkinter import filedialog
            chosen = filedialog.askdirectory(parent=dialog, title="Select Download Folder")
            if chosen:
                folder_entry.delete(0, 'end')
                folder_entry.insert(0, os.path.normpath(chosen))

        browse_btn = ctk.CTkButton(
            folder_frame, text="📂 Browse...", width=96, corner_radius=8,
            fg_color=THEME["bg_card"], hover_color=THEME["bg_card_alt"],
            border_width=1, border_color=THEME["gold"], text_color=THEME["gold"],
            command=browse_dir
        )
        browse_btn.pack(side="right")

        progress_bar = ctk.CTkProgressBar(dialog, fg_color=THEME["bg_card"], progress_color=THEME["cyan"])
        progress_bar.set(0)
        status_lbl = ctk.CTkLabel(dialog, text="", font=ctk.CTkFont(size=12), text_color=THEME["cyan"])

        start_btn = ctk.CTkButton(
            dialog, text="⬇  Start 8x Turbo Download", font=ctk.CTkFont(size=14, weight="bold"),
            fg_color=THEME["emerald"], hover_color=THEME["emerald_hover"], text_color="#04150A",
            corner_radius=10, height=42
        )
        start_btn.pack(fill="x", padx=30, pady=(6, 6))

        def start_download_thread():
            raw_target = url_entry.get().strip()
            target_url = clean_url_string(raw_target)
            url_entry.delete(0, 'end')
            url_entry.insert(0, target_url)

            if not target_url or not target_url.startswith("http"):
                status_lbl.configure(text="⚠️ Please enter a valid URL starting with http:// or https://", text_color="#e74c3c")
                status_lbl.pack(pady=4)
                return

            mode_choice = mode_var.get()
            if "Auto" in mode_choice:
                chosen_mode = "auto"
                container = "mp4"
                chosen_quality = "best"
            elif "Audio" in mode_choice:
                chosen_mode = "audio"
                container = "mp3"
                chosen_quality = quality_menu.get()
            elif "Photo" in mode_choice:
                chosen_mode = "photo"
                chosen_q = quality_menu.get().lower()
                if "png" in chosen_q:
                    container = "png"
                elif "webp" in chosen_q:
                    container = "webp"
                else:
                    container = "jpg"
                chosen_quality = "best"
            else:
                chosen_mode = "video"
                container = "mp4"
                chosen_quality = quality_menu.get()

            chosen_folder = folder_entry.get().strip() or default_dl

            start_btn.configure(state="disabled", text="Starting Download...")
            progress_bar.pack(fill="x", padx=30, pady=(10, 4))
            status_lbl.pack(pady=2)
            status_lbl.configure(text="Connecting to server...", text_color="#3498db")

            def _worker():
                payload = json.dumps({
                    "url": target_url,
                    "format_id": chosen_quality,
                    "folder": chosen_folder,
                    "media_type": chosen_mode,
                    "container_format": container
                }).encode()
                req = urllib.request.Request("http://127.0.0.1:8000/api/download-video", data=payload,
                                             headers={"Content-Type": "application/json", "X-Extension-Key": "HD-SECURE-KEY-2026"})
                task_id = None
                last_err = None
                for attempt in range(6):
                    try:
                        with urllib.request.urlopen(req, timeout=10) as resp:
                            res_data = json.loads(resp.read().decode())
                            task_id = res_data.get("task_id")
                            if task_id:
                                break
                    except Exception as e:
                        last_err = e
                        time.sleep(1)

                if not task_id:
                    err_txt = f"Failed to connect: {str(last_err)[:40]}" if last_err else "Failed to obtain task ID."
                    dialog.after(0, lambda: status_lbl.configure(text=err_txt, text_color="#e74c3c"))
                    dialog.after(0, lambda: start_btn.configure(state="normal", text="⬇ Start Download"))
                    return

                # Close Add URL dialog and open the full IDM 8-Segment Progress Window!
                def _open_prog():
                    try:
                        dialog.destroy()
                    except Exception:
                        pass
                    self.open_idm_progress_window(task_id, target_url, chosen_folder)

                self.after(0, _open_prog)

            threading.Thread(target=_worker, daemon=True).start()

        start_btn.configure(command=start_download_thread)

    def open_idm_progress_window(self, task_id: str, source_url: str, target_folder: str):
        import tkinter as tk

        win = ctk.CTkToplevel(self)
        win.title("0% Downloading — CDE 8x Turbo")
        win.geometry("610x550")
        win.resizable(False, False)
        win.configure(fg_color=THEME["bg_obsidian"])

        # Header Info Box (CDE Logo Theme)
        info_frame = ctk.CTkFrame(win, fg_color=THEME["bg_card"], border_width=1, border_color=THEME["border"], corner_radius=10)
        info_frame.pack(fill="x", padx=14, pady=(12, 8))

        url_lbl = ctk.CTkLabel(info_frame, text=source_url[:76] + ("..." if len(source_url) > 76 else ""),
                               font=ctk.CTkFont(size=11), text_color=THEME["cyan"], anchor="w")
        url_lbl.pack(fill="x", padx=12, pady=(8, 4))

        grid_frame = ctk.CTkFrame(info_frame, fg_color="transparent")
        grid_frame.pack(fill="x", padx=12, pady=(0, 8))

        def _make_stat_row(r, label_txt, init_val, val_color="#F8FAFC"):
            ctk.CTkLabel(grid_frame, text=label_txt, width=135, anchor="w",
                         font=ctk.CTkFont(size=12), text_color=THEME["text_muted"]).grid(row=r, column=0, sticky="w", pady=1)
            v_lbl = ctk.CTkLabel(grid_frame, text=init_val, anchor="w",
                                 font=ctk.CTkFont(size=12, weight="bold"), text_color=val_color)
            v_lbl.grid(row=r, column=1, sticky="w", padx=(8, 0), pady=1)
            return v_lbl

        lbl_status = _make_stat_row(0, "Status", "Connecting to server...", THEME["cyan"])
        lbl_size = _make_stat_row(1, "File size", "Calculating...")
        lbl_dl = _make_stat_row(2, "Downloaded", "0.000 MB ( 0.00 % )")
        lbl_rate = _make_stat_row(3, "Transfer rate", "Connecting 8 parts...", THEME["gold"])
        lbl_eta = _make_stat_row(4, "Time left", "Calculating...")
        lbl_resume = _make_stat_row(5, "Resume capability", "Yes (8x Parallel)", THEME["emerald"])

        # Main Overall Progress Bar
        main_bar = ctk.CTkProgressBar(win, height=16, corner_radius=6, fg_color=THEME["bg_card"], progress_color=THEME["emerald"])
        main_bar.set(0)
        main_bar.pack(fill="x", padx=14, pady=(4, 8))

        # Control Buttons Row (<< Hide details | Pause/Start | Cancel)
        ctrl_row = ctk.CTkFrame(win, fg_color="transparent")
        ctrl_row.pack(fill="x", padx=14, pady=(0, 8))

        state = {"paused": False, "details_open": True, "done": False, "filepath": ""}

        details_container = ctk.CTkFrame(win, fg_color="transparent")
        details_container.pack(fill="both", expand=True, padx=14, pady=(0, 10))

        def toggle_details():
            state["details_open"] = not state["details_open"]
            if state["details_open"]:
                details_container.pack(fill="both", expand=True, padx=14, pady=(0, 10))
                btn_details.configure(text="<< Hide details")
                win.geometry("600x540")
            else:
                details_container.pack_forget()
                btn_details.configure(text=">> Show details")
                win.geometry("600x265")

        def send_control(action_name):
            def _post():
                try:
                    data = json.dumps({"action": action_name}).encode()
                    req = urllib.request.Request(
                        f"http://127.0.0.1:8000/api/download-control/{task_id}",
                        data=data,
                        headers={"Content-Type": "application/json", "X-Extension-Key": "HD-SECURE-KEY-2026"}
                    )
                    urllib.request.urlopen(req, timeout=3)
                except Exception:
                    pass
            threading.Thread(target=_post, daemon=True).start()

        def toggle_pause():
            if state["done"]:
                return
            state["paused"] = not state["paused"]
            if state["paused"]:
                btn_pause.configure(text="▶ Start", fg_color="#2563eb")
                lbl_status.configure(text="Paused", text_color="#f59e0b")
                send_control("pause")
            else:
                btn_pause.configure(text="⏸ Pause", fg_color="#2d333f")
                lbl_status.configure(text="Receiving data...", text_color="#38bdf8")
                send_control("resume")

        def cancel_dl():
            if not state["done"]:
                send_control("cancel")
            win.destroy()

        btn_details = ctk.CTkButton(ctrl_row, text="<< Hide details", width=130, height=32, corner_radius=8,
                                    fg_color=THEME["bg_card"], hover_color=THEME["bg_card_alt"],
                                    border_width=1, border_color=THEME["border"], command=toggle_details)
        btn_details.pack(side="left")

        btn_cancel = ctk.CTkButton(ctrl_row, text="Cancel", width=95, height=32, corner_radius=8,
                                   fg_color=THEME["crimson_bg"], hover_color=THEME["crimson"], command=cancel_dl)
        btn_cancel.pack(side="right")

        btn_pause = ctk.CTkButton(ctrl_row, text="⏸ Pause", width=95, height=32, corner_radius=8,
                                  fg_color=THEME["blue"], hover_color=THEME["blue_hover"], command=toggle_pause)
        btn_pause.pack(side="right", padx=(0, 8))

        # Section: "Start positions and download progress by connections" (8-Part Visual Bar)
        ctk.CTkLabel(details_container, text="Start positions and download progress by connections (8 Parts)",
                     font=ctk.CTkFont(size=11, weight="bold"), text_color=THEME["gold"]).pack(pady=(0, 4))

        seg_canvas = tk.Canvas(details_container, height=18, bg="#0B1530", highlightthickness=1, highlightbackground="#1E3A6E")
        seg_canvas.pack(fill="x", pady=(0, 8))

        # 8-Row Connection Table (N. | Downloaded | Info)
        table_frame = ctk.CTkFrame(details_container, fg_color="#050A16", border_width=1, border_color=THEME["border"], corner_radius=8)
        table_frame.pack(fill="both", expand=True)

        hdr = ctk.CTkFrame(table_frame, fg_color=THEME["bg_card"], height=26, corner_radius=0)
        hdr.pack(fill="x")
        ctk.CTkLabel(hdr, text="N.", width=38, anchor="w", font=ctk.CTkFont(size=11, weight="bold"), text_color=THEME["cyan"]).pack(side="left", padx=(8, 4))
        ctk.CTkLabel(hdr, text="Downloaded", width=140, anchor="w", font=ctk.CTkFont(size=11, weight="bold"), text_color=THEME["cyan"]).pack(side="left", padx=4)
        ctk.CTkLabel(hdr, text="Info", anchor="w", font=ctk.CTkFont(size=11, weight="bold"), text_color=THEME["cyan"]).pack(side="left", padx=4)

        seg_rows = []
        for i in range(8):
            r_frame = ctk.CTkFrame(table_frame, fg_color="transparent", height=20)
            r_frame.pack(fill="x", padx=4, pady=1)
            ctk.CTkLabel(r_frame, text=str(i + 1), width=36, anchor="w", font=ctk.CTkFont(size=11), text_color="#9ca3af").pack(side="left", padx=(4, 4))
            dl_l = ctk.CTkLabel(r_frame, text="0.00 KB", width=140, anchor="w", font=ctk.CTkFont(size=11), text_color="#e5e7eb")
            dl_l.pack(side="left", padx=4)
            inf_l = ctk.CTkLabel(r_frame, text="Connecting...", anchor="w", font=ctk.CTkFont(size=11), text_color="#93c5fd")
            inf_l.pack(side="left", padx=4)
            seg_rows.append((dl_l, inf_l))

        # Completion action bar (hidden until finished)
        finish_row = ctk.CTkFrame(win, fg_color="transparent")

        def open_downloaded_file():
            fp = state.get("filepath")
            if fp and os.path.exists(fp):
                try:
                    os.startfile(fp)
                except Exception:
                    pass

        def open_downloaded_folder():
            fp = state.get("filepath")
            if fp and os.path.exists(fp):
                try:
                    import subprocess
                    subprocess.Popen(f'explorer /select,"{os.path.abspath(fp)}"')
                except Exception:
                    pass

        ctk.CTkButton(finish_row, text="▶ Open File", width=110, fg_color="#10b981", hover_color="#059669", command=open_downloaded_file).pack(side="left", padx=4)
        ctk.CTkButton(finish_row, text="📁 Open Folder", width=120, fg_color="#2563eb", hover_color="#1d4ed8", command=open_downloaded_folder).pack(side="left", padx=4)
        ctk.CTkButton(finish_row, text="Close", width=90, fg_color="#374151", hover_color="#4b5563", command=win.destroy).pack(side="right", padx=4)

        def draw_segments(segments_list, fallback_pct):
            try:
                seg_canvas.delete("all")
                w = max(seg_canvas.winfo_width(), 568)
                h = max(seg_canvas.winfo_height(), 18)
                slot_w = w / 8.0
                for idx in range(8):
                    x0 = idx * slot_w
                    pct_val = segments_list[idx].get("percent", 0) if (segments_list and idx < len(segments_list)) else fallback_pct
                    fill_w = slot_w * (max(0.0, min(100.0, float(pct_val))) / 100.0)
                    if fill_w > 0:
                        seg_canvas.create_rectangle(x0, 0, x0 + fill_w, h, fill="#2563eb", outline="")
                        seg_canvas.create_rectangle(x0, 0, x0 + fill_w, h * 0.4, fill="#60a5fa", outline="")
                    if idx > 0:
                        seg_canvas.create_line(x0, 0, x0, h, fill="#ef4444", width=1)
            except Exception:
                pass

        def poll_loop():
            while True:
                time.sleep(0.35)
                if not win.winfo_exists():
                    break
                try:
                    p_req = urllib.request.Request(f"http://127.0.0.1:8000/api/download-progress/{task_id}",
                                                   headers={"X-Extension-Key": "HD-SECURE-KEY-2026"})
                    with urllib.request.urlopen(p_req, timeout=3) as p_resp:
                        p_data = json.loads(p_resp.read().decode())
                except Exception:
                    continue

                def _apply(d=p_data):
                    if not win.winfo_exists():
                        return
                    st = d.get("status", "")
                    pct = float(d.get("percent", 0) or 0)
                    fname = d.get("filename") or "Downloading..."
                    win.title(f"{int(pct)}% {fname[:45]}")

                    if d.get("stream_url"):
                        su = d["stream_url"]
                        url_lbl.configure(text=su[:78] + ("..." if len(su) > 78 else ""))

                    segs = d.get("segments") or []
                    draw_segments(segs, pct)
                    for i in range(8):
                        dl_l, inf_l = seg_rows[i]
                        if i < len(segs):
                            s = segs[i]
                            dl_l.configure(text=s.get("downloaded_str", "0 KB"))
                            st_txt = s.get("status", "Receiving data...")
                            inf_l.configure(text=st_txt, text_color="#34d399" if st_txt == "Completed" else ("#f59e0b" if st_txt == "Paused" else "#93c5fd"))
                        else:
                            dl_l.configure(text="")
                            inf_l.configure(text="")

                    if d.get("total_size"):
                        lbl_size.configure(text=d["total_size"])
                    if d.get("downloaded_size"):
                        lbl_dl.configure(text=f"{d['downloaded_size']} ( {pct:.2f} % )")
                    else:
                        lbl_dl.configure(text=f"{pct:.2f} %")
                    lbl_rate.configure(text=d.get("speed") or "")
                    lbl_eta.configure(text=d.get("eta") or "-")
                    lbl_resume.configure(text="Yes (8x Parallel)" if d.get("resume_capable", True) else "No")

                    if st == "finished":
                        state["done"] = True
                        state["filepath"] = d.get("filepath", "")
                        main_bar.set(1.0)
                        lbl_status.configure(text="✅ Download Complete!", text_color="#10b981")
                        lbl_rate.configure(text="Completed")
                        lbl_eta.configure(text="0 sec")
                        btn_pause.configure(state="disabled")
                        btn_cancel.configure(text="Close")
                        finish_row.pack(fill="x", padx=14, pady=(0, 10))
                    elif st == "error":
                        state["done"] = True
                        lbl_status.configure(text=f"Error: {(d.get('error') or 'Failed')[:58]}", text_color="#ef4444")
                        btn_pause.configure(state="disabled")
                        btn_cancel.configure(text="Close")
                    elif st == "cancelled":
                        state["done"] = True
                        lbl_status.configure(text="Cancelled", text_color="#ef4444")
                    elif st == "merging":
                        main_bar.set(0.99)
                        lbl_status.configure(text=d.get("status_text") or "Rebuilding 8 parts & merging...", text_color="#f59e0b")
                    elif st == "paused":
                        state["paused"] = True
                        main_bar.set(pct / 100.0)
                        lbl_status.configure(text="Paused", text_color="#f59e0b")
                        btn_pause.configure(text="▶ Start", fg_color="#2563eb")
                    else:
                        main_bar.set(pct / 100.0)
                        lbl_status.configure(text=d.get("status_text") or "Receiving data...", text_color="#38bdf8")

                try:
                    win.after(0, _apply)
                except Exception:
                    break
                if p_data.get("status") in ("finished", "error", "cancelled"):
                    break

        threading.Thread(target=poll_loop, daemon=True).start()

    def show_dashboard(self):
        self.btn_dashboard.configure(fg_color=THEME["blue"], text_color="white")
        self.btn_history.configure(fg_color="transparent", text_color=THEME["text_muted"])
        self.history_frame.pack_forget()
        self.dashboard_frame.pack(fill="both", expand=True, padx=28, pady=20)

    def show_history(self):
        self.btn_history.configure(fg_color=THEME["blue"], text_color="white")
        self.btn_dashboard.configure(fg_color="transparent", text_color=THEME["text_muted"])
        self.dashboard_frame.pack_forget()
        self.history_frame.pack(fill="both", expand=True, padx=28, pady=20)

    def resolve_item_path(self, item):
        filepath = item.get("filepath")
        if filepath and os.path.exists(filepath):
            return filepath
        
        folder = item.get("folder", "PhotoDownloads")
        fname = item.get("filename", "")
        
        if os.path.isabs(folder) or (len(folder) >= 2 and folder[1] == ':'):
            candidate = os.path.join(folder, fname)
        else:
            candidate = os.path.join(os.path.expanduser('~'), 'Downloads', folder, fname)

        if os.path.exists(candidate):
            return candidate
        
        base = os.path.splitext(candidate)[0]
        for ext in ['.mp4', '.mkv', '.webm', '.mp3', '.m4a', '.jpg', '.png']:
            if os.path.exists(base + ext):
                return base + ext
        return candidate

    def play_media(self, item):
        path = self.resolve_item_path(item)
        if path and os.path.exists(path):
            try:
                if os.name == 'nt':
                    os.startfile(path)
                elif sys.platform == 'darwin':
                    import subprocess
                    subprocess.Popen(['open', path])
                else:
                    import subprocess
                    subprocess.Popen(['xdg-open', path])
            except Exception as e:
                print(f"Error opening file: {e}")
        else:
            self.open_folder(item)

    def open_folder(self, item):
        path = self.resolve_item_path(item)
        folder = item.get("folder", "PhotoDownloads")
        
        if os.path.isabs(folder) or (len(folder) >= 2 and folder[1] == ':'):
            default_dir = folder
        else:
            default_dir = os.path.join(os.path.expanduser('~'), 'Downloads', folder)
            
        os.makedirs(default_dir, exist_ok=True)

        try:
            import subprocess
            if path and os.path.exists(path):
                if os.name == 'nt':
                    subprocess.Popen(f'explorer /select,"{os.path.abspath(path)}"')
                    return
                elif sys.platform == 'darwin':
                    subprocess.Popen(['open', '-R', path])
                    return
                else:
                    subprocess.Popen(['xdg-open', os.path.dirname(path)])
                    return
            
            if os.name == 'nt':
                os.startfile(default_dir)
            elif sys.platform == 'darwin':
                subprocess.Popen(['open', default_dir])
            else:
                subprocess.Popen(['xdg-open', default_dir])
        except Exception as e:
            print(f"Error opening folder: {e}")

    def check_status_and_history(self):
        def _fetch():
            status_data = {"server": "running", "extension_connected": True, "extension_active": False, "is_paired": True}
            history = []
            try:
                req = urllib.request.Request("http://127.0.0.1:8000/api/status?consume_ui=1")
                with urllib.request.urlopen(req, timeout=1.5) as response:
                    status_data = json.loads(response.read().decode())
            except Exception:
                status_data = {"server": "error", "extension_connected": False, "extension_active": False, "is_paired": False}

            try:
                req2 = urllib.request.Request("http://127.0.0.1:8000/api/get-history")
                with urllib.request.urlopen(req2, timeout=1.5) as response2:
                    data2 = json.loads(response2.read().decode())
                    history = data2.get("history", [])
            except Exception:
                pass

            self.after(0, lambda: self._apply_status_and_history(status_data, history))

        threading.Thread(target=_fetch, daemon=True).start()
        self.after(2000, self.check_status_and_history)

    def _apply_status_and_history(self, status_data, history):
        if status_data.get("show_window_requested"):
            self.restore_window()

        connected = status_data.get("extension_connected", False)
        is_active = status_data.get("extension_active", False)
        is_paired = status_data.get("is_paired", False)
        server_ok = status_data.get("server") == "running"

        self.is_connected = connected or is_paired

        if len(history) != self.current_history_count:
            self.current_history_count = len(history)
            self.update_history_ui(history)

        if is_active:
            self.status_card.configure(border_color=THEME["emerald"])
            self.status_label.configure(text="Extension Status: 🟢 Connected & Active", text_color=THEME["emerald"])
            self.info_text.configure(text="Extension is actively communicating with Chrome. Ready to download!", text_color="#86EFAC")
            if self.install_ext_btn.winfo_ismapped():
                self.install_ext_btn.pack_forget()
        elif self.is_connected or is_paired:
            self.status_card.configure(border_color=THEME["emerald"])
            self.status_label.configure(text="Extension Status: 🟢 Paired & Ready", text_color=THEME["emerald"])
            self.info_text.configure(text="CDE Extension is ready. Hover over any photo or video in YouTube, Facebook, or Instagram.", text_color=THEME["text_muted"])
            if self.install_ext_btn.winfo_ismapped():
                self.install_ext_btn.pack_forget()
        elif server_ok:
            self.status_card.configure(border_color=THEME["cyan"])
            self.status_label.configure(text="System Status: 🟢 Engine Running (Port 8000)", text_color=THEME["cyan"])
            self.info_text.configure(text="Backend is running. Open Chrome or any video website to activate.", text_color=THEME["text_muted"])
            if not self.install_ext_btn.winfo_ismapped():
                self.install_ext_btn.pack(pady=12)
        else:
            self.status_card.configure(border_color=THEME["gold"])
            self.status_label.configure(text="System Status: 🟡 Initializing Server...", text_color=THEME["gold"])
            self.info_text.configure(text="Starting local background service on port 8000...", text_color=THEME["text_muted"])

    def _auto_check_first_run_extension(self):
        if self.auto_setup_prompted:
            return
        if self.is_connected or is_extension_installed_in_chrome():
            return
        self.auto_setup_prompted = True
        self.install_extension(auto_triggered=True)

    def install_extension(self, auto_triggered=False):
        ext_path = ensure_permanent_extension()
        self.permanent_ext_path = ext_path

        # Copy permanent path immediately so Ctrl+V works right away
        try:
            self.clipboard_clear()
            self.clipboard_append(ext_path)
        except Exception:
            pass

        dialog = ctk.CTkToplevel(self)
        dialog.title("🔌 Chrome Extension Auto-Setup — CDE Turbo")
        dialog.geometry("610x490")
        dialog.resizable(False, False)
        dialog.configure(fg_color=THEME["bg_obsidian"])
        dialog.transient(self)

        header_txt = "🔌 Add CDE Extension to Chrome (One-Time Setup)" if auto_triggered else "🔌 Chrome Extension Integration"
        ctk.CTkLabel(dialog, text=header_txt, font=ctk.CTkFont(size=18, weight="bold"), text_color=THEME["cyan"]).pack(pady=(16, 6))
        ctk.CTkLabel(dialog, text="Extension files are permanently saved & auto-updated in AppData.\nAdd it to Chrome once — after that it works automatically forever!",
                     font=ctk.CTkFont(size=12), text_color=THEME["text_muted"]).pack(pady=(0, 12))

        # Card 1: Instant Local Setup (Zero Cost — Drag & Drop or Load Unpacked)
        local_card = ctk.CTkFrame(dialog, fg_color=THEME["bg_card"], corner_radius=12, border_width=1, border_color=THEME["border"])
        local_card.pack(fill="x", padx=24, pady=(0, 12))

        ctk.CTkLabel(local_card, text="⚡ Instant Local Setup (2 Seconds)", font=ctk.CTkFont(size=14, weight="bold"), text_color=THEME["gold"], anchor="w").pack(fill="x", padx=14, pady=(10, 4))
        ctk.CTkLabel(local_card, text="1. Click the button below (opens chrome://extensions + Extension Folder).\n"
                                      "2. Turn ON 'Developer mode' (top-right corner of Chrome).\n"
                                      "3. Simply DRAG & DROP the 'extension' folder onto Chrome (or click 'Load unpacked' → Ctrl+V).",
                     font=ctk.CTkFont(size=12), text_color="#E2E8F0", justify="left", anchor="w").pack(fill="x", padx=14, pady=(0, 8))

        path_entry = ctk.CTkEntry(local_card, fg_color=THEME["bg_input"], border_color=THEME["border"], font=ctk.CTkFont(size=11))
        path_entry.insert(0, ext_path)
        path_entry.configure(state="readonly")
        path_entry.pack(fill="x", padx=14, pady=(0, 8))

        btn_open = ctk.CTkButton(local_card, text="🚀 Open Chrome + Extension Folder (Ready to Drag & Drop)",
                                 font=ctk.CTkFont(size=13, weight="bold"), height=40, corner_radius=10,
                                 fg_color=THEME["blue"], hover_color=THEME["blue_hover"],
                                 command=lambda: self.copy_and_open(ext_path, dialog, btn_open))
        btn_open.pack(fill="x", padx=14, pady=(0, 12))

        # Card 2: Official Chrome Web Store Auto-Install Registry Mode (Exact IDM Mechanism)
        cws_card = ctk.CTkFrame(dialog, fg_color=THEME["bg_card"], corner_radius=12, border_width=1, border_color=THEME["border"])
        cws_card.pack(fill="x", padx=24, pady=(0, 10))

        ctk.CTkLabel(cws_card, text="🌐 IDM-Style Zero-Click Auto-Install (Chrome Web Store ID)",
                     font=ctk.CTkFont(size=13, weight="bold"), anchor="w", text_color=THEME["emerald"]).pack(fill="x", padx=14, pady=(10, 4))
        ctk.CTkLabel(cws_card, text="If published on Chrome Web Store, enter the 32-char ID below so Chrome/Edge auto-prompts 'Turn On':",
                     font=ctk.CTkFont(size=11), text_color="#9ca3af", anchor="w").pack(fill="x", padx=14, pady=(0, 6))

        cws_row = ctk.CTkFrame(cws_card, fg_color="transparent")
        cws_row.pack(fill="x", padx=14, pady=(0, 8))

        cws_entry = ctk.CTkEntry(cws_row, placeholder_text="Paste 32-character Chrome Web Store Extension ID...")
        existing_cws = load_cws_extension_id()
        if existing_cws:
            cws_entry.insert(0, existing_cws)
        cws_entry.pack(side="left", fill="x", expand=True, padx=(0, 8))

        cws_status = ctk.CTkLabel(cws_card, text="", font=ctk.CTkFont(size=11))

        def save_and_register_cws():
            cid = cws_entry.get().strip().lower()
            if len(cid) != 32 or not cid.isalpha():
                cws_status.configure(text="⚠️ Must be a valid 32-letter Chrome Web Store Extension ID.", text_color="#ef4444")
                cws_status.pack(anchor="w", padx=14, pady=(0, 8))
                return
            try:
                os.makedirs(get_permanent_app_dir(), exist_ok=True)
                with open(get_cws_config_path(), "w", encoding="utf-8") as cf:
                    json.dump({"cws_extension_id": cid}, cf)
                ok = register_cws_extension_in_registry(cid)
                if ok:
                    cws_status.configure(text="✅ Registered in Chrome/Edge/Brave! Restart Chrome and click 'Turn On'.", text_color="#2ecc71")
                else:
                    cws_status.configure(text="⚠️ Could not write registry key.", text_color="#ef4444")
                cws_status.pack(anchor="w", padx=14, pady=(0, 8))
            except Exception as reg_err:
                cws_status.configure(text=f"Error: {str(reg_err)[:50]}", text_color="#ef4444")
                cws_status.pack(anchor="w", padx=14, pady=(0, 8))

        ctk.CTkButton(cws_row, text="Register Auto-Install", width=150, fg_color="#10b981", hover_color="#059669",
                      font=ctk.CTkFont(size=12, weight="bold"), command=save_and_register_cws).pack(side="right")

    def copy_and_open(self, path, dialog, btn):
        self.clipboard_clear()
        self.clipboard_append(path)
        btn.configure(text="✅ Copied Path! Opening Chrome & Extension Folder...", fg_color="#10b981")
        self.update()
        try:
            import subprocess
            if os.name == 'nt':
                # Open Chrome directly to chrome://extensions
                subprocess.Popen(['cmd', '/c', 'start', 'chrome', 'chrome://extensions'], shell=False)
                # Open Explorer with the permanent 'extension' folder selected for 1-drag install!
                if os.path.exists(path):
                    subprocess.Popen(f'explorer /select,"{os.path.abspath(path)}"')
            else:
                subprocess.Popen(['google-chrome', 'chrome://extensions'])
        except Exception:
            webbrowser.open("https://google.com")

    def check_for_github_update(self, manual: bool = False):
        """Background GitHub Release check; if a newer version exists, enforces Mandatory Update UI."""
        if self.update_locked:
            return

        def _worker():
            info = fetch_latest_github_release()
            if info:
                # Immediately lock local FastAPI download endpoints so extension/app cannot bypass update!
                try:
                    payload = json.dumps({
                        "required": True,
                        "latest_version": info["version"],
                        "download_url": info["download_url"]
                    }).encode("utf-8")
                    req = urllib.request.Request(
                        "http://127.0.0.1:8000/api/set-update-lock",
                        data=payload,
                        headers={"Content-Type": "application/json", "X-Extension-Key": "HD-SECURE-KEY-2026"},
                        method="POST"
                    )
                    urllib.request.urlopen(req, timeout=2)
                except Exception:
                    pass
                self.after(0, lambda i=info: self.show_mandatory_update_screen(i))
            elif manual:
                self.after(0, lambda: self._show_uptodate_toast())

        threading.Thread(target=_worker, daemon=True).start()
        if not manual:
            # Re-check automatically every 30 minutes
            self.after(1800000, self.check_for_github_update)

    def _show_uptodate_toast(self):
        try:
            self.restore_window()
            if hasattr(self, "info_text"):
                self.info_text.configure(
                    text=f"✅ You are running the latest version (CDE Turbo v{EXPECTED_SERVER_VERSION})!",
                    text_color=THEME["emerald"]
                )
        except Exception:
            pass

    def show_mandatory_update_screen(self, update_info: dict):
        """Replaces the entire app UI with a non-bypassable Mandatory Auto-Update Screen."""
        if self.update_locked:
            self.restore_window()
            return
        self.update_locked = True
        self.protocol("WM_DELETE_WINDOW", self.quit_app)
        self.restore_window()

        # Hide main dashboard & sidebar so the app cannot be used until updated
        try:
            self.sidebar.pack_forget()
            self.main_container.pack_forget()
        except Exception:
            pass

        new_ver = update_info.get("version", "Latest")
        dl_url = update_info.get("download_url", "")
        changelog = (update_info.get("changelog") or "Bug fixes and performance improvements.").strip()[:1200]

        frame = ctk.CTkFrame(self, fg_color=THEME["bg_obsidian"], corner_radius=0)
        frame.pack(fill="both", expand=True)
        self.update_screen_frame = frame

        card = ctk.CTkFrame(
            frame, fg_color=THEME["bg_card"],
            border_width=2, border_color=THEME["cyan"],
            corner_radius=20, width=620
        )
        card.place(relx=0.5, rely=0.5, anchor="center")

        # Logo Badge
        try:
            if os.path.exists(self.icon_path):
                pil_logo = Image.open(self.icon_path)
                self._upd_logo = ctk.CTkImage(light_image=pil_logo, dark_image=pil_logo, size=(68, 68))
                ctk.CTkLabel(card, image=self._upd_logo, text="").pack(pady=(24, 8))
        except Exception:
            pass

        ctk.CTkLabel(
            card, text="🚀 Mandatory Update Required",
            font=ctk.CTkFont(size=24, weight="bold"), text_color=THEME["cyan"]
        ).pack(pady=(2, 6))

        # Version Badge Row
        ver_row = ctk.CTkFrame(card, fg_color="transparent")
        ver_row.pack(pady=(4, 10))
        ctk.CTkLabel(
            ver_row, text=f"  Current: v{EXPECTED_SERVER_VERSION}  ",
            font=ctk.CTkFont(size=12, weight="bold"),
            fg_color="#1A2747", text_color=THEME["text_muted"], corner_radius=8
        ).pack(side="left", padx=6)
        ctk.CTkLabel(ver_row, text="➜", font=ctk.CTkFont(size=16, weight="bold"), text_color=THEME["gold"]).pack(side="left")
        ctk.CTkLabel(
            ver_row, text=f"  New: v{new_ver}  ",
            font=ctk.CTkFont(size=12, weight="bold"),
            fg_color=THEME["gold"], text_color="#060B18", corner_radius=8
        ).pack(side="left", padx=6)

        ctk.CTkLabel(
            card,
            text="A new version of CDE Turbo is available on GitHub.\nPlease update now to continue using the app and browser extension.",
            font=ctk.CTkFont(size=13), text_color="#CBD5E1", justify="center"
        ).pack(padx=32, pady=(0, 12))

        # Changelog Box
        notes_box = ctk.CTkTextbox(
            card, width=540, height=110, corner_radius=10,
            fg_color=THEME["bg_input"], border_width=1, border_color=THEME["border"],
            text_color="#E2E8F0", font=ctk.CTkFont(size=12)
        )
        notes_box.pack(padx=36, pady=(0, 14))
        notes_box.insert("1.0", f"What's New in v{new_ver}:\n{changelog}")
        notes_box.configure(state="disabled")

        # Download Progress Area
        prog_bar = ctk.CTkProgressBar(card, width=540, height=14, corner_radius=7, fg_color=THEME["bg_input"], progress_color=THEME["emerald"])
        prog_bar.set(0)
        prog_bar.pack(padx=36, pady=(0, 6))

        prog_lbl = ctk.CTkLabel(card, text="Ready to download & install automatically", font=ctk.CTkFont(size=12), text_color=THEME["gold"])
        prog_lbl.pack(pady=(0, 14))

        # Action Buttons
        btn_row = ctk.CTkFrame(card, fg_color="transparent")
        btn_row.pack(fill="x", padx=36, pady=(0, 24))

        def start_auto_update():
            update_btn.configure(state="disabled", text="⏳ Downloading Update...")
            exit_btn.configure(state="disabled")
            prog_lbl.configure(text="Connecting to GitHub Releases...", text_color=THEME["cyan"])

            def _dl_and_install():
                import tempfile
                import subprocess
                installer_path = os.path.join(tempfile.gettempdir(), f"CDE_Turbo_Setup_v{new_ver}.exe")
                try:
                    req = urllib.request.Request(dl_url, headers={"User-Agent": f"CDE-Turbo-Updater/{EXPECTED_SERVER_VERSION}"})
                    with urllib.request.urlopen(req, timeout=60) as resp:
                        total = int(resp.headers.get("Content-Length") or 0)
                        dl_bytes = 0
                        t0 = time.time()
                        last_ui = 0.0
                        with open(installer_path, "wb") as out_f:
                            while True:
                                chunk = resp.read(128 * 1024)
                                if not chunk:
                                    break
                                out_f.write(chunk)
                                dl_bytes += len(chunk)
                                now = time.time()
                                if now - last_ui >= 0.15 or (total and dl_bytes >= total):
                                    last_ui = now
                                    spd = dl_bytes / max(now - t0, 0.05) / (1024 * 1024)
                                    pct = (dl_bytes / total) if total > 0 else 0.0
                                    mb_dl = dl_bytes / (1024 * 1024)
                                    mb_tot = total / (1024 * 1024) if total > 0 else 0
                                    txt = f"Downloading: {mb_dl:.1f} / {mb_tot:.1f} MB ({pct*100:.1f}%) • {spd:.2f} MB/s" if total else f"Downloading: {mb_dl:.1f} MB • {spd:.2f} MB/s"
                                    self.after(0, lambda p=pct, s=txt: (prog_bar.set(min(p, 1.0)), prog_lbl.configure(text=s, text_color=THEME["cyan"])))

                    # Validate downloaded Windows PE executable
                    if not os.path.exists(installer_path) or os.path.getsize(installer_path) < 5 * 1024 * 1024:
                        raise ValueError("Downloaded installer appears incomplete.")
                    with open(installer_path, "rb") as chk:
                        if chk.read(2) != b"MZ":
                            raise ValueError("Invalid installer signature (not a Windows EXE).")

                    self.after(0, lambda: (
                        prog_bar.set(1.0),
                        prog_lbl.configure(text="✅ Download Complete! Installing update & restarting...", text_color=THEME["emerald"]),
                        update_btn.configure(text="⚡ Installing Update...")
                    ))
                    time.sleep(0.8)

                    # Launch Inno Setup in silent in-place upgrade mode & close current app cleanly!
                    subprocess.Popen([
                        installer_path,
                        "/VERYSILENT",
                        "/SUPPRESSMSGBOXES",
                        "/NORESTART",
                        "/CLOSEAPPLICATIONS",
                        "/SP-"
                    ], shell=False)
                    time.sleep(0.5)
                    self.after(0, self.quit_app)
                except Exception as exc:
                    err_msg = f"Update failed: {str(exc)[:68]}"
                    self.after(0, lambda m=err_msg: (
                        prog_lbl.configure(text=m, text_color=THEME["crimson"]),
                        update_btn.configure(state="normal", text="🔄 Retry Auto-Update"),
                        exit_btn.configure(state="normal")
                    ))

            threading.Thread(target=_dl_and_install, daemon=True).start()

        update_btn = ctk.CTkButton(
            btn_row, text=f"⬇  Update Now to v{new_ver} (Auto-Install)",
            height=44, corner_radius=12,
            fg_color=THEME["emerald"], hover_color=THEME["emerald_hover"], text_color="#04150A",
            font=ctk.CTkFont(size=14, weight="bold"), command=start_auto_update
        )
        update_btn.pack(side="left", expand=True, fill="x", padx=(0, 10))

        exit_btn = ctk.CTkButton(
            btn_row, text="✕ Exit App", width=110, height=44, corner_radius=12,
            fg_color=THEME["crimson_bg"], hover_color=THEME["crimson"],
            border_width=1, border_color="#6E1E24", text_color="#FCA5A5",
            font=ctk.CTkFont(size=13, weight="bold"), command=self.quit_app
        )
        exit_btn.pack(side="right")

    def ensure_tray_icon(self):
        if self.tray_icon is not None:
            return
        try:
            image = Image.open(self.icon_path)
        except Exception:
            image = Image.new('RGB', (64, 64), color=(0, 180, 255))
        menu = pystray.Menu(
            pystray.MenuItem('Open Dashboard', self.show_window, default=True),
            pystray.MenuItem('Add URL (8x Turbo)', self._tray_open_add_url),
            pystray.MenuItem('Check for Updates', lambda icon, item: self.after(0, lambda: self.check_for_github_update(manual=True))),
            pystray.MenuItem('Exit CDE Turbo', self.quit_app)
        )
        self.tray_icon = pystray.Icon("CDE_Turbo", image, f"CDE Turbo v{EXPECTED_SERVER_VERSION} — Running in Background", menu)
        threading.Thread(target=self.tray_icon.run, daemon=True).start()

    def _tray_open_add_url(self, icon=None, item=None):
        if self.update_locked:
            self.after(0, self.restore_window)
            return
        self.after(0, lambda: (self.restore_window(), self.open_add_download_dialog()))

    def hide_window(self):
        if self.update_locked:
            self.quit_app()
            return
        self.withdraw()
        self.ensure_tray_icon()

    def restore_window(self):
        try:
            self.deiconify()
            self.state("normal")
            self.lift()
            self.attributes("-topmost", True)
            self.after(150, lambda: self.attributes("-topmost", False))
            self.focus_force()
        except Exception:
            pass

    def show_window(self, icon=None, item=None):
        self.after(0, self.restore_window)

    def quit_app(self, icon=None, item=None):
        try:
            if self.tray_icon:
                self.tray_icon.stop()
        except Exception:
            pass
        try:
            self.quit()
        except Exception:
            pass
        os._exit(0)

def _check_existing_instance(start_hidden: bool) -> bool:
    """If the exact same version is already running in background/tray, wake it (if needed) and exit."""
    try:
        with urllib.request.urlopen("http://127.0.0.1:8000/api/status", timeout=0.6) as resp:
            st = json.loads(resp.read().decode("utf-8", errors="ignore"))
            if st.get("version") == EXPECTED_SERVER_VERSION:
                if not start_hidden:
                    try:
                        req = urllib.request.Request(
                            "http://127.0.0.1:8000/api/show-window",
                            data=b"{}",
                            headers={"X-Extension-Key": "HD-SECURE-KEY-2026"},
                            method="POST"
                        )
                        urllib.request.urlopen(req, timeout=0.8)
                    except Exception:
                        pass
                return True
    except Exception:
        pass
    return False

if __name__ == "__main__":
    import multiprocessing
    multiprocessing.freeze_support()
    start_hidden = any(arg.lower() in ("--background", "--tray", "--minimized", "-b") for arg in sys.argv[1:])
    if _check_existing_instance(start_hidden):
        sys.exit(0)
    app = HDVideoDownloaderApp(start_hidden=start_hidden)
    app.mainloop()
