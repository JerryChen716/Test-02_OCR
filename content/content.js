(() => {
  let overlay = null;
  let selectionBox = null;
  let startX = 0;
  let startY = 0;
  let isSelecting = false;
  let panelHost = null;

  // Listen for messages from background
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "start-ocr") {
      startOCRMode();
    }
  });

  // ──────────────────────────────────────────
  // OCR Overlay Mode
  // ──────────────────────────────────────────

  function startOCRMode() {
    if (overlay) return; // already active

    overlay = document.createElement("div");
    overlay.id = "ocr-overlay";

    const hint = document.createElement("div");
    hint.id = "ocr-overlay-hint";
    hint.textContent = "拖曳滑鼠選取要辨識的區域，按 ESC 取消";
    overlay.appendChild(hint);

    selectionBox = document.createElement("div");
    selectionBox.id = "ocr-selection";
    overlay.appendChild(selectionBox);

    overlay.addEventListener("mousedown", onMouseDown);
    overlay.addEventListener("mousemove", onMouseMove);
    overlay.addEventListener("mouseup", onMouseUp);
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(overlay);
  }

  function removeOverlay() {
    if (overlay) {
      overlay.remove();
      overlay = null;
      selectionBox = null;
    }
    document.removeEventListener("keydown", onKeyDown);
    isSelecting = false;
  }

  function onKeyDown(e) {
    if (e.key === "Escape") {
      removeOverlay();
    }
  }

  function onMouseDown(e) {
    isSelecting = true;
    startX = e.clientX;
    startY = e.clientY;
    selectionBox.style.left = startX + "px";
    selectionBox.style.top = startY + "px";
    selectionBox.style.width = "0px";
    selectionBox.style.height = "0px";
    selectionBox.style.display = "block";
  }

  function onMouseMove(e) {
    if (!isSelecting) return;
    const x = Math.min(e.clientX, startX);
    const y = Math.min(e.clientY, startY);
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);

    selectionBox.style.left = x + "px";
    selectionBox.style.top = y + "px";
    selectionBox.style.width = w + "px";
    selectionBox.style.height = h + "px";
  }

  function onMouseUp(e) {
    if (!isSelecting) return;
    isSelecting = false;

    const rect = {
      x: Math.min(e.clientX, startX),
      y: Math.min(e.clientY, startY),
      w: Math.abs(e.clientX - startX),
      h: Math.abs(e.clientY - startY)
    };

    removeOverlay();

    // Ignore tiny selections
    if (rect.w < 10 || rect.h < 10) return;

    captureAndRecognize(rect);
  }

  // ──────────────────────────────────────────
  // Screenshot Capture + OCR
  // ──────────────────────────────────────────

  async function captureAndRecognize(rect) {
    showSidePanel("辨識中...", null);

    // Request screenshot from background
    const response = await chrome.runtime.sendMessage({ action: "capture-tab" });
    if (!response || !response.dataUrl) {
      updateSidePanel("截圖失敗", null, "error");
      return;
    }

    // Crop the selected area
    const croppedDataUrl = await cropImage(response.dataUrl, rect);

    // Send image to background — Gemini Vision handles OCR + translation in one call
    try {
      const result = await chrome.runtime.sendMessage({
        action: "ocr-and-translate",
        dataUrl: croppedDataUrl
      });

      if (result.error) {
        updateSidePanel("辨識失敗", null, "error", result.error);
        return;
      }

      // Show word immediately, then full data after AI responds
      updateSidePanel(result.data.word, result.data, "success");

      // Save word
      await chrome.runtime.sendMessage({
        action: "save-word",
        wordData: result.data
      });
    } catch (err) {
      updateSidePanel("辨識失敗", null, "error", err.message);
    }
  }

  function cropImage(dataUrl, rect) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const dpr = window.devicePixelRatio || 1;
        const canvas = document.createElement("canvas");
        canvas.width = rect.w * dpr;
        canvas.height = rect.h * dpr;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(
          img,
          rect.x * dpr, rect.y * dpr,
          rect.w * dpr, rect.h * dpr,
          0, 0,
          rect.w * dpr, rect.h * dpr
        );
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = dataUrl;
    });
  }

  // ──────────────────────────────────────────
  // Side Panel (Shadow DOM)
  // ──────────────────────────────────────────

  function showSidePanel(word, data) {
    removeSidePanel();

    panelHost = document.createElement("div");
    panelHost.id = "ocr-sidepanel-host";
    panelHost.style.cssText = `
      position: fixed; top: 0; right: 0; width: 340px; height: 100vh;
      z-index: 2147483646; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    `;

    const shadow = panelHost.attachShadow({ mode: "closed" });
    shadow.innerHTML = getSidePanelHTML(word, "loading");
    document.body.appendChild(panelHost);

    // Close button
    shadow.querySelector(".panel-close").addEventListener("click", removeSidePanel);

    // Store shadow ref for updates
    panelHost._shadow = shadow;
  }

  function updateSidePanel(word, data, status, errorMsg) {
    if (!panelHost || !panelHost._shadow) return;
    panelHost._shadow.innerHTML = getSidePanelHTML(word, status, data, errorMsg);
    panelHost._shadow.querySelector(".panel-close").addEventListener("click", removeSidePanel);
  }

  function removeSidePanel() {
    if (panelHost) {
      panelHost.remove();
      panelHost = null;
    }
  }

  function getSidePanelHTML(word, status, data, errorMsg) {
    let bodyContent = "";

    if (status === "loading") {
      bodyContent = `
        <div class="panel-word">${escapeHTML(word)}</div>
        <div class="panel-loading">
          <div class="spinner"></div>
          <span>正在翻譯...</span>
        </div>
      `;
    } else if (status === "error") {
      bodyContent = `
        <div class="panel-word">${escapeHTML(word)}</div>
        <div class="panel-error">${escapeHTML(errorMsg || word)}</div>
      `;
    } else if (status === "success" && data) {
      bodyContent = `
        <div class="panel-word">${escapeHTML(data.word)}</div>
        <div class="panel-translation">${escapeHTML(data.translation)}</div>
        <div class="panel-pos">${escapeHTML(data.partOfSpeech)}</div>
        <div class="panel-divider"></div>
        <div class="panel-section-title">例句</div>
        <div class="panel-example">${escapeHTML(data.exampleSentence)}</div>
        <div class="panel-example-trans">${escapeHTML(data.exampleTranslation)}</div>
        <div class="panel-saved">已儲存到單字本</div>
      `;
    }

    return `
      <style>
        :host { all: initial; }
        .panel {
          width: 340px; height: 100vh; background: #fff;
          box-shadow: -4px 0 24px rgba(0,0,0,0.12);
          display: flex; flex-direction: column;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          animation: slideIn 0.25s ease-out;
          overflow-y: auto;
        }
        @keyframes slideIn {
          from { transform: translateX(100%); }
          to { transform: translateX(0); }
        }
        .panel-header {
          display: flex; justify-content: space-between; align-items: center;
          padding: 16px 20px; border-bottom: 1px solid #e8eaed;
          background: #1a73e8; color: #fff;
        }
        .panel-header-title { font-size: 14px; font-weight: 600; }
        .panel-close {
          background: none; border: none; color: #fff; font-size: 20px;
          cursor: pointer; padding: 0 4px; line-height: 1;
        }
        .panel-close:hover { opacity: 0.8; }
        .panel-body { padding: 20px; flex: 1; }
        .panel-word {
          font-size: 28px; font-weight: 700; color: #202124;
          margin-bottom: 8px;
        }
        .panel-translation {
          font-size: 20px; color: #1a73e8; margin-bottom: 4px;
        }
        .panel-pos {
          font-size: 13px; color: #888; font-style: italic;
          margin-bottom: 12px;
        }
        .panel-divider {
          height: 1px; background: #e8eaed; margin: 12px 0;
        }
        .panel-section-title {
          font-size: 12px; color: #888; font-weight: 600;
          text-transform: uppercase; margin-bottom: 8px;
        }
        .panel-example {
          font-size: 14px; color: #333; line-height: 1.5;
          margin-bottom: 4px;
        }
        .panel-example-trans {
          font-size: 13px; color: #666; line-height: 1.5;
        }
        .panel-saved {
          margin-top: 16px; padding: 8px 12px; background: #e6f4ea;
          color: #137333; border-radius: 6px; font-size: 12px; text-align: center;
        }
        .panel-loading {
          display: flex; align-items: center; gap: 10px;
          color: #888; font-size: 14px; margin-top: 12px;
        }
        .spinner {
          width: 20px; height: 20px; border: 2px solid #e8eaed;
          border-top-color: #1a73e8; border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }
        @keyframes spin { to { transform: rotate(360deg); } }
        .panel-error {
          margin-top: 12px; padding: 10px; background: #fce8e6;
          color: #c5221f; border-radius: 6px; font-size: 13px;
        }
      </style>
      <div class="panel">
        <div class="panel-header">
          <span class="panel-header-title">OCR 單字擷取</span>
          <button class="panel-close">&times;</button>
        </div>
        <div class="panel-body">
          ${bodyContent}
        </div>
      </div>
    `;
  }

  function escapeHTML(str) {
    if (!str) return "";
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }
})();
