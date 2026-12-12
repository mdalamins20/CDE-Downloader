; ============================================================================
; CDE Turbo 8x Downloader v3.4 — Ultra-Fast Production Windows Setup (Inno Setup 6)
; Features:
;   - Instant <1s App Startup (ONEDIR layout — zero slow %TEMP% extraction!)
;   - Automatically extracts "CDE_Extension" folder RIGHT NEXT TO this Setup EXE
;     (in whatever folder/drive the user placed & ran the installer!)
;   - Opens the 12-Language Visual Setup Guide (CDE_Setup_Guide.html) on Finish
;     with the exact extracted CDE_Extension folder path pre-filled!
;   - Silent System Tray Auto-Start (--background) on Windows login
;   - Official IDM-Style Multi-Browser Auto-Install via Registry (when Store IDs set)
; ============================================================================

#ifndef MyAppVersion
  #define MyAppVersion "2026.12.12"
#endif

#define MyAppName "CDE Turbo Downloader"
#define MyAppPublisher "Muhammad Al-amin & Muhammad Hasanat"
#define MyAppURL "https://github.com/mdalamins20"
#define MyAppExeName "CDE.exe"

; ── OFFICIAL ZERO-CLICK AUTO-INSTALL STORE IDs (EXACT IDM MECHANISM) ──────
#define CWSExtensionID ""
#define EdgeExtensionID ""

[Setup]
AppId={{C9E4A210-8F34-4D88-B912-CDE708003310}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
DefaultDirName={localappdata}\CDE_Downloader
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=CDE_Turbo_Setup_v{#MyAppVersion}
SetupIconFile=desktop_app\icons\app_icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
WizardStyle=modern
WizardImageFile=installer_assets\wizard_sidebar.bmp
WizardSmallImageFile=installer_assets\wizard_small.bmp
Compression=lzma2/fast
SolidCompression=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Desktop shortcut for CDE Turbo Dashboard"; GroupDescription: "Shortcuts:"
Name: "autostart"; Description: "Start CDE Turbo &silently in System Tray when Windows starts (Recommended)"; GroupDescription: "Background Engine:"
Name: "browserext"; Description: "Extract &CDE_Extension folder next to Setup EXE for easy Browser setup"; GroupDescription: "Browser Extension:"

[Files]
; Instant-startup ONEDIR app (CDE.exe + _internal\ — opens in <1 second on any PC!)
Source: "dist\CDE_App\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
; Permanent backup copy of CDE_Extension inside {app}
Source: "extension\*"; DestDir: "{app}\CDE_Extension"; Flags: ignoreversion recursesubdirs createallsubdirs
; 12-Language Post-Install Visual Setup Guide HTML
Source: "installer_assets\setup_guide.html"; DestDir: "{app}"; DestName: "CDE_Setup_Guide.html"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Comment: "Open CDE Turbo 8x Download Manager"
Name: "{group}\Extension Setup Guide (12 Languages)"; Filename: "{app}\CDE_Setup_Guide.html"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon; Comment: "Open CDE Turbo 8x Download Manager"

[Registry]
; Silent System Tray Auto-Start on Windows Login
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "CDE_Turbo_Downloader"; ValueData: """{app}\{#MyAppExeName}"" --background"; Tasks: autostart; Flags: uninsdeletevalue

; Official IDM-Style External Extension Auto-Install (Chrome, Brave, Opera, Vivaldi, Edge)
#if CWSExtensionID != ""
Root: HKCU; Subkey: "Software\Google\Chrome\Extensions\{#CWSExtensionID}"; ValueType: string; ValueName: "update_url"; ValueData: "https://clients2.google.com/service/update2/crx"; Tasks: browserext; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\BraveSoftware\Brave-Browser\Extensions\{#CWSExtensionID}"; ValueType: string; ValueName: "update_url"; ValueData: "https://clients2.google.com/service/update2/crx"; Tasks: browserext; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Opera Software\Opera Stable\Extensions\{#CWSExtensionID}"; ValueType: string; ValueName: "update_url"; ValueData: "https://clients2.google.com/service/update2/crx"; Tasks: browserext; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Vivaldi\Extensions\{#CWSExtensionID}"; ValueType: string; ValueName: "update_url"; ValueData: "https://clients2.google.com/service/update2/crx"; Tasks: browserext; Flags: uninsdeletekey
#if EdgeExtensionID == ""
Root: HKCU; Subkey: "Software\Microsoft\Edge\Extensions\{#CWSExtensionID}"; ValueType: string; ValueName: "update_url"; ValueData: "https://clients2.google.com/service/update2/crx"; Tasks: browserext; Flags: uninsdeletekey
#endif
#endif

#if EdgeExtensionID != ""
Root: HKCU; Subkey: "Software\Microsoft\Edge\Extensions\{#EdgeExtensionID}"; ValueType: string; ValueName: "update_url"; ValueData: "https://edge.microsoft.com/extensionwebstorebase/v1/crx"; Tasks: browserext; Flags: uninsdeletekey
#endif

[Run]
; 1) Interactive Install: Start CDE Turbo silently in System Tray background immediately (<1s instant launch!)
Filename: "{app}\{#MyAppExeName}"; Parameters: "--background"; Description: "Start CDE Turbo silently in Background (System Tray)"; Flags: nowait postinstall skipifsilent
; 2) Interactive Install: Immediately open the 12-Language Visual Setup Guide HTML in Default Browser on Finish!
Filename: "{app}\CDE_Setup_Guide.html"; Description: "Open Extension Setup Guide (Bengali / English / Hindi / Arabic + 8 more)"; Flags: shellexec nowait postinstall skipifsilent
; 3) Interactive Install: Optional Dashboard open
Filename: "{app}\{#MyAppExeName}"; Description: "Open CDE Turbo Dashboard window now"; Flags: nowait postinstall unchecked skipifsilent
; 4) Silent Auto-Update (/VERYSILENT): Automatically relaunch updated CDE Turbo!
Filename: "{app}\{#MyAppExeName}"; Flags: nowait skipifnotsilent

[UninstallDelete]
Type: files; Name: "{app}\ext_location.txt"
Type: files; Name: "{app}\ext_path.js"
Type: files; Name: "{app}\cws_config.json"
Type: filesandordirs; Name: "{app}\extension"

[Code]
procedure StopRunningCDE();
var
  ResultCode: Integer;
begin
  Exec('taskkill.exe', '/F /IM CDE.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/F /IM CDE_Downloader.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/F /IM CDE_App.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(500);
end;

function InitializeSetup(): Boolean;
begin
  StopRunningCDE();
  Result := True;
end;

function InitializeUninstall(): Boolean;
begin
  StopRunningCDE();
  Result := True;
end;

function CopyDirRecursive(const SrcDir, DstDir: String): Boolean;
var
  ResultCode: Integer;
begin
  Result := False;
  if CompareText(RemoveBackslashUnlessRoot(SrcDir), RemoveBackslashUnlessRoot(DstDir)) = 0 then
  begin
    Result := FileExists(AddBackslash(DstDir) + 'manifest.json');
    Exit;
  end;
  if Exec('xcopy.exe', '"' + SrcDir + '\*" "' + DstDir + '\" /E /I /Y /Q', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
  begin
    if (ResultCode = 0) and FileExists(AddBackslash(DstDir) + 'manifest.json') then
      Result := True;
  end;
end;

function EscapeJsString(const S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '\\', True);
  StringChangeEx(Result, '"', '\"', True);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  AppExtDir, SetupSrcDir, TargetExtDir, FinalExtDir, ExtJsPath, JsPayload, ExtLocFile: String;
  PrevLocBytes: AnsiString;
  PrevExtDir: String;
begin
  if CurStep = ssPostInstall then
  begin
    AppExtDir := ExpandConstant('{app}\CDE_Extension');
    ExtLocFile := ExpandConstant('{app}\ext_location.txt');
    SetupSrcDir := RemoveBackslashUnlessRoot(ExpandConstant('{src}'));
    FinalExtDir := AppExtDir;

    if WizardSilent() then
    begin
      { Silent Auto-Update Mode: sync updated extension files into user's existing CDE_Extension folder! }
      if LoadStringFromFile(ExtLocFile, PrevLocBytes) then
      begin
        PrevExtDir := Trim(String(PrevLocBytes));
        if (PrevExtDir <> '') and DirExists(PrevExtDir) then
        begin
          CopyDirRecursive(AppExtDir, PrevExtDir);
          FinalExtDir := PrevExtDir;
        end;
      end;
    end
    else if WizardIsTaskSelected('browserext') then
    begin
      { Fresh/Manual Install: Extract CDE_Extension folder RIGHT NEXT TO where this Setup EXE lives! }
      TargetExtDir := AddBackslash(SetupSrcDir) + 'CDE_Extension';
      if CopyDirRecursive(AppExtDir, TargetExtDir) then
      begin
        FinalExtDir := TargetExtDir;
      end
      else
      begin
        { Fallback to Desktop if Setup EXE was run from a read-only CD/drive }
        TargetExtDir := AddBackslash(ExpandConstant('{userdesktop}')) + 'CDE_Extension';
        if CopyDirRecursive(AppExtDir, TargetExtDir) then
          FinalExtDir := TargetExtDir;
      end;
    end;

    { Save the exact CDE_Extension location for CDE.exe (UTF-8) }
    SaveStringToFile(ExtLocFile, Utf8Encode(FinalExtDir), False);

    { Save Store ID config if configured }
    if '{#CWSExtensionID}' <> '' then
      SaveStringToFile(ExpandConstant('{app}\cws_config.json'), Utf8Encode('{"cws_extension_id":"{#CWSExtensionID}"}'), False);

    { Write UTF-8 ext_path.js cleanly so CDE_Setup_Guide.html stays 100% untouched UTF-8! }
    ExtJsPath := ExpandConstant('{app}\ext_path.js');
    JsPayload := 'window.CDE_EXT_PATH = "' + EscapeJsString(FinalExtDir) + '";';
    SaveStringToFile(ExtJsPath, Utf8Encode(JsPayload), False);
  end;
end;
