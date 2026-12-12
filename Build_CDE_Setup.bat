@echo off
setlocal enabledelayedexpansion
title CDE Turbo v3.4 — Fast Windows Setup Installer Builder

echo ============================================================
echo    CDE Turbo 8x Downloader — Fast Setup Installer Builder
echo ============================================================
echo.

set "ISCC="
if exist "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" set "ISCC=C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
if exist "C:\Program Files\Inno Setup 6\ISCC.exe" set "ISCC=C:\Program Files\Inno Setup 6\ISCC.exe"
if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set "ISCC=%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"

if "%ISCC%"=="" (
    echo [1/2] Inno Setup 6 Compiler not found. Installing via winget...
    winget install -e --id JRSoftware.InnoSetup --accept-package-agreements --accept-source-agreements
)

echo [2/2] Building Ultra-Fast ONEDIR App + Compiling CDE_Turbo_Setup.exe...
"%~dp0desktop_app\api\venv\Scripts\python.exe" "%~dp0build_installer.py" --rebuild

echo.
if exist "%~dp0dist\CDE_Turbo_Setup_v*.exe" (
    echo ============================================================
    echo   SUCCESS! Your Fast Windows Installer is READY in dist\:
    dir /b "%~dp0dist\CDE_Turbo_Setup_v*.exe"
    echo ============================================================
    for %%F in ("%~dp0dist\CDE_Turbo_Setup_v*.exe") do explorer /select,"%%~fF"
) else (
    echo [NOTE] Please install Inno Setup 6 from https://jrsoftware.org/isdl.php
    echo        Then double-click Build_CDE_Setup.bat again!
)
pause
endlocal
