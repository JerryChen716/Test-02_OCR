const DEFAULT_MODEL = "gemini-2.5-flash";

const apiKeyInput = document.getElementById("api-key");
const modelInput = document.getElementById("model-name");
const toggleBtn = document.getElementById("toggle-visibility");
const saveBtn = document.getElementById("btn-save");
const statusMsg = document.getElementById("status-msg");

// Load saved settings
chrome.storage.local.get(["geminiApiKey", "geminiModel"], (data) => {
  if (data.geminiApiKey) apiKeyInput.value = data.geminiApiKey;
  modelInput.value = data.geminiModel || DEFAULT_MODEL;
});

// Toggle visibility
toggleBtn.addEventListener("click", () => {
  const isPassword = apiKeyInput.type === "password";
  apiKeyInput.type = isPassword ? "text" : "password";
  toggleBtn.textContent = isPassword ? "🙈" : "👁️";
});

// Save
saveBtn.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    showStatus("請輸入 API Key", "error");
    return;
  }

  const model = modelInput.value.trim() || DEFAULT_MODEL;
  chrome.storage.local.set({ geminiApiKey: key, geminiModel: model }, () => {
    showStatus("設定已儲存！", "success");
  });
});

function showStatus(msg, type) {
  statusMsg.textContent = msg;
  statusMsg.className = "status-msg " + type;
  statusMsg.hidden = false;
  setTimeout(() => { statusMsg.hidden = true; }, 3000);
}
