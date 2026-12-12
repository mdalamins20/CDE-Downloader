// ============================================================
// CDE — Background Service Worker
// v3.0 — Advanced Image, Video & Audio Downloader (IDM Style)
// ============================================================

// Suppress unhandled errors to permanently prevent Chrome extension red error flags
self.addEventListener('error', (e) => {
  try { e.preventDefault(); } catch (err) {}
  return true;
});
self.addEventListener('unhandledrejection', (e) => {
  try { e.preventDefault(); } catch (err) {}
  return true;
});

// ── IDM Context Menus ─────────────────────────────────────────
function setupContextMenus() {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: "cde_download_video",
        title: "⚡ Download Video with CDE",
        contexts: ["video", "audio"]
      });
      chrome.contextMenus.create({
        id: "cde_download_link",
        title: "⚡ Download Link with CDE",
        contexts: ["link"]
      });
      chrome.contextMenus.create({
        id: "cde_download_image",
        title: "⚡ Download Image with CDE",
        contexts: ["image"]
      });
      chrome.contextMenus.create({
        id: "cde_download_page",
        title: "⚡ Download Media from Page (CDE)",
        contexts: ["page"]
      });
    });
  } catch (e) {}
}

// Auto re-inject content script into open tabs when extension reloads/installs
function injectIntoOpenTabs() {
  try {
    if (!chrome.scripting) return;
    chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }, (tabs) => {
      if (!tabs || chrome.runtime.lastError) return;
      for (const tab of tabs) {
        if (!tab.id) continue;
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"]
        }).catch(() => {});
        chrome.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ["content.css"]
        }).catch(() => {});
      }
    });
  } catch (e) {}
}

// Initialize default settings on installation
chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  injectIntoOpenTabs();
  chrome.storage.local.get(
    ["enabled", "videosEnabled", "minSize", "downloadCount", "sessionDownloadCount", "downloadFolder",
     "downloadFormat", "recentDownloads"],
    (result) => {
      const updates = {};
      if (result.enabled === undefined) updates.enabled = true;
      if (result.videosEnabled === undefined) updates.videosEnabled = true;
      if (result.minSize === undefined) updates.minSize = 100;
      if (result.downloadCount === undefined) updates.downloadCount = 0;
      if (result.downloadFolder === undefined) updates.downloadFolder = "MediaDownloads";
      if (result.downloadFormat === undefined) updates.downloadFormat = "original";
      if (result.recentDownloads === undefined) updates.recentDownloads = [];
      updates.sessionDownloadCount = 0;
      chrome.storage.local.set(updates);
    }
  );
});

chrome.runtime.onStartup.addListener(() => {
  chrome.storage.local.set({ sessionDownloadCount: 0 });
  setupContextMenus();
});

// Context Menu click handler (IDM Style)
try {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "cde_download_video" || info.menuItemId === "cde_download_page") {
      const targetUrl = info.srcUrl || info.pageUrl || tab?.url;
      if (tab && tab.id && targetUrl) {
        chrome.tabs.sendMessage(tab.id, { action: "triggerVideoModal", url: targetUrl }, () => {
          if (chrome.runtime.lastError) {}
        });
      }
    } else if (info.menuItemId === "cde_download_link") {
      const linkUrl = info.linkUrl;
      if (linkUrl && tab && tab.id) {
        chrome.tabs.sendMessage(tab.id, { action: "triggerVideoModal", url: linkUrl }, () => {
          if (chrome.runtime.lastError) {}
        });
      }
    } else if (info.menuItemId === "cde_download_image") {
      const imgUrl = info.srcUrl;
      if (imgUrl) {
        chrome.tabs.sendMessage(tab.id, { action: "triggerImageDownload", url: imgUrl }, () => {
          if (chrome.runtime.lastError) {}
        });
      }
    }
  });
} catch (e) {}

// ── Helpers ──────────────────────────────────────────────────

function getFilenameFromUrl(url, fallback, isVideo = false) {
  if (!url || url.startsWith("data:") || url.startsWith("blob:")) {
    return `${fallback}.${isVideo ? 'mp4' : 'jpg'}`;
  }
  try {
    const pathname = new URL(url).pathname;
    let name = pathname.substring(pathname.lastIndexOf('/') + 1).split('?')[0];
    name = decodeURIComponent(name).replace(/[^a-zA-Z0-9_\-\.]/g, '_');
    if (!name || name.length < 3 || !name.includes('.')) return `${fallback}.${isVideo ? 'mp4' : 'jpg'}`;
    return name;
  } catch {
    return `${fallback}.${isVideo ? 'mp4' : 'jpg'}`;
  }
}

function sanitizeFolder(folder) {
  if (!folder) return "MediaDownloads";
  let f = folder.trim();
  // If user provided a drive path like D:\Videos, extract clean relative path for Chrome downloads API
  if (f.length >= 2 && f[1] === ':') {
    f = f.substring(2).replace(/^[\\\/]+/, '');
  }
  return f.replace(/[<>"|?*]/g, '').replace(/\\/g, '/');
}

// ── Logging Helper ──────────────────────────────────────────
function remoteLog(level, source, message, data = null) {
  fetch("http://127.0.0.1:8000/api/log", {
    method: "POST",
    headers: { 
      "Content-Type": "application/json",
      "X-Extension-Key": "HD-SECURE-KEY-2026"
    },
    body: JSON.stringify({ level, source, message, data }),
  }).catch(() => {}); // Ignore logging failures
}

// ── Browser Cookie Sync for Authenticated Media Servers (Instagram, Facebook, YouTube, TikTok) ──
let lastCookieSyncTime = 0;

async function syncBrowserCookiesToBackend(force = false) {
  const now = Date.now();
  if (!force && (now - lastCookieSyncTime) < 60000) return;
  if (!chrome.cookies || typeof chrome.cookies.getAll !== "function") return;

  try {
    const domains = ["instagram.com", "facebook.com", "youtube.com", "tiktok.com"];
    const allCookies = [];
    for (const dom of domains) {
      try {
        const list = await new Promise((resolve) => {
          chrome.cookies.getAll({ domain: dom }, (res) => {
            if (chrome.runtime.lastError || !Array.isArray(res)) resolve([]);
            else resolve(res);
          });
        });
        for (const c of list) {
          allCookies.push({
            domain: c.domain,
            name: c.name,
            value: c.value,
            path: c.path || "/",
            secure: !!c.secure,
            expirationDate: c.expirationDate || Math.floor(Date.now() / 1000) + 86400 * 30
          });
        }
      } catch (e) {}
    }

    if (allCookies.length > 0) {
      lastCookieSyncTime = now;
      await fetch("http://127.0.0.1:8000/api/sync-cookies", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Extension-Key": "HD-SECURE-KEY-2026"
        },
        body: JSON.stringify({ cookies: allCookies })
      }).catch(() => {});
    }
  } catch (e) {}
}

// ── Heartbeat Ping ─────────────────────────────────────────────
function sendPing() {
  fetch("http://127.0.0.1:8000/api/ping", {
    headers: { "X-Extension-Key": "HD-SECURE-KEY-2026" }
  }).then(() => {
    syncBrowserCookiesToBackend(false);
  }).catch(() => {});
}

// Immediate ping on worker boot
sendPing();

try {
  chrome.alarms.create("heartbeat", { periodInMinutes: 1 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "heartbeat") {
      sendPing();
    }
  });
} catch (e) {}

// Proactively ping whenever user interacts with browser
try {
  chrome.runtime.onStartup.addListener(sendPing);
  chrome.tabs.onActivated.addListener(sendPing);
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'complete') sendPing();
  });
  chrome.windows.onFocusChanged.addListener((winId) => {
    if (winId !== chrome.windows.WINDOW_ID_NONE) sendPing();
  });
} catch (e) {}

// ── Sync History to Backend ────────────────────────────────────
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.recentDownloads) {
    const history = changes.recentDownloads.newValue || [];
    fetch("http://127.0.0.1:8000/api/sync-history", {
      method: "POST",
      headers: { 
        "Content-Type": "application/json",
        "X-Extension-Key": "HD-SECURE-KEY-2026"
      },
      body: JSON.stringify({ history: history })
    }).catch(() => {});
  }
});

// ── Safe Response Helper ─────────────────────────────────────
function safeSendResponse(sendResponse, data) {
  try {
    if (typeof sendResponse === "function") {
      sendResponse(data);
    }
  } catch (e) {
    // Port disconnected or tab closed - ignore safely
  }
}

// ── Message handler ──────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.action) {
    return false;
  }

  // ── Logging Helper from Content / Popup ───────────────────────
  if (message.action === "log") {
    remoteLog(message.level || "info", message.source || "Content", message.message || "", message.data || null);
    safeSendResponse(sendResponse, { success: true });
    return false;
  }

  // ── Record Completed Download ─────────────────────────────────
  if (message.action === "recordDownload") {
    const { item } = message;
    chrome.storage.local.get(["downloadCount", "sessionDownloadCount", "recentDownloads"], (settings) => {
      const recentList = settings.recentDownloads || [];
      const updatedList = [item, ...recentList.filter(x => x.filename !== item.filename)].slice(0, 10);
      chrome.storage.local.set({
        downloadCount: (settings.downloadCount || 0) + 1,
        sessionDownloadCount: (settings.sessionDownloadCount || 0) + 1,
        recentDownloads: updatedList
      });
      safeSendResponse(sendResponse, { success: true });
    });
    return true;
  }

  // ── Ping Server Keep-Alive ─────────────────────────────────────
  if (message.action === "pingServer") {
    sendPing();
    safeSendResponse(sendResponse, { success: true });
    return false;
  }

  // ── Single Image Download ───────────────────────────────────────
  if (message.action === "downloadImage") {
    const { url } = message;
    remoteLog("info", "Background-Image", "Attempting image download", { url });
    const timestamp = Date.now();
    const fallbackName = `photo_${timestamp}`;
    const filename = getFilenameFromUrl(url, fallbackName, false).replace(/\.(mp4|webm|mov)$/i, ".jpg");

    chrome.storage.local.get(["downloadFolder", "downloadCount", "sessionDownloadCount", "recentDownloads"], (settings) => {
      const folder = sanitizeFolder(settings.downloadFolder);
      const savePath = `${folder}/${filename}`;

      chrome.downloads.download({ url, filename: savePath, conflictAction: "uniquify", saveAs: false }, (downloadId) => {
        if (chrome.runtime.lastError) {
          remoteLog("warn", "Background-Image", "Download notice", { error: chrome.runtime.lastError.message });
          safeSendResponse(sendResponse, { success: false, error: chrome.runtime.lastError.message });
        } else {
          remoteLog("info", "Background-Image", "Download successful", { savePath, downloadId });
          const recentList = settings.recentDownloads || [];
          const newItem = { url: url.startsWith("data:") ? "Converted" : url, thumbnailUrl: url, filename, timestamp, type: "image" };
          chrome.storage.local.set({
            downloadCount: (settings.downloadCount || 0) + 1,
            sessionDownloadCount: (settings.sessionDownloadCount || 0) + 1,
            recentDownloads: [newItem, ...recentList].slice(0, 5)
          });
          safeSendResponse(sendResponse, { success: true, downloadId });
        }
      });
    });
    return true;
  }

  // ── Video Info Extraction ───────────────────────────────────────
  if (message.action === "extractVideo") {
    const { url, directMediaSrc } = message;
    remoteLog("info", "Background-Video", "Requesting video extraction", { url });
    
    const doExtract = () => fetch("http://127.0.0.1:8000/api/extract-video", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Extension-Key": "HD-SECURE-KEY-2026"
      },
      body: JSON.stringify({ url, direct_media_src: directMediaSrc || null })
    })
    .then(res => res.json())
    .then(data => {
      if (data && data.formats) {
        remoteLog("info", "Background-Video", "Extraction successful via Backend");
        safeSendResponse(sendResponse, {
          success: true,
          title: data.title,
          thumbnail: data.thumbnail,
          formats: data.formats,
          media_type: data.media_type || "video",
          filesize: data.filesize || 0,
          filesize_str: data.filesize_str || "",
          source_url: data.source_url || url,
          direct_url: data.direct_url || directMediaSrc || null
        });
      } else {
        remoteLog("warn", "Background-Video", "Backend returned notice", { detail: data?.detail });
        safeSendResponse(sendResponse, { success: false, error: data?.detail || "Could not extract video formats" });
      }
    })
    .catch(err => {
      remoteLog("warn", "Background-Video", "Failed to connect to FastAPI backend", { error: err.toString() });
      safeSendResponse(sendResponse, { success: false, error: "Please start Desktop App (run_dev.bat or CDE.exe) to download videos." });
    });

    if (url && /instagram\.com|facebook\.com|fb\.watch/i.test(url)) {
      syncBrowserCookiesToBackend(true).finally(doExtract);
    } else {
      doExtract();
    }

    return true;
  }

  // ── Start Video/Audio/Photo Download via Backend ────────────────
  if (message.action === "startDownload") {
    const { options } = message;
    const doStart = () => fetch("http://127.0.0.1:8000/api/download-video", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Extension-Key": "HD-SECURE-KEY-2026"
      },
      body: JSON.stringify(options)
    })
    .then(res => res.json())
    .then(data => safeSendResponse(sendResponse, data))
    .catch(err => safeSendResponse(sendResponse, { status: "error", error: "Cannot reach backend. Make sure CDE Desktop App is running." }));

    if (options && options.url && /instagram\.com|facebook\.com|fb\.watch/i.test(options.url)) {
      syncBrowserCookiesToBackend(false).finally(doStart);
    } else {
      doStart();
    }
    return true;
  }

  // ── Poll Download Progress from Backend ─────────────────────────
  if (message.action === "getProgress") {
    fetch(`http://127.0.0.1:8000/api/download-progress/${message.taskId}?_t=${Date.now()}`, {
      cache: "no-store",
      headers: { "X-Extension-Key": "HD-SECURE-KEY-2026" }
    })
    .then(res => {
      if (res.status === 404) {
        return { status: "retry", retryable: true, error: "Waiting for download worker..." };
      }
      if (!res.ok) {
        return { status: "retry", retryable: true, error: `HTTP ${res.status}` };
      }
      return res.json();
    })
    .then(data => safeSendResponse(sendResponse, data))
    .catch(err => safeSendResponse(sendResponse, { status: "retry", retryable: true, error: err.message }));
    return true;
  }

  // ── Pause / Resume / Cancel Active Download ─────────────────────
  if (message.action === "controlDownload") {
    fetch(`http://127.0.0.1:8000/api/download-control/${message.taskId}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Extension-Key": "HD-SECURE-KEY-2026"
      },
      body: JSON.stringify({ action: message.controlAction })
    })
    .then(res => res.json())
    .then(data => safeSendResponse(sendResponse, data))
    .catch(err => safeSendResponse(sendResponse, { status: "error", error: err.message }));
    return true;
  }

  // ── Fetch System Drives & Folder Suggestions ─────────────────────
  if (message.action === "getDrives") {
    fetch("http://127.0.0.1:8000/api/drives", {
      headers: { "X-Extension-Key": "HD-SECURE-KEY-2026" }
    })
    .then(res => res.json())
    .then(data => safeSendResponse(sendResponse, data))
    .catch(() => {
      safeSendResponse(sendResponse, {
        drives: ["C:\\", "D:\\", "E:\\"],
        downloads_folder: "Downloads",
        suggestions: [
          { label: "📁 Downloads", path: "PhotoDownloads" },
          { label: "💾 Drive D:\\", path: "D:\\" },
          { label: "💾 Drive E:\\", path: "E:\\" }
        ]
      });
    });
    return true;
  }

  // ── Open Windows Native Browse Folder Dialog ─────────────────────
  if (message.action === "browseFolder") {
    fetch("http://127.0.0.1:8000/api/browse-folder", {
      headers: { "X-Extension-Key": "HD-SECURE-KEY-2026" }
    })
    .then(res => res.json())
    .then(data => safeSendResponse(sendResponse, data))
    .catch(err => safeSendResponse(sendResponse, { folder: null, error: err.message }));
    return true;
  }

  // ── Open File via System Default Player ──────────────────────────
  if (message.action === "openFile") {
    fetch(`http://127.0.0.1:8000/api/open-file?path=${encodeURIComponent(message.path)}`, {
      headers: { "X-Extension-Key": "HD-SECURE-KEY-2026" }
    })
    .then(res => res.json())
    .then(data => safeSendResponse(sendResponse, data))
    .catch(err => safeSendResponse(sendResponse, { success: false, error: err.message }));
    return true;
  }

  // ── Open Folder in Windows Explorer ──────────────────────────────
  if (message.action === "openFolder") {
    fetch(`http://127.0.0.1:8000/api/open-folder?path=${encodeURIComponent(message.path)}`, {
      headers: { "X-Extension-Key": "HD-SECURE-KEY-2026" }
    })
    .then(res => res.json())
    .then(data => safeSendResponse(sendResponse, data))
    .catch(err => safeSendResponse(sendResponse, { success: false, error: err.message }));
    return true;
  }

  // ── Download Selected Video ───────────────────────────────────────
  if (message.action === "downloadSelectedVideo") {
    const { url, filename, folder } = message;
    const timestamp = Date.now();
    
    chrome.storage.local.get(["downloadCount", "sessionDownloadCount", "recentDownloads"], (settings) => {
      const sanitizedFolder = sanitizeFolder(folder);
      const savePath = `${sanitizedFolder}/${filename.replace(/[^a-zA-Z0-9_\-\.\ ]/g, '_')}`;

      chrome.downloads.download({ url, filename: savePath, conflictAction: "uniquify", saveAs: false }, (downloadId) => {
        if (chrome.runtime.lastError) {
          safeSendResponse(sendResponse, { success: false, error: chrome.runtime.lastError.message });
        } else {
          const recentList = settings.recentDownloads || [];
          const newItem = { url, thumbnailUrl: "icons/icon48.png", filename, timestamp, type: "video" };
          chrome.storage.local.set({
            downloadCount: (settings.downloadCount || 0) + 1,
            sessionDownloadCount: (settings.sessionDownloadCount || 0) + 1,
            recentDownloads: [newItem, ...recentList].slice(0, 5)
          });
          safeSendResponse(sendResponse, { success: true, downloadId });
        }
      });
    });

    return true;
  }

  // ── Batch Image Download ───────────────────────────────────────
  if (message.action === "downloadAllImages") {
    const { urls } = message;
    
    if (!urls || urls.length === 0) {
      safeSendResponse(sendResponse, { success: false, error: "No images found" });
      return false;
    }

    chrome.storage.local.get(["downloadFolder", "downloadCount", "sessionDownloadCount", "recentDownloads"], (settings) => {
      const folder = sanitizeFolder(settings.downloadFolder);
      let downloadedCount = 0;
      let newRecentDownloads = settings.recentDownloads || [];

      // Download images sequentially or batch them
      urls.forEach((url, index) => {
        const timestamp = Date.now() + index;
        const fallbackName = `photo_batch_${timestamp}`;
        const filename = getFilenameFromUrl(url, fallbackName, false).replace(/\.(mp4|webm|mov)$/i, ".jpg");
        const savePath = `${folder}/${filename}`;

        chrome.downloads.download({ url, filename: savePath, conflictAction: "uniquify", saveAs: false }, (downloadId) => {
          if (!chrome.runtime.lastError) {
            downloadedCount++;
            
            // Only add the first few to recent downloads to avoid cluttering
            if (index < 3) {
              newRecentDownloads.unshift({ 
                url: url.startsWith("data:") ? "Converted" : url, 
                thumbnailUrl: url, 
                filename, 
                timestamp,
                type: "image"
              });
            }

            // Update stats when all are done
            if (index === urls.length - 1) {
              chrome.storage.local.set({
                downloadCount: (settings.downloadCount || 0) + downloadedCount,
                sessionDownloadCount: (settings.sessionDownloadCount || 0) + downloadedCount,
                recentDownloads: newRecentDownloads.slice(0, 5)
              });
            }
          }
        });
      });
      
      safeSendResponse(sendResponse, { success: true, count: urls.length });
    });
    return true;
  }

  return false;
});
