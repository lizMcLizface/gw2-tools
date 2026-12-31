"use strict";
// Shared by every page with an API key field; loads before the page's own script.
(() => {
  const STORE = "ssc.apiKey";
  // Local copies only: when this browser has no key saved, take it from api-key.local.txt (git-ignored, never published).
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    try {
      if (localStorage.getItem(STORE) == null) {
        const req = new XMLHttpRequest();
        req.open("GET", "api-key.local.txt?" + Date.now(), false); // synchronous: the page script reads the key right after this
        req.send();
        const key = req.status === 200 ? req.responseText.replace(/^\uFEFF/, "").trim() : "";
        if (/^[0-9A-Fa-f-]{60,80}$/.test(key)) localStorage.setItem(STORE, JSON.stringify(key));
      }
    } catch { /* no local key */ }
  }

  const input = document.getElementById("apiKey");
  const button = (text, onclick) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "secondary"; b.textContent = text; b.onclick = onclick;
    return b;
  };
  const show = (on) => { input.type = on ? "text" : "password"; showBtn.textContent = on ? "Hide" : "Show"; };
  const showBtn = button("Show", () => show(input.type === "password"));
  const copyBtn = button("Copy", async () => {
    if (!input.value) return;
    try { await navigator.clipboard.writeText(input.value); copyBtn.textContent = "Copied"; }
    catch { show(true); input.focus(); input.select(); copyBtn.textContent = "Press Ctrl+C"; }
    setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
  });
  document.getElementById("clearKey").before(showBtn, copyBtn);
  // A pasted key is saved right away.
  input.addEventListener("paste", () => setTimeout(() => document.getElementById("saveKey").click(), 0));
})();
