// Register context menu on install
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "ocr-capture",
    title: "OCR 截取單字",
    contexts: ["page", "image"]
  });
});

// Context menu click
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "ocr-capture") {
    sendStartOCR(tab.id);
  }
});

// Keyboard shortcut
chrome.commands.onCommand.addListener(async (command) => {
  if (command === "activate-ocr") {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      sendStartOCR(tab.id);
    }
  }
});

async function sendStartOCR(tabId) {
  // Ensure content script is injected (handles pages opened before extension was installed)
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content/content.js"]
    });
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["content/content.css"]
    });
  } catch (e) {
    // Script may already be injected, ignore
  }
  chrome.tabs.sendMessage(tabId, { action: "start-ocr" });
}

// Message handler
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "capture-tab") {
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" }, (dataUrl) => {
      sendResponse({ dataUrl });
    });
    return true;
  }

  if (msg.action === "ocr-and-translate") {
    handleOCRAndTranslate(msg.dataUrl).then(sendResponse);
    return true;
  }

  if (msg.action === "save-word") {
    saveWord(msg.wordData).then(sendResponse);
    return true;
  }
});

async function handleOCRAndTranslate(dataUrl) {
  const storage = await chrome.storage.local.get(["geminiApiKey", "geminiModel"]);
  const apiKey = storage.geminiApiKey;
  const model = storage.geminiModel || "gemini-2.5-flash";

  if (!apiKey) {
    return { error: "請先在設定頁面輸入 Gemini API Key" };
  }

  // Convert dataUrl to base64 (strip the "data:image/png;base64," prefix)
  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");

  const prompt = `請從這張圖片中擷取英文單字或短語（可能是字幕、書本、網頁上的文字），
然後提供該單字/短語的學習資訊。僅以 JSON 格式回覆，不要加任何 markdown 標記或其他文字。

回覆格式：
{
  "word": "擷取到的英文單字或短語（原始形式）",
  "translation": "中文翻譯",
  "partOfSpeech": "詞性（如 noun, verb, adjective, phrase 等）",
  "exampleSentence": "一個自然的英文例句",
  "exampleTranslation": "例句的中文翻譯"
}`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              {
                inline_data: {
                  mime_type: "image/png",
                  data: base64
                }
              },
              { text: prompt }
            ]
          }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 512
          }
        })
      }
    );

    if (!response.ok) {
      const errBody = await response.text();
      return { error: `API 錯誤 (${response.status}): ${errBody}` };
    }

    const result = await response.json();
    const text = result.candidates?.[0]?.content?.parts?.[0]?.text || "";

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return { error: "無法解析 AI 回應：" + text };
    }

    const parsed = JSON.parse(jsonMatch[0]);
    return { success: true, data: parsed };
  } catch (e) {
    return { error: `辨識失敗: ${e.message}` };
  }
}

async function saveWord(wordData) {
  const storage = await chrome.storage.local.get("words");
  const words = storage.words || [];

  // Check for duplicate
  const exists = words.some(
    (w) => w.word.toLowerCase() === wordData.word.toLowerCase()
  );
  if (exists) {
    // Update existing entry
    const idx = words.findIndex(
      (w) => w.word.toLowerCase() === wordData.word.toLowerCase()
    );
    words[idx] = { ...words[idx], ...wordData };
  } else {
    words.unshift({
      id: Date.now().toString(),
      pinned: false,
      createdAt: Date.now(),
      ...wordData
    });
  }

  await chrome.storage.local.set({ words });
  return { success: true };
}
