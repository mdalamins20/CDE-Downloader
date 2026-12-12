# -*- mode: python ; coding: utf-8 -*-
# CDE Turbo v3.4.0 — Ultra-Fast ONEDIR Build (Instant <1s Startup, Zero Temp Extraction!)
from PyInstaller.utils.hooks import collect_all, collect_data_files

curl_datas, curl_binaries, curl_hidden = collect_all('curl_cffi')
certifi_datas = collect_data_files('certifi')

a = Analysis(
    ['desktop_app/app.py'],
    pathex=[],
    binaries=curl_binaries,
    datas=[
        ('desktop_app/icons', 'icons'),
        ('desktop_app/api/main.py', 'api'),  # ONLY main.py — NEVER bundle desktop_app/api/venv!
        ('extension', 'extension'),
        ('desktop_app/ffmpeg.exe', '.'),
    ] + curl_datas + certifi_datas,
    hiddenimports=[
        'uvicorn',
        'uvicorn.logging',
        'uvicorn.loops',
        'uvicorn.loops.auto',
        'uvicorn.loops.asyncio',
        'uvicorn.protocols',
        'uvicorn.protocols.http',
        'uvicorn.protocols.http.auto',
        'uvicorn.protocols.http.h11_impl',
        'uvicorn.protocols.websockets',
        'uvicorn.protocols.websockets.auto',
        'uvicorn.lifespan',
        'uvicorn.lifespan.on',
        'uvicorn.lifespan.off',
        'api',
        'api.main',
        'fastapi',
        'pydantic',
        'starlette',
        'starlette.routing',
        'starlette.middleware',
        'starlette.middleware.cors',
        'yt_dlp',
        'curl_cffi',
        'curl_cffi.requests',
        'cffi',
        '_cffi_backend',
        'certifi',
        'PIL',
        'PIL.ImageTk',
        'customtkinter',
    ] + curl_hidden,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'matplotlib',
        'numpy',
        'scipy',
        'pandas',
        'pytest',
        'unittest',
        'pydoc',
        'doctest',
        'test',
        'tkinter.test',
        'IPython',
        'notebook',
    ],
    noarchive=False,
    optimize=1,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='CDE',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['desktop_app/icons/app_icon.ico'],
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='CDE_App',
)
