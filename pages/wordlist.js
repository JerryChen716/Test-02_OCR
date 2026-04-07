const wordGrid = document.getElementById("word-grid");
const emptyState = document.getElementById("empty-state");
const wordCountEl = document.getElementById("word-count");

loadWords();

// Listen for storage changes to update in real-time
chrome.storage.onChanged.addListener((changes) => {
  if (changes.words) {
    renderWords(changes.words.newValue || []);
  }
});

function loadWords() {
  chrome.storage.local.get("words", (data) => {
    renderWords(data.words || []);
  });
}

function renderWords(words) {
  // Sort: pinned first, then by createdAt descending
  const sorted = [...words].sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  wordCountEl.textContent = `${sorted.length} 個單字`;

  if (sorted.length === 0) {
    wordGrid.innerHTML = "";
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;
  wordGrid.innerHTML = sorted.map((w) => createCardHTML(w)).join("");

  // Bind events
  wordGrid.querySelectorAll(".btn-delete").forEach((btn) => {
    btn.addEventListener("click", () => deleteWord(btn.dataset.id));
  });
  wordGrid.querySelectorAll(".btn-pin").forEach((btn) => {
    btn.addEventListener("click", () => togglePin(btn.dataset.id));
  });
}

function createCardHTML(w) {
  const date = w.createdAt ? new Date(w.createdAt).toLocaleDateString("zh-TW") : "";
  const pinnedClass = w.pinned ? "pinned" : "";
  const pinBtnClass = w.pinned ? "active" : "";
  const pinLabel = w.pinned ? "取消置頂" : "置頂";

  return `
    <div class="word-card ${pinnedClass}">
      <div class="card-header">
        <div class="card-word">${escapeHTML(w.word)}</div>
        <div class="card-actions">
          <button class="card-btn btn-pin ${pinBtnClass}" data-id="${escapeHTML(w.id)}">${pinLabel}</button>
          <button class="card-btn btn-delete" data-id="${escapeHTML(w.id)}">刪除</button>
        </div>
      </div>
      <div class="card-translation">${escapeHTML(w.translation || "")}</div>
      <div class="card-pos">${escapeHTML(w.partOfSpeech || "")}</div>
      <div class="card-divider"></div>
      <div class="card-section-title">例句</div>
      <div class="card-example">${escapeHTML(w.exampleSentence || "")}</div>
      <div class="card-example-trans">${escapeHTML(w.exampleTranslation || "")}</div>
      <div class="card-date">${date}</div>
    </div>
  `;
}

async function deleteWord(id) {
  const data = await chrome.storage.local.get("words");
  const words = (data.words || []).filter((w) => w.id !== id);
  await chrome.storage.local.set({ words });
  renderWords(words);
}

async function togglePin(id) {
  const data = await chrome.storage.local.get("words");
  const words = data.words || [];
  const idx = words.findIndex((w) => w.id === id);
  if (idx !== -1) {
    words[idx].pinned = !words[idx].pinned;
    await chrome.storage.local.set({ words });
    renderWords(words);
  }
}

function escapeHTML(str) {
  if (!str) return "";
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
