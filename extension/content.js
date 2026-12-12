// ============================================================
// CDE — Content Script
// v3.0 — High Speed Universal Media Downloader (IDM Style)
// ============================================================

(function () {
  try {
    if (window.hasCdeDownloaderInjected && chrome?.runtime?.id) return;
  } catch (e) {}
  window.hasCdeDownloaderInjected = true;

  // Clean up any old detached UI elements from previous invalidated instances
  try {
    const oldP = document.querySelector(".photo-downloader-btn");
    if (oldP) oldP.remove();
    const oldV = document.querySelector(".video-downloader-btn");
    if (oldV) oldV.remove();
    const oldM = document.querySelector("#cde-video-modal-overlay");
    if (oldM) oldM.remove();
  } catch (e) {}

  // Global exception suppression to prevent Chrome extension errors
  window.addEventListener('error', (e) => {
    try {
      if (chrome?.runtime?.id && e.filename && e.filename.includes(chrome.runtime.id)) {
        e.preventDefault();
      }
    } catch (err) {}
  });
  window.addEventListener('unhandledrejection', (e) => {
    try { e.preventDefault(); } catch (err) {}
  });

  // Safe messaging to prevent "Unchecked runtime.lastError" and handle context invalidation
  function safeSendMessage(msg, callback) {
    try {
      if (!chrome?.runtime?.id) {
        if (callback) callback({ error: "Extension was reloaded. Please refresh this tab (F5).", contextInvalidated: true, success: false });
        return;
      }
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          const err = chrome.runtime.lastError.message || "";
          const isInvalidated = err.includes("Extension context invalidated");
          const displayErr = isInvalidated ? "Extension was reloaded. Please refresh this tab (F5)." : err;
          if (callback) callback({ error: displayErr, contextInvalidated: isInvalidated, success: false });
          return;
        }
        if (callback) callback(response);
      });
    } catch (err) {
      const isInvalidated = (err.message || "").includes("Extension context invalidated");
      const displayErr = isInvalidated ? "Extension was reloaded. Please refresh this tab (F5)." : err.message;
      if (callback) callback({ error: displayErr, contextInvalidated: isInvalidated, success: false });
    }
  }

  function remoteLog(level, source, message, data = null) {
    safeSendMessage({ action: "log", level, source, message, data });
  }

  // Wake up background worker and ping backend when page loads
  safeSendMessage({ action: "pingServer" });

  let isEnabled = true;
  let isVideoEnabled = true;
  let minSize = 100;
  let downloadFormat = "original";

  let activeMedia = null;
  let hoverTimeout = null;
  let photoButton = null;
  let videoButton = null;

  let mouseX = 0;
  let mouseY = 0;

  // Unique CDE Logo-Themed SVG Icons
  const photoIconSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="cde-photo-dl-svg">
      <defs>
        <linearGradient id="cdePhotoArrow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFFFFF"/>
          <stop offset="100%" stop-color="#38D6FF"/>
        </linearGradient>
        <linearGradient id="cdePhotoTray" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#FFD000"/>
          <stop offset="100%" stop-color="#FF8C00"/>
        </linearGradient>
      </defs>
      <path d="M12 3.2v11.3m0 0l-4.2-4.1M12 14.5l4.2-4.1" fill="none" stroke="url(#cdePhotoArrow)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M4.5 15.6v2.6A2.3 2.3 0 0 0 6.8 20.5h10.4a2.3 2.3 0 0 0 2.3-2.3v-2.6" fill="none" stroke="url(#cdePhotoTray)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;

  const videoIconSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="cde-video-turbo-svg">
      <defs>
        <linearGradient id="cdeVidRing" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#00D4FF"/>
          <stop offset="50%" stop-color="#FFD000"/>
          <stop offset="100%" stop-color="#FF5E1A"/>
        </linearGradient>
        <linearGradient id="cdeVidBolt" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFE047"/>
          <stop offset="100%" stop-color="#FF8C00"/>
        </linearGradient>
      </defs>
      <rect x="1.8" y="1.8" width="20.4" height="20.4" rx="6.2" fill="rgba(0, 180, 255, 0.16)" stroke="url(#cdeVidRing)" stroke-width="1.9"/>
      <polygon points="8.2,7.2 14.8,11.2 8.2,15.2" fill="#FFFFFF"/>
      <path d="M16.8 6.5v7.2m0 0l-2.3-2.2m2.3 2.2l2.3-2.2" fill="none" stroke="url(#cdeVidBolt)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M6.8 18.2h10.4" fill="none" stroke="#00D4FF" stroke-width="2" stroke-linecap="round"/>
    </svg>
  `;

  const defaultVideoBtnMarkup = `${videoIconSvg}<span class="cde-vbtn-label">Download Video</span><span class="cde-vbtn-turbo">8x</span>`;

  const successIconSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  `;

  const errorIconSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  `;

  // Read initial configuration
  chrome.storage.local.get(["enabled", "videosEnabled", "minSize", "downloadFormat"], (result) => {
    isEnabled = result.enabled !== false;
    isVideoEnabled = result.videosEnabled !== false;
    minSize = result.minSize !== undefined ? result.minSize : 100;
    downloadFormat = result.downloadFormat || "original";
    createDownloadButtons();
  });

  // Storage listener
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      if (changes.enabled !== undefined) isEnabled = changes.enabled.newValue;
      if (changes.videosEnabled !== undefined) isVideoEnabled = changes.videosEnabled.newValue;
      if (changes.minSize !== undefined) minSize = changes.minSize.newValue;
      if (changes.downloadFormat !== undefined) downloadFormat = changes.downloadFormat.newValue;
      if (!isEnabled && !isVideoEnabled) hideButtons();
    }
  });

  // Keep-alive ping occasionally from active tabs
  setInterval(() => {
    if (document.visibilityState === 'visible') {
      safeSendMessage({ action: "pingServer" });
    }
  }, 45000);

  // Create UI buttons
  function createDownloadButtons() {
    if (photoButton && videoButton) return;

    // Photo download button (CDE Logo-Themed Bold Download Badge)
    photoButton = document.createElement("button");
    photoButton.className = "photo-downloader-btn";
    photoButton.innerHTML = photoIconSvg;
    photoButton.setAttribute("title", "Download Photo (CDE HD)");
    document.body.appendChild(photoButton);

    // Video download button (CDE Turbo Unique Floating Pill)
    videoButton = document.createElement("button");
    videoButton.className = "video-downloader-btn";
    videoButton.innerHTML = defaultVideoBtnMarkup;
    videoButton.setAttribute("title", "Download Video (CDE 8x Turbo)");
    document.body.appendChild(videoButton);

    // Event listener: Photo Button Click
    photoButton.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (!activeMedia || !activeMedia.imageEl) return;

      const highQualityUrl = getHighQualityImageUrl(activeMedia.imageEl);
      if (!highQualityUrl) return;

      const triggerDownload = (urlToDownload) => {
        safeSendMessage(
          { action: "downloadImage", url: urlToDownload },
          (response) => {
            if (response && response.success) {
              setButtonState(photoButton, "success", photoIconSvg);
            } else if (response?.contextInvalidated) {
              showToast("⚠️ CDE Extension আপডেট হয়েছে! ১ সেকেন্ডে পেজ রিফ্রেশ হচ্ছে...", 3000);
              setTimeout(() => { window.location.reload(); }, 1200);
            } else {
              fallbackDownload(urlToDownload, photoButton, photoIconSvg);
            }
          }
        );
      };

      if (downloadFormat !== "original" && !highQualityUrl.startsWith("data:")) {
        photoButton.style.opacity = "0.6";
        convertImageFormat(highQualityUrl, downloadFormat, (convertedUrl) => {
          photoButton.style.opacity = "1";
          triggerDownload(convertedUrl || highQualityUrl);
        });
      } else {
        triggerDownload(highQualityUrl);
      }
    });

    // Event listener: Video Button Click
    videoButton.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (!activeMedia || !activeMedia.videoUrl) return;

      const canonicalPageUrl = getCanonicalPlayingPageUrl();
      let videoTargetUrl = activeMedia.videoUrl;
      // On dedicated watch/reel pages (YouTube/Facebook/Instagram/TikTok), lock to the playing page URL
      // so hovering sidebar recommendations or caption hashtags NEVER downloads the wrong video!
      if (canonicalPageUrl) {
        const isYoutubePage = /youtube\.com\/(watch|shorts|live)/.test(window.location.href);
        const isMainPlayer = activeMedia.targetRectEl && (
          activeMedia.targetRectEl.tagName === "VIDEO" ||
          activeMedia.targetRectEl.closest?.('#movie_player, .html5-video-player, ytd-player, ytd-shorts') ||
          !activeMedia.targetRectEl.closest?.('ytd-compact-video-renderer, ytd-rich-item-renderer')
        );
        if (isYoutubePage ? (isMainPlayer || isAnyVideoPlaying()) : true) {
          videoTargetUrl = canonicalPageUrl;
        }
      }

      let directSrc = activeMedia.directMediaSrc || null;
      if (directSrc && isImageMediaUrl(directSrc)) {
        directSrc = null;
      }
      if (!directSrc) {
        directSrc = extractDirectCdnStreamFromPage(activeMedia.targetRectEl || document.querySelector("video"));
      }
      if (directSrc && isImageMediaUrl(directSrc)) {
        directSrc = null;
      }
      if (isBareHomepage(videoTargetUrl) && directSrc) {
        videoTargetUrl = directSrc;
      }
      videoButton.classList.add("loading");

      safeSendMessage(
        { action: "extractVideo", url: videoTargetUrl, directMediaSrc: directSrc },
        (response) => {
          videoButton.classList.remove("loading");
          const defaultVideoHtml = defaultVideoBtnMarkup;
          if (response && response.success && response.formats && response.formats.length > 0) {
            remoteLog("info", "Content-Video", "Formats extracted", { count: response.formats.length, url: videoTargetUrl });
            showIdmQualityDropdown(response.title, response.formats, videoTargetUrl, response.thumbnail, response.direct_url || directSrc, response.media_type || "video");
          } else if (directSrc && !isImageMediaUrl(directSrc)) {
            remoteLog("info", "Content-Video", "Using direct CDN stream fallback");
            showIdmQualityDropdown(document.title || "Video Download", [
              { format_id: "best", label: "MP4 file, Best Quality (8x Turbo HD)", height: 1080, filesize_str: "" },
              { format_id: "bestaudio", label: "MP3 Audio Only", height: -1, filesize_str: "" }
            ], videoTargetUrl, "", directSrc, "video");
          } else {
            const errMsg = response?.error || "Could not extract video";
            setButtonState(videoButton, "error", defaultVideoHtml);
            if (response?.contextInvalidated) {
              showToast("⚠️ CDE Extension আপডেট হয়েছে! ১ সেকেন্ডে পেজ রিফ্রেশ হচ্ছে...", 3000);
              setTimeout(() => { window.location.reload(); }, 1200);
            } else {
              showToast("Notice: " + errMsg);
            }
          }
        }
      );
    });

    // Hover timer clearance
    [photoButton, videoButton].forEach(btn => {
      btn.addEventListener("mouseenter", () => {
        if (hoverTimeout) {
          clearTimeout(hoverTimeout);
          hoverTimeout = null;
        }
      });
      btn.addEventListener("mouseleave", () => {
        startHideTimer();
      });
    });
  }

  // Fallback download using client-side element
  function fallbackDownload(url, btn, originalSvg) {
    try {
      fetch(url)
        .then(response => response.blob())
        .then(blob => {
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = `media_${Date.now()}.jpg`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(blobUrl);
          setButtonState(btn, "success", originalSvg);
        })
        .catch(() => {
          setButtonState(btn, "error", originalSvg);
        });
    } catch {
      setButtonState(btn, "error", originalSvg);
    }
  }

  // Strict guard: never treat image/thumbnail CDN URLs (e.g. Facebook scontent .jpg) as video streams
  function isImageMediaUrl(url) {
    if (!url || typeof url !== "string") return true;
    const low = url.toLowerCase();
    const pathOnly = low.split("?")[0];
    if (/\.(jpg|jpeg|png|webp|gif|avif|svg|ico|bmp)$/.test(pathOnly)) return true;
    if (low.includes("scontent.") || low.includes("dst-jpg") || low.includes("ytimg.com") || low.includes("ggpht.com")) return true;
    if (/\/t15\.|\/t51\.|\/t39\.30808|\/t45\./.test(low)) return true;
    return false;
  }

  // Strict validator for real Facebook video/reel links (rejects /reel/hashtag/, /search/, comments, etc.)
  function isValidFacebookVideoUrl(url) {
    if (!url || typeof url !== "string") return false;
    const low = url.toLowerCase();
    if (!low.includes("facebook.com") && !low.includes("fb.watch")) return false;
    if (
      low.includes("/hashtag") ||
      low.includes("/search") ||
      low.includes("/login") ||
      low.includes("/photo") ||
      low.includes("comment_id=") ||
      low.includes("/profile.php")
    ) {
      return false;
    }
    if (/fb\.watch\/[a-z0-9_-]+/i.test(url)) return true;
    if (/facebook\.com\/(?:reel|reels)\/\d+/i.test(url)) return true;
    if (/facebook\.com\/[^/]+\/videos\/\d+/i.test(url)) return true;
    if (/facebook\.com\/videos\/\d+/i.test(url)) return true;
    if (/facebook\.com\/watch\/?\?.*v=\d+/i.test(url)) return true;
    if (/facebook\.com\/share\/[vr]\//i.test(url)) return true;
    return false;
  }

  // Canonical URL of the currently playing dedicated video/reel page
  function getCanonicalPlayingPageUrl() {
    try {
      const loc = window.location.href;
      const u = new URL(loc);
      const host = u.hostname.toLowerCase();

      // YouTube Watch / Shorts / Live
      if (host.includes("youtube.com")) {
        if (u.pathname === "/watch" && u.searchParams.get("v")) {
          return `https://www.youtube.com/watch?v=${u.searchParams.get("v")}`;
        }
        const shortM = u.pathname.match(/^\/(shorts|live)\/([a-zA-Z0-9_-]{6,})/);
        if (shortM) {
          return `https://www.youtube.com/${shortM[1]}/${shortM[2]}`;
        }
      }

      // Facebook Reel / Watch / Video
      if (host.includes("facebook.com") || host.includes("fb.watch")) {
        if (isValidFacebookVideoUrl(loc)) {
          return loc.split("#")[0];
        }
      }

      // Instagram Reel / Post / TV
      if (host.includes("instagram.com")) {
        const igM = u.pathname.match(/^\/(?:[^/]+\/)?(reel|reels|p|tv)\/([a-zA-Z0-9_-]+)/);
        if (igM) {
          return `https://www.instagram.com/${igM[1]}/${igM[2]}/`;
        }
      }

      // TikTok Video
      if (host.includes("tiktok.com") && /\/video\/\d+/.test(u.pathname)) {
        return `${u.origin}${u.pathname}`;
      }
    } catch (e) {}
    return null;
  }

  function truncateDisplayUrl(u, maxLen = 62) {
    if (!u || typeof u !== "string") return "";
    return u.length > maxLen ? u.slice(0, maxLen - 3) + "..." : u;
  }

  // Extract direct high-speed CDN video stream from DOM, JSON scripts, and full media resources
  function extractDirectCdnStreamFromPage(videoEl) {
    try {
      // On YouTube, NEVER scrape random DOM/Performance URLs — yt-dlp HLS 8-thread handles exact playing video cleanly
      if (/youtube\.com|youtu\.be/i.test(window.location.hostname)) {
        return null;
      }

      // 1. Direct src attribute on <video> or <source> (ignoring blob:, images, and embed URLs)
      if (videoEl) {
        const vSrc = videoEl.currentSrc || videoEl.src;
        if (vSrc && vSrc.startsWith("http") && !vSrc.startsWith("blob:") && !vSrc.includes("facebook.com/v/") && !isImageMediaUrl(vSrc)) {
          return vSrc;
        }
        const srcTag = videoEl.querySelector("source[src^='http']");
        if (srcTag && srcTag.src && !srcTag.src.startsWith("blob:") && !srcTag.src.includes("facebook.com/v/") && !isImageMediaUrl(srcTag.src)) {
          return srcTag.src;
        }
      }

      // 2. Scrape inline JSON or scripts for playable HD URLs (Facebook/Instagram/TikTok)
      const scripts = document.querySelectorAll("script:not([src])");
      for (let s of scripts) {
        const txt = s.textContent || "";
        if (txt.includes("browser_native_hd_url") || txt.includes("playable_url_quality_hd") || txt.includes("playable_url") || txt.includes("browser_native_sd_url")) {
          const m = txt.match(/"(?:browser_native_hd_url|playable_url_quality_hd|playable_url|browser_native_sd_url)"\s*:\s*"([^"]+)"/);
          if (m && m[1]) {
            const cleanUrl = m[1].replace(/\\u0026/g, "&").replace(/\\\//g, "/").replace(/&amp;/g, "&");
            if (cleanUrl.startsWith("http") && !cleanUrl.includes("facebook.com/v/") && !isImageMediaUrl(cleanUrl)) {
              return cleanUrl;
            }
          }
        }
      }

      // 3. Performance API: capture active high-speed CDN video stream loaded by Chrome (strictly excluding images & partial chunks)
      if (window.performance && typeof window.performance.getEntriesByType === "function") {
        const entries = window.performance.getEntriesByType("resource");
        for (let i = entries.length - 1; i >= 0; i--) {
          const name = entries[i].name || "";
          if (!name.startsWith("http")) continue;
          if (isImageMediaUrl(name)) continue;
          if (name.includes("bytestart") || name.includes("byteend") || name.includes("init") || name.includes("frag") || name.includes("mjpeg")) {
            continue; // Skip partial chunks and mjpeg thumbnails
          }
          const isFbVideoCdn = /video[^/]*\.fbcdn\.net/i.test(name) || (name.includes("fbcdn.net") && name.includes(".mp4"));
          const isOtherVideoCdn = (name.includes("cdninstagram.com") || name.includes("tiktokcdn.com")) && (name.includes(".mp4") || name.includes("video"));
          const isDirectMp4 = /\.mp4(\?|$)/i.test(name);
          if (
            (isFbVideoCdn || isOtherVideoCdn || isDirectMp4) &&
            !name.includes("facebook.com/v/") && !name.includes("video/embed")
          ) {
            return name;
          }
        }
      }
    } catch (e) {}
    return null;
  }

  // High quality image extraction
  function getHighQualityImageUrl(img) {
    let url = img.src || img.currentSrc;
    if (!url) return null;

    const srcset = img.getAttribute("srcset");
    if (srcset) {
      try {
        const sources = srcset.split(",").map(src => {
          const parts = src.trim().split(/\s+/);
          const srcUrl = parts[0];
          let width = 0;
          if (parts[1]) {
            if (parts[1].endsWith("w")) width = parseInt(parts[1].slice(0, -1), 10);
            else if (parts[1].endsWith("x")) width = parseFloat(parts[1].slice(0, -1)) * 100;
          }
          return { url: srcUrl, width };
        });
        sources.sort((a, b) => b.width - a.width);
        if (sources.length > 0 && sources[0].width > 0) {
          url = sources[0].url;
        }
      } catch (err) {
        // Safe fallback
      }
    }

    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.hostname.includes("twimg.com") || parsedUrl.hostname.includes("x.com")) {
        if (parsedUrl.searchParams.has("name")) {
          parsedUrl.searchParams.set("name", "orig");
          url = parsedUrl.toString();
        }
      }
      if (parsedUrl.hostname.includes("pinimg.com")) {
        url = url.replace(/\/(236x|474x|564x|736x)\//, "/originals/");
      }
      if (parsedUrl.hostname.includes("googleusercontent.com") || parsedUrl.hostname.includes("ggpht.com")) {
        url = url.replace(/=s\d+(-c)?$/, "=s0").replace(/=w\d+-h\d+(-[a-z])?$/, "=s0");
      }
    } catch (e) {}

    return url;
  }

  // Format conversion canvas
  function convertImageFormat(url, targetFormat, callback) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const mimeType = targetFormat === "png" ? "image/png" : "image/jpeg";
        callback(canvas.toDataURL(mimeType, 0.95));
      } catch {
        callback(null);
      }
    };
    img.onerror = () => callback(null);
    img.src = url;
  }

  // Button state toggle helper
  function setButtonState(btn, state, originalSvg) {
    if (!btn) return;
    btn.classList.remove("success", "error", "loading");
    if (state === "success") {
      btn.classList.add("success");
      btn.innerHTML = successIconSvg;
      setTimeout(() => {
        btn.classList.remove("success");
        btn.innerHTML = originalSvg;
      }, 1500);
    } else if (state === "error") {
      btn.classList.add("error");
      btn.innerHTML = errorIconSvg;
      setTimeout(() => {
        btn.classList.remove("error");
        btn.innerHTML = originalSvg;
      }, 1500);
    }
  }

  // Simple Toast UI
  function showToast(message) {
    let toast = document.getElementById("hd-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "hd-toast";
      toast.style.cssText = "position: fixed; bottom: 20px; right: 20px; background: #111827; color: white; padding: 12px 20px; border-radius: 8px; font-family: sans-serif; font-size: 14px; z-index: 2147483647; box-shadow: 0 4px 12px rgba(0,0,0,0.3); transition: opacity 0.3s; opacity: 0;";
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = "1";
    setTimeout(() => { toast.style.opacity = "0"; }, 4000);
  }

  // IDM Progress Modal
  // IDM-Style Quality Dropdown (Image 1: opens right under "Download this video")
  function showIdmQualityDropdown(title, formats, pageUrl, thumbnail, directUrl = null, initialMode = "video") {
    const oldDd = document.getElementById("idm-quality-dropdown");
    if (oldDd) oldDd.remove();

    // If photo-only post, jump straight to modal in photo mode
    if (initialMode === "photo") {
      showVideoModal(title, formats, pageUrl, thumbnail, directUrl, "photo", "photo_orig");
      return;
    }

    const dd = document.createElement("div");
    dd.id = "idm-quality-dropdown";
    dd.className = "idm-quality-dropdown";

    const btnRect = videoButton ? videoButton.getBoundingClientRect() : { left: 100, right: 260, top: 80, bottom: 112 };
    const estHeight = Math.min(300, 48 + formats.length * 32);
    const openAbove = (btnRect.bottom + 6 + estHeight > window.innerHeight) && (btnRect.top - estHeight - 6 >= 12);
    const topPos = openAbove ? (btnRect.top - estHeight - 6) : Math.min(btnRect.bottom + 6, Math.max(12, window.innerHeight - estHeight - 12));
    const leftPos = Math.max(12, Math.min(btnRect.right - 410, window.innerWidth - 422));
    dd.style.top = `${Math.max(12, topPos)}px`;
    dd.style.left = `${leftPos}px`;

    const shortTitle = (title || "Media Video").substring(0, 40);
    const itemsHtml = formats.map((f, idx) => {
      const sizePart = f.filesize_str ? ` (${f.filesize_str})` : "";
      const rightLabel = `${f.label || f.format_id}${sizePart}`;
      return `
        <div class="idm-qd-item" data-idx="${idx}">
          <span class="idm-qd-left">${idx + 1}. ${shortTitle}...</span>
          <span class="idm-qd-right">${rightLabel}</span>
        </div>
      `;
    }).join("");

    dd.innerHTML = `
      <div class="idm-qd-header">
        <span>⚡ CDE 8-Part Turbo — Select Quality</span>
        <span style="cursor:pointer; color:#9ca3af; font-size:15px;" id="idm-qd-close">&times;</span>
      </div>
      ${itemsHtml}
    `;

    document.body.appendChild(dd);

    const closeDropdown = () => {
      dd.remove();
      document.removeEventListener("mousedown", outsideClick);
    };

    const outsideClick = (ev) => {
      if (!dd.contains(ev.target) && ev.target !== videoButton && (!videoButton || !videoButton.contains(ev.target))) {
        closeDropdown();
      }
    };
    setTimeout(() => document.addEventListener("mousedown", outsideClick), 50);

    const closeX = document.getElementById("idm-qd-close");
    if (closeX) closeX.addEventListener("click", closeDropdown);

    dd.querySelectorAll(".idm-qd-item").forEach((row) => {
      row.addEventListener("click", () => {
        const idx = parseInt(row.dataset.idx, 10);
        const chosen = formats[idx];
        closeDropdown();
        const mode = chosen.format_id === "bestaudio" ? "audio" : (chosen.format_id === "photo_orig" ? "photo" : "video");
        showVideoModal(title, formats, pageUrl, thumbnail, directUrl, mode, chosen.format_id, chosen.filesize_str || "");
      });
    });
  }

  // IDM Live 8-Segment Download Progress Window (Images 3 & 4)
  function showDownloadProgressModal(taskId, title, pageUrl, customFilename, targetFolder) {
    const existingOverlay = document.getElementById('hdp-overlay');
    if (existingOverlay) existingOverlay.remove();

    const overlay = document.createElement('div');
    overlay.id = 'hdp-overlay';
    overlay.className = 'hd-progress-modal-overlay idm-wide';

    const displayName = (customFilename || title || "video.mp4").substring(0, 42);

    const initSegSlots = Array.from({ length: 8 }, (_, i) => `
      <div class="idm-seg-slot" title="Part ${i + 1}">
        <div class="idm-seg-fill" id="idm-seg-fill-${i + 1}"></div>
      </div>
    `).join('');

    const initRows = Array.from({ length: 8 }, (_, i) => `
      <tr>
        <td style="width: 32px; color:#9ca3af;">${i + 1}</td>
        <td style="width: 145px;" id="idm-conn-dl-${i + 1}">0.00 KB</td>
        <td id="idm-conn-info-${i + 1}">Connecting...</td>
      </tr>
    `).join('');

    overlay.innerHTML = `
      <div class="idm-prog-titlebar">
        <span id="hdp-titlebar-text">0% ${displayName}</span>
        <button class="hdp-close" id="hdp-close-btn">&times;</button>
      </div>
      <div class="idm-prog-body">
        <div class="idm-info-box">
          <div class="idm-info-url" id="hdp-url-line" title="${pageUrl}">${truncateDisplayUrl(pageUrl, 62)}</div>
          <div class="idm-info-grid">
            <span class="idm-info-k">Status</span>
            <span class="idm-info-v" id="hdp-status-text" style="color: #38bdf8;">Connecting to server...</span>

            <span class="idm-info-k">File size</span>
            <span class="idm-info-v" id="hdp-filesize">Calculating...</span>

            <span class="idm-info-k">Downloaded</span>
            <span class="idm-info-v" id="hdp-downloaded">0.000 MB ( 0.00 % )</span>

            <span class="idm-info-k">Transfer rate</span>
            <span class="idm-info-v" id="hdp-speed">Calculating...</span>

            <span class="idm-info-k">Time left</span>
            <span class="idm-info-v" id="hdp-eta">Calculating...</span>

            <span class="idm-info-k">Resume capability</span>
            <span class="idm-info-v" id="hdp-resume">Yes (8x Parallel)</span>
          </div>
        </div>

        <div class="idm-green-bar-track">
          <div class="idm-green-bar-fill" id="hdp-bar"></div>
        </div>

        <div class="idm-controls-row">
          <button class="idm-ctrl-btn" id="idm-toggle-details">&lt;&lt; Hide details</button>
          <div class="idm-ctrl-group">
            <button class="idm-ctrl-btn primary" id="idm-pause-btn">Pause</button>
            <button class="idm-ctrl-btn danger" id="idm-cancel-btn">Cancel</button>
          </div>
        </div>

        <div id="idm-details-section">
          <div class="idm-seg-heading">Start positions and download progress by connections (8 Parts)</div>
          <div class="idm-seg-bar" id="idm-seg-bar" style="margin: 6px 0 8px 0;">
            ${initSegSlots}
          </div>
          <div class="idm-conn-table-wrap">
            <table class="idm-conn-table">
              <thead>
                <tr>
                  <th>N.</th>
                  <th>Downloaded</th>
                  <th>Info</th>
                </tr>
              </thead>
              <tbody id="idm-conn-tbody">
                ${initRows}
              </tbody>
            </table>
          </div>
        </div>

        <div class="hdp-actions" id="hdp-actions" style="display: none;">
          <button class="hdp-btn hdp-btn-open" id="hdp-open-btn">▶ Open File</button>
          <button class="hdp-btn hdp-btn-folder" id="hdp-folder-btn">📁 Open Folder</button>
          <button class="hdp-btn hdp-btn-folder" id="hdp-finish-close-btn">Close</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    setTimeout(() => overlay.classList.add('visible'), 10);

    const closeBtn = document.getElementById('hdp-close-btn');
    const titleBarEl = document.getElementById('hdp-titlebar-text');
    const urlLineEl = document.getElementById('hdp-url-line');
    const bar = document.getElementById('hdp-bar');
    const statusTextEl = document.getElementById('hdp-status-text');
    const fileSizeEl = document.getElementById('hdp-filesize');
    const downloadedEl = document.getElementById('hdp-downloaded');
    const speedEl = document.getElementById('hdp-speed');
    const etaEl = document.getElementById('hdp-eta');
    const resumeEl = document.getElementById('hdp-resume');
    const toggleDetailsBtn = document.getElementById('idm-toggle-details');
    const detailsSection = document.getElementById('idm-details-section');
    const pauseBtn = document.getElementById('idm-pause-btn');
    const cancelBtn = document.getElementById('idm-cancel-btn');
    const actionsContainer = document.getElementById('hdp-actions');
    const openBtn = document.getElementById('hdp-open-btn');
    const folderBtn = document.getElementById('hdp-folder-btn');
    const finishCloseBtn = document.getElementById('hdp-finish-close-btn');

    let completedFilePath = "";
    let isPaused = false;
    let detailsVisible = true;

    const closeModal = () => {
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 300);
      if (pollInterval) clearInterval(pollInterval);
    };

    closeBtn.addEventListener('click', closeModal);
    if (finishCloseBtn) finishCloseBtn.addEventListener('click', closeModal);

    if (toggleDetailsBtn && detailsSection) {
      toggleDetailsBtn.addEventListener('click', () => {
        detailsVisible = !detailsVisible;
        detailsSection.style.display = detailsVisible ? "block" : "none";
        toggleDetailsBtn.textContent = detailsVisible ? "<< Hide details" : ">> Show details";
      });
    }

    if (pauseBtn) {
      pauseBtn.addEventListener('click', () => {
        const nextAction = isPaused ? "resume" : "pause";
        isPaused = !isPaused;
        pauseBtn.textContent = isPaused ? "Start" : "Pause";
        statusTextEl.textContent = isPaused ? "Paused" : "Receiving data...";
        safeSendMessage({ action: "controlDownload", taskId, controlAction: nextAction });
      });
    }

    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        safeSendMessage({ action: "controlDownload", taskId, controlAction: "cancel" });
        statusTextEl.textContent = "Cancelled";
        statusTextEl.style.color = "#ef4444";
        clearInterval(pollInterval);
        setTimeout(closeModal, 900);
      });
    }

    if (openBtn) {
      openBtn.addEventListener('click', () => {
        if (completedFilePath) {
          safeSendMessage({ action: "openFile", path: completedFilePath });
        }
      });
    }

    if (folderBtn) {
      folderBtn.addEventListener('click', () => {
        if (completedFilePath) {
          safeSendMessage({ action: "openFolder", path: completedFilePath });
        }
      });
    }

    let inFlight = false;
    let consecutiveTransportFailures = 0;

    let pollInterval = setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      safeSendMessage({ action: "getProgress", taskId }, (data) => {
        inFlight = false;
        if (!data || data.status === "retry" || data.retryable || data.success === false) {
          consecutiveTransportFailures += 1;
          if (data?.contextInvalidated) {
            statusTextEl.textContent = "Extension updated — refresh tab to reconnect";
            clearInterval(pollInterval);
            return;
          }
          if (consecutiveTransportFailures >= 20) {
            statusTextEl.textContent = "Connection lost (check CDE Desktop App)";
            statusTextEl.style.color = "#f59e0b";
          }
          return;
        }
        consecutiveTransportFailures = 0;

        if (data.stream_url && urlLineEl) {
          urlLineEl.textContent = truncateDisplayUrl(data.stream_url, 62);
          urlLineEl.title = data.stream_url;
        }

        const pct = typeof data.percent === 'number' ? data.percent : 0;
        const curFname = data.filename || displayName;
        if (titleBarEl) titleBarEl.textContent = `${Math.floor(pct)}% ${curFname.substring(0, 44)}`;

        // Render live 8-part visual segments & connection rows!
        if (Array.isArray(data.segments) && data.segments.length > 0) {
          for (let i = 0; i < 8; i++) {
            const seg = data.segments[i];
            const fillEl = document.getElementById(`idm-seg-fill-${i + 1}`);
            const dlEl = document.getElementById(`idm-conn-dl-${i + 1}`);
            const infoEl = document.getElementById(`idm-conn-info-${i + 1}`);
            if (seg) {
              const spct = data.status === 'finished' ? 100 : Math.min(100, Math.max(0, seg.percent || 0));
              if (fillEl) fillEl.style.width = `${spct}%`;
              if (dlEl) dlEl.textContent = seg.downloaded_str || "0 KB";
              if (infoEl) infoEl.textContent = data.status === 'finished' ? "Completed" : (seg.status || "Receiving data...");
            } else {
              if (fillEl) fillEl.style.width = `${data.status === 'finished' ? 100 : pct}%`;
              if (dlEl) dlEl.textContent = "";
              if (infoEl) infoEl.textContent = data.status === 'finished' ? "Completed" : "";
            }
          }
        } else {
          for (let i = 0; i < 8; i++) {
            const fillEl = document.getElementById(`idm-seg-fill-${i + 1}`);
            const infoEl = document.getElementById(`idm-conn-info-${i + 1}`);
            if (fillEl) fillEl.style.width = `${data.status === 'finished' ? 100 : pct}%`;
            if (infoEl && data.status === 'finished') infoEl.textContent = "Completed";
          }
        }

        if (data.status === 'cancelled') {
          statusTextEl.textContent = "Cancelled";
          statusTextEl.style.color = "#ef4444";
          clearInterval(pollInterval);
          return;
        }

        if (data.status === 'error') {
          statusTextEl.textContent = `Error: ${(data.error || "Download failed").substring(0, 55)}`;
          statusTextEl.style.color = "#ef4444";
          bar.style.background = "#ef4444";
          bar.style.width = "100%";
          if (pauseBtn) pauseBtn.disabled = true;
          clearInterval(pollInterval);
          return;
        }

        if (data.status === 'merging') {
          statusTextEl.textContent = data.status_text || "Rebuilding 8 parts & merging...";
          statusTextEl.style.color = "#f59e0b";
          bar.style.width = "100%";
          speedEl.textContent = "Finalizing file...";
          etaEl.textContent = "Almost done";
        } else if (data.status === 'finished') {
          if (titleBarEl) titleBarEl.textContent = `100% ${curFname.substring(0, 44)}`;
          statusTextEl.textContent = "✅ Download Complete!";
          statusTextEl.style.color = "#10b981";
          bar.style.width = "100%";
          if (data.total_size) fileSizeEl.textContent = data.total_size;
          downloadedEl.textContent = `${data.total_size || "100%"} ( 100.00 % )`;
          speedEl.textContent = "Completed";
          etaEl.textContent = "0 sec";
          if (pauseBtn) pauseBtn.style.display = "none";
          if (cancelBtn) cancelBtn.style.display = "none";
          completedFilePath = data.filepath || "";
          actionsContainer.style.display = "flex";
          clearInterval(pollInterval);

          safeSendMessage({
            action: "recordDownload",
            item: {
              url: pageUrl,
              thumbnailUrl: "icons/icon48.png",
              filename: customFilename || data.filename || title || "video.mp4",
              filepath: completedFilePath,
              timestamp: Date.now(),
              type: "video"
            }
          });
        } else {
          isPaused = data.status === 'paused';
          if (pauseBtn) pauseBtn.textContent = isPaused ? "Start" : "Pause";
          bar.style.width = `${pct}%`;
          statusTextEl.textContent = data.status_text || (isPaused ? "Paused" : "Receiving data...");
          statusTextEl.style.color = isPaused ? "#f59e0b" : "#38bdf8";
          if (data.total_size) fileSizeEl.textContent = data.total_size;
          if (data.downloaded_size) {
            downloadedEl.textContent = `${data.downloaded_size} ( ${pct.toFixed(2)} % )`;
          } else {
            downloadedEl.textContent = `${pct.toFixed(2)} %`;
          }
          speedEl.textContent = data.speed || "Receiving...";
          etaEl.textContent = data.eta || "-";
          resumeEl.textContent = data.resume_capable === false ? "No" : "Yes (8x Parallel)";
        }
      });
    }, 350);
  }

  // Helper: Detect bare homepages that have no individual media
  function isBareHomepage(url) {
    if (!url) return true;
    try {
      const u = new URL(url);
      const path = u.pathname.replace(/\/$/, "");
      if (!path || path === "") {
        const rootDomains = [
          "youtube.com", "www.youtube.com", "m.youtube.com",
          "facebook.com", "www.facebook.com", "web.facebook.com",
          "instagram.com", "www.instagram.com",
          "tiktok.com", "www.tiktok.com",
          "twitter.com", "www.twitter.com", "x.com", "www.x.com",
          "reddit.com", "www.reddit.com",
          "pinterest.com", "www.pinterest.com",
          "vimeo.com", "www.vimeo.com"
        ];
        return rootDomains.includes(u.hostname.toLowerCase());
      }
      return false;
    } catch {
      return false;
    }
  }

  // IDM Multi-Mode Download File Info Modal (Image 2: Video / Audio / Photo)
  function showVideoModal(title, formats, pageUrl, thumbnail, directUrl = null, initialMode = "video", preselectedFormatId = null, filesizeStr = "") {
    const existingOverlay = document.getElementById('vdm-overlay');
    if (existingOverlay) existingOverlay.remove();

    chrome.storage.local.get(["downloadFolder", "rememberFolder"], (stored) => {
      let savedFolder = "PhotoDownloads";
      let rememberSetting = true;
      if (stored) {
        if (stored.rememberFolder !== false && stored.downloadFolder) {
          savedFolder = stored.downloadFolder;
        }
        if (stored.rememberFolder !== undefined) {
          rememberSetting = stored.rememberFolder !== false;
        }
      }

      safeSendMessage({ action: "getDrives" }, (driveInfo) => {
        const suggestions = (driveInfo && driveInfo.suggestions) ? driveInfo.suggestions : [
          { label: "📁 Downloads (Default)", path: "PhotoDownloads" },
          { label: "💾 Drive C:\\", path: "C:\\" },
          { label: "💾 Drive D:\\", path: "D:\\" },
          { label: "💾 Drive E:\\", path: "E:\\" }
        ];
        const driveOptionsHtml = suggestions.map(s => `<option value="${s.path}">${s.label}</option>`).join('');
        const drivesList = (driveInfo && driveInfo.drives) ? driveInfo.drives : ["C:\\", "D:\\", "E:\\"];
        const pillsHtml = drivesList.map(d => `<button type="button" class="vdm-pill" data-drive="${d}">${d}</button>`).join('') + `<button type="button" class="vdm-pill" data-drive="PhotoDownloads">Downloads</button>`;

        const overlay = document.createElement('div');
        overlay.id = 'vdm-overlay';
        overlay.className = 'video-downloader-modal-overlay';
        
        let currentMode = "video";
        const safeTitle = title ? title.replace(/[^a-zA-Z0-9_\-\.\ ]/g, '_').substring(0, 80) : `media_${Date.now()}`;
        
        const videoFormats = formats.filter(f => f.format_id !== "bestaudio");
        const videoOptionsHtml = videoFormats.map(f => `<option value="${f.format_id}">${f.label}</option>`).join('');

        const audioOptionsHtml = `
          <option value="bestaudio_320">320 kbps (Ultra High Quality MP3)</option>
          <option value="bestaudio_192" selected>192 kbps (Standard High Quality MP3)</option>
          <option value="bestaudio_128">128 kbps (Standard Audio)</option>
          <option value="bestaudio">Original Audio Stream</option>
        `;

        const photoOptionsHtml = `
          <option value="photo_max">Full Resolution (Original / 4K)</option>
          <option value="photo_hd">HD Thumbnail Image</option>
        `;

        overlay.innerHTML = `
          <div class="video-downloader-modal">
            <div class="vdm-header">
              <h3 class="vdm-title">⚡ Download File Info (8x Turbo IDM)</h3>
              <button class="vdm-close" id="vdm-close-btn">&times;</button>
            </div>

            <!-- Mode / Category Selection Tabs -->
            <div class="vdm-tabs">
              <button type="button" class="vdm-tab active" data-mode="video">🎬 Video</button>
              <button type="button" class="vdm-tab" data-mode="audio">🎵 Audio</button>
              <button type="button" class="vdm-tab" data-mode="photo">🖼️ Photo</button>
            </div>

            <div class="vdm-body">
              <div class="vdm-form-group" style="display:flex; flex-direction:row; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.28); padding:7px 10px; border-radius:6px; border:1px solid rgba(255,255,255,0.08);">
                <span style="font-size:11.5px; color:#93c5fd; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:255px;" title="${pageUrl}">${pageUrl}</span>
                <span id="vdm-filesize-badge" style="font-size:12px; font-weight:700; color:#34d399; white-space:nowrap;">${filesizeStr || "8x Parallel"}</span>
              </div>
              <div class="vdm-form-group">
                <label class="vdm-label">Save As (File Name)</label>
                <input type="text" id="vdm-filename" class="vdm-input" value="${safeTitle}.mp4">
              </div>

              <div class="vdm-grid">
                <div class="vdm-form-group">
                  <label class="vdm-label" id="vdm-quality-label">Resolution</label>
                  <select id="vdm-quality" class="vdm-select">
                    ${videoOptionsHtml}
                  </select>
                </div>
                <div class="vdm-form-group">
                  <label class="vdm-label">Format</label>
                  <select id="vdm-container" class="vdm-select">
                    <option value="mp4" selected>MP4 (Recommended)</option>
                    <option value="mkv">MKV</option>
                    <option value="webm">WebM</option>
                  </select>
                </div>
              </div>

              <!-- Drive & Folder Selection Section -->
              <div class="vdm-form-group">
                <label class="vdm-label">Select Drive / Location</label>
                <select id="vdm-drive-select" class="vdm-select">
                  ${driveOptionsHtml}
                </select>
                <div class="vdm-pills">
                  ${pillsHtml}
                </div>
              </div>

              <div class="vdm-form-group">
                <label class="vdm-label">Save Folder Path (e.g. D:\\Videos or E:\\Downloads)</label>
                <div class="vdm-drive-row">
                  <input type="text" id="vdm-folder" class="vdm-input" placeholder="e.g. D:\\Videos or E:\\Downloads" value="${savedFolder}">
                  <button type="button" class="vdm-browse-btn" id="vdm-browse-btn">📂 Browse...</button>
                </div>
              </div>

              <div class="vdm-remember-row">
                <input type="checkbox" id="vdm-remember-folder" class="vdm-checkbox" ${rememberSetting ? "checked" : ""}>
                <label for="vdm-remember-folder" class="vdm-checkbox-label">Remember this drive/folder for future downloads</label>
              </div>
            </div>

            <div class="vdm-footer">
              <button class="vdm-btn vdm-btn-cancel" id="vdm-cancel-btn">Cancel</button>
              <button class="vdm-btn vdm-btn-download" id="vdm-download-btn">Start Download</button>
            </div>
          </div>
        `;

        document.body.appendChild(overlay);
        setTimeout(() => overlay.classList.add('visible'), 10);

        const closeBtn = document.getElementById('vdm-close-btn');
        const cancelBtn = document.getElementById('vdm-cancel-btn');
        const downloadModalBtn = document.getElementById('vdm-download-btn');
        const qualitySelect = document.getElementById('vdm-quality');
        const qualityLabel = document.getElementById('vdm-quality-label');
        const containerSelect = document.getElementById('vdm-container');
        const filenameInput = document.getElementById('vdm-filename');
        const folderInput = document.getElementById('vdm-folder');
        const driveSelect = document.getElementById('vdm-drive-select');
        const browseBtn = document.getElementById('vdm-browse-btn');
        const rememberCheckbox = document.getElementById('vdm-remember-folder');
        const tabs = overlay.querySelectorAll('.vdm-tab');
        const pills = overlay.querySelectorAll('.vdm-pill');

        // Quick Drive Pills Click Handler
        pills.forEach(pill => {
          pill.addEventListener('click', () => {
            pills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            folderInput.value = pill.dataset.drive;
          });
        });

        // Drive Select Dropdown Change Handler
        if (driveSelect) {
          driveSelect.addEventListener('change', () => {
            if (driveSelect.value) {
              folderInput.value = driveSelect.value;
            }
          });
        }

        // Browse Folder Button (Native Windows Explorer Folder Picker)
        if (browseBtn) {
          browseBtn.addEventListener('click', () => {
            browseBtn.textContent = "Selecting...";
            safeSendMessage({ action: "browseFolder" }, (res) => {
              browseBtn.textContent = "📂 Browse...";
              if (res && res.folder) {
                folderInput.value = res.folder;
              }
            });
          });
        }

        // Switch between Video, Audio, and Photo modes
        tabs.forEach(tab => {
          tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentMode = tab.dataset.mode;

            if (currentMode === "video") {
              qualityLabel.textContent = "Resolution";
              qualitySelect.innerHTML = videoOptionsHtml;
              containerSelect.innerHTML = `
                <option value="mp4" selected>MP4 (Recommended)</option>
                <option value="mkv">MKV</option>
                <option value="webm">WebM</option>
              `;
              filenameInput.value = `${safeTitle}.mp4`;
              downloadModalBtn.textContent = "Start Video Download";
            } else if (currentMode === "audio") {
              qualityLabel.textContent = "Bitrate";
              qualitySelect.innerHTML = audioOptionsHtml;
              containerSelect.innerHTML = `
                <option value="mp3" selected>MP3 (Recommended)</option>
                <option value="m4a">M4A (AAC)</option>
                <option value="wav">WAV (Lossless)</option>
              `;
              filenameInput.value = `${safeTitle}.mp3`;
              downloadModalBtn.textContent = "Start Audio Download";
            } else if (currentMode === "photo") {
              qualityLabel.textContent = "Photo Quality";
              qualitySelect.innerHTML = photoOptionsHtml;
              containerSelect.innerHTML = `
                <option value="jpg" selected>JPG (Standard)</option>
                <option value="png">PNG (Lossless)</option>
                <option value="webp">WebP</option>
              `;
              filenameInput.value = `${safeTitle}.jpg`;
              downloadModalBtn.textContent = "Download Photo / Cover";
            }
          });
        });

        // Auto-select tab & preselected format from IDM dropdown
        if (initialMode === "photo") {
          const photoTab = overlay.querySelector('.vdm-tab[data-mode="photo"]');
          if (photoTab) photoTab.click();
        } else if (initialMode === "audio") {
          const audioTab = overlay.querySelector('.vdm-tab[data-mode="audio"]');
          if (audioTab) audioTab.click();
        } else if (preselectedFormatId && qualitySelect) {
          qualitySelect.value = preselectedFormatId;
        }

        // Update file size badge dynamically when resolution changes
        const fsBadge = document.getElementById('vdm-filesize-badge');
        if (qualitySelect && fsBadge) {
          qualitySelect.addEventListener('change', () => {
            const matched = formats.find(f => f.format_id === qualitySelect.value);
            fsBadge.textContent = (matched && matched.filesize_str) ? matched.filesize_str : "8x Parallel";
          });
        }

        const closeModal = () => {
          overlay.classList.remove('visible');
          setTimeout(() => overlay.remove(), 300);
        };

        closeBtn.addEventListener('click', closeModal);
        cancelBtn.addEventListener('click', closeModal);
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) closeModal();
        });

        downloadModalBtn.addEventListener('click', () => {
          const formatId = qualitySelect.value;
          const folderName = folderInput.value.trim() || "PhotoDownloads";
          const containerFormat = containerSelect.value;
          const customFilename = filenameInput.value.trim() || `${safeTitle}.${containerFormat}`;
          const shouldRemember = rememberCheckbox ? rememberCheckbox.checked : false;

          // Remember drive and folder if selected
          if (shouldRemember) {
            chrome.storage.local.set({ downloadFolder: folderName, rememberFolder: true });
          } else {
            chrome.storage.local.set({ rememberFolder: false });
          }

          const defaultVideoHtml = `${videoIconSvg}<span>Download Video</span>`;

          // Route download request through background service worker (Bypasses HTTPS Mixed-Content block)
          safeSendMessage({
            action: "startDownload",
            options: {
              url: pageUrl,
              format_id: formatId,
              folder: folderName,
              custom_filename: customFilename,
              media_type: currentMode,
              container_format: containerFormat,
              direct_url: directUrl || null
            }
          }, (data) => {
            if (data && data.status === "started" && data.task_id) {
              setButtonState(videoButton, "success", defaultVideoHtml);
              showDownloadProgressModal(data.task_id, title, pageUrl, customFilename, folderName);
            } else {
              setButtonState(videoButton, "error", defaultVideoHtml);
              showToast(data?.error || "Download could not start. Please start CDE Desktop App.");
            }
          });

          closeModal();
        });
      });
    });
  }

  // Validate image dimension
  function isValidImage(img) {
    if (!img) return false;
    if (img.classList.contains("photo-downloader-btn") || img.closest(".photo-downloader-btn, .video-downloader-btn")) {
      return false;
    }
    const width = img.naturalWidth || img.clientWidth || 0;
    const height = img.naturalHeight || img.clientHeight || 0;
    return width >= minSize && height >= minSize;
  }

  // Detect media under mouse
  function detectMediaAt(el) {
    if (!el || el.closest('.photo-downloader-btn, .video-downloader-btn, .video-downloader-modal-overlay, .hd-progress-modal-overlay')) {
      return null;
    }

    const loc = window.location.href;
    const isYoutubeWatch = /youtube\.com\/(watch\?|shorts\/|live\/)/.test(loc) || /youtu\.be\//.test(loc);
    const isTiktokVideo = /tiktok\.com\/.*\/video\//.test(loc);
    const isInstaReel = /instagram\.com\/(?:[^/]+\/)?(reel|reels|p|tv|stories)\//.test(loc);
    const isFbWatch = /facebook\.com\/(watch|reel|.*\/videos\/)/.test(loc);
    const isTwitterStatus = /(twitter|x)\.com\/.*\/status\//.test(loc);
    const isRedditPost = /reddit\.com\/r\/.*\/comments\//.test(loc);
    const isPinterestPin = /pinterest\.com\/pin\//.test(loc);

    let res = {
      imageEl: null,
      videoUrl: null,
      directMediaSrc: null,
      targetRectEl: null
    };

    // 1. YouTube Watch Page Player & Cards
    const canonicalPageUrl = getCanonicalPlayingPageUrl();
    if (isYoutubeWatch && canonicalPageUrl) {
      const ytPlayer = el.closest('#movie_player, .html5-video-player, ytd-player, #player, ytd-shorts');
      const mainPlayerEl = document.querySelector('#movie_player, .html5-video-player, ytd-shorts video, video');
      if (ytPlayer || el.tagName === "VIDEO" || isAnyVideoPlaying()) {
        // On YouTube watch/shorts page while watching a video, ALWAYS lock to the playing video
        // so moving the mouse near the right-side sidebar never hijacks the download button!
        res.videoUrl = canonicalPageUrl;
        res.targetRectEl = mainPlayerEl || ytPlayer || el;
        return res;
      }
    }

    const ytCard = el.closest('ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-reel-item-renderer, ytd-rich-grid-slim-media, ytd-playlist-video-renderer, ytm-video-with-context-renderer, ytm-shorts-lockup-view-model-v2');
    if (ytCard && !isYoutubeWatch) {
      const a = ytCard.querySelector('a#thumbnail[href], a.ytd-thumbnail[href], a[href*="/watch?v="], a[href*="/shorts/"]');
      if (a && a.getAttribute('href')) {
        res.videoUrl = new URL(a.getAttribute('href'), 'https://www.youtube.com').href;
        res.targetRectEl = ytCard.querySelector('#thumbnail, ytd-thumbnail') || ytCard;
      }
      const img = ytCard.querySelector('img');
      if (img && isValidImage(img)) {
        res.imageEl = img;
        if (!res.targetRectEl) res.targetRectEl = img;
      }
    }

    // 2. Instagram Post/Reel/Story Container (Supports BOTH Photos behind _aagw overlay AND Videos/Reels!)
    if (/instagram\.com/.test(loc)) {
      const igCard = el.closest('article, div[role="presentation"], div[role="dialog"], div._aagu, div._aagv, section, main, div.x11i5rnm');
      if (igCard) {
        // Check if hovered media container has an active <video>
        const localMediaBox = el.closest('div._aagu, li._acaz, div[role="presentation"], article, div[role="dialog"]') || igCard;
        const igVideo = el.tagName === "VIDEO" ? el : (el.querySelector("video") || localMediaBox.querySelector("video"));
        const a = igCard.querySelector('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]');
        const postHref = (a && a.getAttribute('href')) ? new URL(a.getAttribute('href'), 'https://www.instagram.com').href : null;
        const isIgVideoUrl = /instagram\.com\/(?:[^/]+\/)?(reel|reels|tv|stories)\//.test(loc) || (postHref && /\/(reel|reels|tv)\//.test(postHref));

        // Always try to find the real <img> (looking past Instagram's transparent _aagw overlay div!)
        let igImg = null;
        if (el.tagName === "IMG" && isValidImage(el)) {
          igImg = el;
        } else {
          const candidateImgs = Array.from(localMediaBox.querySelectorAll('img')).filter(img => {
            if (!isValidImage(img)) return false;
            const r = img.getBoundingClientRect();
            return r.width >= 150 && r.height >= 150;
          });
          if (candidateImgs.length > 0) {
            // Pick the image closest to cursor / overlapping cursor
            igImg = candidateImgs.find(img => {
              const r = img.getBoundingClientRect();
              return mouseX >= r.left - 10 && mouseX <= r.right + 10 && mouseY >= r.top - 10 && mouseY <= r.bottom + 10;
            }) || candidateImgs[0];
          }
        }

        if (igVideo || isIgVideoUrl) {
          res.videoUrl = postHref || (/instagram\.com\/(?:[^/]+\/)?(reel|reels|p|tv|stories)\//.test(loc) ? loc : null);
          res.targetRectEl = igVideo || igImg || igCard;
        }
        if (igImg) {
          res.imageEl = igImg;
          if (!res.targetRectEl) res.targetRectEl = igImg;
        }
        // If hovered on a profile grid thumbnail link (/p/ or /reel/) that has no video loaded yet
        if (!res.videoUrl && !res.imageEl && postHref) {
          res.videoUrl = postHref;
          res.targetRectEl = igCard;
        }
      }
    }

    // 3. TikTok Container
    if (!res.videoUrl && /tiktok\.com/.test(loc)) {
      const ttCard = el.closest('div[data-e2e="recommend-list-item-container"], div[data-e2e="feed-item"], div[data-e2e="user-post-item"], div[class*="DivVideoWrapper"], div[class*="video-player"], div[tabindex]');
      if (ttCard) {
        const ttVideo = el.tagName === "VIDEO" ? el : (el.querySelector("video") || ttCard.querySelector("video"));
        const a = ttCard.querySelector('a[href*="/video/"], a[href*="/@"]');
        if (a && a.getAttribute('href') && a.getAttribute('href').includes('/video/')) {
          res.videoUrl = new URL(a.getAttribute('href'), 'https://www.tiktok.com').href;
          res.targetRectEl = ttVideo || ttCard;
        } else if (/tiktok\.com\/.*\/video\//.test(loc)) {
          res.videoUrl = loc;
          res.targetRectEl = ttVideo || ttCard;
        }
      }
    }

    // 4. Facebook Video / Reel Container (strictly rejects /reel/hashtag/ & non-video links)
    if (!res.videoUrl && /facebook\.com/.test(loc)) {
      const fbCard = el.closest('div[role="feed"] > div, div[role="article"], div[data-pagelet*="video"], div[data-pagelet], div[role="main"]');
      if (fbCard) {
        const fbVideo = el.tagName === "VIDEO" ? el : (el.querySelector("video") || fbCard.querySelector("video"));
        if (isValidFacebookVideoUrl(loc)) {
          res.videoUrl = loc.split("#")[0];
          res.targetRectEl = fbVideo || fbCard;
        } else {
          const candidates = fbCard.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/videos/"], a[href*="/watch"], a[href*="fb.watch"], a[href*="/share/v/"], a[href*="/share/r/"]');
          for (const a of candidates) {
            const href = a.getAttribute('href');
            if (!href) continue;
            const fullUrl = new URL(href, 'https://www.facebook.com').href;
            if (isValidFacebookVideoUrl(fullUrl)) {
              res.videoUrl = fullUrl;
              res.targetRectEl = fbVideo || fbCard;
              break;
            }
          }
        }
      }
    }

    // 5. Twitter / X Tweet Container
    if (!res.videoUrl && /(twitter|x)\.com/.test(loc)) {
      const tweetCard = el.closest('article[data-testid="tweet"], div[data-testid="cellInnerDiv"]');
      if (tweetCard) {
        const a = tweetCard.querySelector('a[href*="/status/"]');
        if (a && a.getAttribute('href')) {
          res.videoUrl = new URL(a.getAttribute('href'), window.location.origin).href;
          res.targetRectEl = tweetCard.querySelector('div[data-testid="videoPlayer"], div[data-testid="videoComponent"]') || tweetCard;
        }
      }
    }

    // 6. Reddit Post Container
    if (!res.videoUrl && /reddit\.com/.test(loc)) {
      const redditCard = el.closest('shreddit-post, div[data-testid="post-container"], div.Post, div.scrollerItem');
      if (redditCard) {
        const permalink = redditCard.getAttribute('permalink') || redditCard.getAttribute('data-permalink');
        if (permalink) {
          res.videoUrl = new URL(permalink, 'https://www.reddit.com').href;
          res.targetRectEl = redditCard;
        } else {
          const a = redditCard.querySelector('a[data-click-id="body"][href*="/comments/"], a[slot="full-post-link"], a[href*="/comments/"]');
          if (a && a.getAttribute('href')) {
            res.videoUrl = new URL(a.getAttribute('href'), 'https://www.reddit.com').href;
            res.targetRectEl = redditCard;
          }
        }
      }
    }

    // 7. Pinterest Pin Container
    if (!res.videoUrl && /pinterest\.com/.test(loc)) {
      const pinCard = el.closest('div[data-test-id*="pin"], div[data-grid-item]');
      if (pinCard) {
        const a = pinCard.querySelector('a[href*="/pin/"]');
        if (a && a.getAttribute('href')) {
          res.videoUrl = new URL(a.getAttribute('href'), 'https://www.pinterest.com').href;
          res.targetRectEl = pinCard;
        }
      }
    }

    // 8. Direct anchor link search in parents (skip on YouTube watch pages & validate Facebook URLs)
    if (!res.videoUrl && !isYoutubeWatch) {
      let curr = el;
      const isFbHost = /facebook\.com/i.test(loc);
      for (let i = 0; i < 8; i++) {
        if (!curr || curr === document.body || curr === document.documentElement) break;

        if (!res.imageEl && curr.tagName === "IMG" && isValidImage(curr)) {
          res.imageEl = curr;
          if (!res.targetRectEl) res.targetRectEl = curr;
        }

        if (curr.tagName === "A" && curr.href && /(watch\?v=|shorts\/|reel\/|\/video\/|\/p\/|\/status\/|\/pin\/|\/comments\/)/.test(curr.href)) {
          if (!isFbHost || isValidFacebookVideoUrl(curr.href)) {
            res.videoUrl = curr.href;
            if (!res.targetRectEl) res.targetRectEl = curr;
            break;
          }
        }

        const anchors = curr.querySelectorAll("a[href*='/watch?v='], a[href*='/shorts/'], a[href*='/reel/'], a[href*='/video/'], a[href*='/p/'], a[href*='/status/'], a[href*='/pin/'], a[href*='/comments/']");
        let foundValid = false;
        for (const a of anchors) {
          if (a && a.href && (!isFbHost || isValidFacebookVideoUrl(a.href))) {
            res.videoUrl = a.href;
            if (!res.targetRectEl) res.targetRectEl = a;
            foundValid = true;
            break;
          }
        }
        if (foundValid) break;

        curr = curr.parentElement;
      }
    }

    // 9. Generic HTML5 video or audio element on ANY site (Vimeo, Twitch, Dailymotion, Blogs)
    if (!res.videoUrl) {
      const v = el.tagName === "VIDEO" ? el : el.querySelector("video");
      if (v) {
        if (v.src && v.src.startsWith("http")) {
          res.videoUrl = v.src;
          if (!res.targetRectEl) res.targetRectEl = v;
        } else if (v.currentSrc && v.currentSrc.startsWith("http")) {
          res.videoUrl = v.currentSrc;
          if (!res.targetRectEl) res.targetRectEl = v;
        } else {
          const srcTag = v.querySelector("source[src^='http']");
          if (srcTag && srcTag.src) {
            res.videoUrl = srcTag.src;
            if (!res.targetRectEl) res.targetRectEl = v;
          } else if (!isBareHomepage(loc)) {
            // For blob: streaming videos on social/video pages, pass the web page URL directly to yt-dlp
            res.videoUrl = loc;
            if (!res.targetRectEl) res.targetRectEl = v;
          }
        }
      }
    }

    // 10. Dedicated Video / Watch Pages (Skip forcing video button on Instagram photo-only posts)
    const isIgPhotoOnly = /instagram\.com\/(?:[^/]+\/)?p\//.test(loc) && res.imageEl && !document.querySelector('article video, div[role="dialog"] video');
    if (!res.videoUrl && !isIgPhotoOnly && (isYoutubeWatch || isTiktokVideo || isInstaReel || isFbWatch || isTwitterStatus || isRedditPost || isPinterestPin)) {
      res.videoUrl = loc;
      if (!res.targetRectEl) {
        const playerEl = document.querySelector('.html5-video-player, video, main, article') || el;
        res.targetRectEl = playerEl;
      }
    }

    // 11. Strictly reject bare homepages to prevent failed downloads
    if (res.videoUrl && isBareHomepage(res.videoUrl)) {
      res.videoUrl = null;
    }

    // Check if any video element nearby has an active http stream (direct MP4/CDN)
    const activeVideoTag = el.tagName === "VIDEO" ? el : (el.querySelector("video") || el.closest("article, div, section, main")?.querySelector("video"));
    if (activeVideoTag) {
      res.directMediaSrc = extractDirectCdnStreamFromPage(activeVideoTag);
    }

    if (!res.imageEl && !res.videoUrl) return null;
    return res;
  }

  // Smart Positioning of buttons (Right-side middle-lower point on playing videos)
  function positionButtons(media) {
    if (!media || !media.targetRectEl) return;

    const rect = media.targetRectEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const videoBtnWidth = (videoButton && videoButton.offsetWidth > 60) ? videoButton.offsetWidth : 186;
    const videoBtnHeight = (videoButton && videoButton.offsetHeight > 20) ? videoButton.offsetHeight : 38;
    const photoBtnSize = 40;
    const rightOffset = 14;

    const rightEdge = Math.min(rect.right - rightOffset, window.innerWidth - rightOffset);

    // Show Video Button: Right-side middle-lower point (56% height, well above bottom player controls!)
    if (isVideoEnabled && media.videoUrl && videoButton) {
      let videoTop;
      if (rect.height >= 160) {
        const idealMidLower = rect.top + (rect.height * 0.56) - (videoBtnHeight / 2);
        const maxAboveControls = rect.bottom - 76 - videoBtnHeight;
        videoTop = Math.max(
          Math.max(rect.top + 16, 64),
          Math.min(idealMidLower, maxAboveControls, window.innerHeight - videoBtnHeight - 64)
        );
      } else {
        videoTop = Math.max(12, Math.min(rect.top + (rect.height - videoBtnHeight) / 2, window.innerHeight - videoBtnHeight - 12));
      }
      const videoLeft = Math.max(12, rightEdge - videoBtnWidth);
      videoButton.style.top = `${Math.round(videoTop)}px`;
      videoButton.style.left = `${Math.round(videoLeft)}px`;
      videoButton.classList.add("visible");
    } else if (videoButton && !isAnyVideoPlaying()) {
      videoButton.classList.remove("visible");
    }

    // Show Photo Button (stays cleanly at top-right of image without colliding with video button)
    if (isEnabled && media.imageEl && photoButton) {
      const photoTop = Math.max(rect.top + 12, 12);
      const photoLeft = Math.max(12, rightEdge - photoBtnSize);
      photoButton.style.top = `${Math.round(photoTop)}px`;
      photoButton.style.left = `${Math.round(photoLeft)}px`;
      photoButton.classList.add("visible");
    } else if (photoButton) {
      photoButton.classList.remove("visible");
    }
  }

  function isAnyVideoPlaying() {
    const videos = document.querySelectorAll("video");
    for (const v of videos) {
      if (!v.paused && !v.ended && v.currentTime > 0) {
        return true;
      }
    }
    return false;
  }

  function hideButtons() {
    if (isAnyVideoPlaying()) return; // Never hide while video is playing! (IDM Rule)
    if (photoButton) photoButton.classList.remove("visible");
    if (videoButton) videoButton.classList.remove("visible");
    activeMedia = null;
  }

  function startHideTimer() {
    // If a video is playing, NEVER hide the download button! (IDM Behavior)
    if (isAnyVideoPlaying()) return;

    if (hoverTimeout) clearTimeout(hoverTimeout);
    // 3.5 seconds grace period so cursor can comfortably reach the button without disappearing
    hoverTimeout = setTimeout(() => {
      if (!isAnyVideoPlaying()) {
        hideButtons();
      }
    }, 3500);
  }

  // Find post/video permalink on social feed or card (strictly rejects hashtags & YouTube sidebars)
  function findVideoPermalink(v) {
    if (!v) return null;

    // 1. Dedicated watch/reel page ALWAYS wins — prevents grabbing YouTube sidebar or Facebook hashtag links!
    const canonical = getCanonicalPlayingPageUrl();
    if (canonical) return canonical;

    // 2. Never climb YouTube DOM for random /watch links (can hit recommended videos)
    const host = window.location.hostname.toLowerCase();
    if (host.includes("youtube.com") || host.includes("youtu.be")) {
      return null;
    }

    const isFbHost = host.includes("facebook.com");
    let curr = v;
    for (let i = 0; i < 16; i++) {
      if (!curr || curr === document.body || curr === document.documentElement) break;
      const anchors = curr.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/videos/"], a[href*="/watch"], a[href*="fb.watch"], a[href*="/share/v/"], a[href*="/share/r/"], a[href*="/posts/"], a[href*="story_fbid"]');
      for (const a of anchors) {
        if (!a || !a.href || isBareHomepage(a.href)) continue;
        if (isFbHost) {
          if (isValidFacebookVideoUrl(a.href)) return a.href;
        } else {
          return a.href;
        }
      }
      curr = curr.parentElement;
    }
    return null;
  }

  // IDM Active Playing Video Monitor: Sticks button permanently to playing video
  function monitorPlayingVideos() {
    if (!isVideoEnabled) return;
    
    // Don't reposition if user opened modal or dropdown
    if (document.querySelector(".video-downloader-modal-overlay.visible") || 
        document.querySelector(".hd-progress-modal-overlay.visible") ||
        document.getElementById("idm-quality-dropdown")) {
      return;
    }

    const isYtWatch = /youtube\.com\/(watch|shorts|live)/i.test(window.location.href);
    let targetVideo = null;

    // 0. On YouTube Watch page, ALWAYS prioritize the main player video so previews/miniplayers never hijack it!
    if (isYtWatch) {
      const mainYtVid = document.querySelector('#movie_player video, .html5-video-player video, ytd-shorts video');
      if (mainYtVid) {
        const rect = mainYtVid.getBoundingClientRect();
        if (rect.width >= 180 && rect.height >= 120 && rect.bottom > 50 && rect.top < window.innerHeight) {
          targetVideo = mainYtVid;
        }
      }
    }

    const videos = Array.from(document.querySelectorAll("video"));

    // 1. Actively playing video
    if (!targetVideo) {
      for (const v of videos) {
        if (!v.paused && !v.ended && v.currentTime > 0) {
          const rect = v.getBoundingClientRect();
          if (rect.width >= 120 && rect.height >= 120 && rect.bottom > 50 && rect.top < window.innerHeight) {
            targetVideo = v;
            break;
          }
        }
      }
    }

    // 2. Visible prominent video on screen (e.g. paused reel/post)
    if (!targetVideo) {
      for (const v of videos) {
        const rect = v.getBoundingClientRect();
        if (rect.width >= 200 && rect.height >= 200 && rect.top >= -50 && rect.bottom <= window.innerHeight + 50) {
          targetVideo = v;
          break;
        }
      }
    }

    if (targetVideo) {
      const canonical = getCanonicalPlayingPageUrl();
      let vUrl = canonical || findVideoPermalink(targetVideo) || window.location.href;
      let directCdn = extractDirectCdnStreamFromPage(targetVideo);
      if (directCdn && isImageMediaUrl(directCdn)) {
        directCdn = null;
      }
      if (isBareHomepage(vUrl) && directCdn) {
        vUrl = directCdn;
      }
      // On YouTube, anchor button coordinates to the full player frame (#movie_player) for exact right-side placement
      const rectTarget = isYtWatch
        ? (targetVideo.closest('#movie_player, .html5-video-player') || targetVideo)
        : targetVideo;
      activeMedia = {
        imageEl: null,
        videoUrl: vUrl,
        directMediaSrc: directCdn,
        targetRectEl: rectTarget
      };
      positionButtons(activeMedia);
    }
  }

  // Run playing video monitor every 400ms so button never leaves playing videos
  setInterval(monitorPlayingVideos, 400);

  // Mouse move listener
  document.addEventListener("mousemove", (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;

    const isOverBtns = (photoButton && (e.target === photoButton || photoButton.contains(e.target))) ||
                       (videoButton && (e.target === videoButton || videoButton.contains(e.target)));

    if (isOverBtns) {
      if (hoverTimeout) {
        clearTimeout(hoverTimeout);
        hoverTimeout = null;
      }
      return;
    }

    // If mouse is near the button (within 160px), keep it alive and DO NOT HIDE!
    if (videoButton && videoButton.classList.contains("visible")) {
      const btnRect = videoButton.getBoundingClientRect();
      const dist = Math.hypot(mouseX - (btnRect.left + btnRect.width/2), mouseY - (btnRect.top + btnRect.height/2));
      if (dist < 160) {
        if (hoverTimeout) {
          clearTimeout(hoverTimeout);
          hoverTimeout = null;
        }
        return;
      }
    }

    // On dedicated watch/reel pages (YouTube Watch, Facebook Reels), keep the button locked on the playing video
    const canonicalLock = getCanonicalPlayingPageUrl();
    if (canonicalLock && activeMedia && activeMedia.videoUrl === canonicalLock && isAnyVideoPlaying()) {
      return;
    }

    const detected = detectMediaAt(e.target);
    if (detected) {
      if (hoverTimeout) {
        clearTimeout(hoverTimeout);
        hoverTimeout = null;
      }
      activeMedia = detected;
      positionButtons(detected);
    } else if (activeMedia && activeMedia.targetRectEl) {
      const rect = activeMedia.targetRectEl.getBoundingClientRect();
      const padding = 60;
      if (mouseX < rect.left - padding || mouseX > rect.right + padding ||
          mouseY < rect.top - padding || mouseY > rect.bottom + padding) {
        startHideTimer();
      }
    }
  }, { passive: true });

  // Refresh active video immediately when YouTube/Facebook SPA navigates to a new video
  window.addEventListener("yt-navigate-finish", () => {
    setTimeout(monitorPlayingVideos, 150);
  });
  window.addEventListener("popstate", () => {
    setTimeout(monitorPlayingVideos, 150);
  });

  // Update on scroll & resize
  window.addEventListener("scroll", () => {
    if (activeMedia && ((photoButton && photoButton.classList.contains("visible")) || (videoButton && videoButton.classList.contains("visible")))) {
      positionButtons(activeMedia);
    }
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (activeMedia) positionButtons(activeMedia);
  }, { passive: true });

  // Batch Image Download from page
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "downloadAllImagesFromPage") {
      const imgElements = Array.from(document.querySelectorAll("img"));
      const uniqueUrls = new Set();

      imgElements.forEach(el => {
        if (isValidImage(el)) {
          const highResUrl = getHighQualityImageUrl(el);
          if (highResUrl && (highResUrl.startsWith('http') || highResUrl.startsWith('data:'))) {
            uniqueUrls.add(highResUrl);
          }
        }
      });

      const urlsArray = Array.from(uniqueUrls);
      if (urlsArray.length > 0) {
        safeSendMessage({ action: "downloadAllImages", urls: urlsArray });
        sendResponse({ success: true, count: urlsArray.length });
      } else {
        sendResponse({ success: false, error: "No suitable media found on this page." });
      }
      return false;
    }

    if (request.action === "triggerVideoModal" && request.url) {
      safeSendMessage({ action: "extractVideo", url: request.url }, (response) => {
        if (response && response.success && response.formats && response.formats.length > 0) {
          showVideoModal(response.title, response.formats, request.url, response.thumbnail, response.direct_url || null, response.media_type || "video");
        } else {
          showToast(response?.error || "Could not extract video from link");
        }
      });
      sendResponse({ success: true });
      return false;
    }

    if (request.action === "triggerImageDownload" && request.url) {
      safeSendMessage({ action: "downloadImage", url: request.url });
      sendResponse({ success: true });
      return false;
    }

    return false;
  });

})();
