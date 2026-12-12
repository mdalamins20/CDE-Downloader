@echo off
setlocal enabledelayedexpansion
title CDE Turbo — Push Update (Auto Date Version & Cloud Build)

echo ============================================================
echo   CDE Turbo — Push Commit to GitHub (Cloud Auto-Build EXE)
echo   Publisher: Muhammad Al-amin ^& Muhammad Hasanat
echo ============================================================
echo.

cd /d "%~dp0"

for /f "delims=" %%D in ('powershell -NoProfile -Command "(Get-Date).ToString('yyyy.MM.dd')"') do set "TODAY_VER=%%D"
echo Auto Release Version (Today's Date): v%TODAY_VER%
echo.
echo Enter your Commit Message (this appears directly in "What's New"!):
set /p COMMIT_MSG="What's New / Commit Message: "
if "%COMMIT_MSG%"=="" (
    echo [ERROR] Please enter a short What's New / Commit Message.
    pause
    exit /b 1
)

echo.
echo [1/2] Staging & committing changes...
git add -A
git commit -m "%COMMIT_MSG%"

echo.
echo [2/2] Pushing to GitHub main (GitHub Actions will auto-build EXE)...
git push -u origin main

if errorlevel 1 (
    echo [ERROR] Git push failed! Check internet or run Push_To_GitHub.bat first.
    pause
    exit /b 1
)

echo.
echo ============================================================
echo   SUCCESS! Pushed to GitHub!
echo   GitHub Actions is building CDE_Turbo_Setup_v%TODAY_VER%.exe
echo   with your commit message in "What's New" (~3 minutes).
echo.
echo   Track live: https://github.com/mdalamins20/CDE-Downloader/actions
echo ============================================================
pause
endlocal
