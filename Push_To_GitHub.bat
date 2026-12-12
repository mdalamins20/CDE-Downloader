@echo off
setlocal enabledelayedexpansion
title CDE Turbo — Clean GitHub Uploader

echo ============================================================
echo        CDE Turbo — Clean GitHub Uploader (Cloud Auto-Build)
echo        Publisher: Muhammad Al-amin ^& Muhammad Hasanat
echo ============================================================
echo.

cd /d "%~dp0"

set "TARGET_URL=https://github.com/mdalamins20/CDE-Downloader.git"

echo [1/5] Resetting local Git history to remove old cached venv/ffmpeg/dist...
if exist ".git" rmdir /s /q ".git"
git init -b main
git config user.name "Muhammad Al-amin & Muhammad Hasanat"
git config user.email "mdalamins20@users.noreply.github.com"

echo.
echo [2/5] Staging ONLY clean source files (.gitignore active)...
git add -A
git status --short

echo.
echo [3/5] Creating clean commit (shows in Release What's New)...
git commit -m "Fixed live download progress bar hang, added mandatory GitHub auto-update (date versioning) & updated publisher info"

echo.
echo [4/5] Connecting remote: %TARGET_URL%
git remote add origin "%TARGET_URL%"

echo.
echo [5/5] Pushing clean codebase to GitHub (triggers automatic EXE build)...
git push -u origin main --force

if errorlevel 1 (
    echo.
    echo [ERROR] Push failed! Please check your internet or GitHub login.
    pause
    exit /b 1
)

echo.
echo ============================================================
echo   SUCCESS! Code uploaded to GitHub!
echo   GitHub Actions is now building CDE_Turbo_Setup_v2026.12.12.exe
echo   automatically and publishing it under GitHub Releases!
echo.
echo   Actions:  https://github.com/mdalamins20/CDE-Downloader/actions
echo   Releases: https://github.com/mdalamins20/CDE-Downloader/releases
echo ============================================================
pause
endlocal
