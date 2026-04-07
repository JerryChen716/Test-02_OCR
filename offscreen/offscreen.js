chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.action === "offscreen-ocr") {
    runOCR(msg.dataUrl).then(sendResponse);
    return true;
  }
});

async function runOCR(dataUrl) {
  try {
    const worker = await Tesseract.createWorker("eng", 1, {
      workerPath: chrome.runtime.getURL("lib/worker.min.js"),
      langPath: chrome.runtime.getURL("lib"),
      corePath: chrome.runtime.getURL("lib/tesseract-core-simd.wasm.js"),
      logger: (m) => console.log("[Tesseract]", m)
    });
    const result = await worker.recognize(dataUrl);
    const text = result.data.text.trim();
    await worker.terminate();
    return { success: true, text };
  } catch (e) {
    return { error: e.message };
  }
}
