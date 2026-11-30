import {
  getStore, ref, onValue, set, push, onConnectionStatusChanged
} from "/sdk/v1/resources.js";

const DEFAULT_STRANDS = [
  { id: "strand-a", name: "🌿 Strand A (Character / Thread A)", icon: "🌿" },
  { id: "strand-b", name: "⚔️ Strand B (Character / Thread B)", icon: "⚔️" },
  { id: "strand-c", name: "🍄 Strand C (Character / Thread C)", icon: "🍄" },
  { id: "convergence", name: "🏰 Convergence (Climax / Synthesis)", icon: "🏰" }
];

let db, cardsRef;
let currentStrands = [...DEFAULT_STRANDS];
let localCards = {};
let activeCardKey = null;

export function initLoom() {
  db = getStore();
  cardsRef = ref(db, "cards");

  const statusEl = document.getElementById("status-text");
  const sparkForm = document.getElementById("spark-form");
  const detailDrawer = document.getElementById("detail-drawer");
  const closeDrawerBtn = document.getElementById("close-drawer");
  const cardForm = document.getElementById("card-detail-form");
  const deleteBtn = document.getElementById("delete-card-btn");

  const exportBtn = document.getElementById("export-btn");
  const exportDialog = document.getElementById("export-dialog");
  const closeExportDialogBtn = document.getElementById("close-export-dialog");
  const dismissExportBtn = document.getElementById("dismiss-export-btn");
  const copyExportBtn = document.getElementById("copy-export-btn");
  const exportContentEl = document.getElementById("export-content");

  onConnectionStatusChanged((state) => {
    if (state === "connected") {
      statusEl.textContent = "Synced with Television";
    } else {
      statusEl.textContent = "Connecting…";
    }
  });

  // Watch entire store root to pick up title, subtitle, strands, and cards
  onValue(ref(db, "/"), (snapshot) => {
    const val = snapshot ? snapshot.val() : null;
    if (val) {
      if (typeof val.title === "string") {
        document.getElementById("loom-title").innerHTML = `<tv-icon name="grid"></tv-icon> ${escapeHtml(val.title)}`;
        document.title = val.title;
      }
      if (typeof val.subtitle === "string") {
        document.getElementById("loom-subtitle").textContent = val.subtitle;
      }
      if (Array.isArray(val.strands) && val.strands.length > 0) {
        currentStrands = val.strands;
      }
      localCards = val.cards || {};
    } else {
      localCards = {};
    }

    populateStrandSelectors();
    renderBoard();
    if (activeCardKey && localCards[activeCardKey]) {
      populateDrawer(activeCardKey, localCards[activeCardKey]);
    }
  });

  // Quick Spark Submission
  sparkForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("spark-input");
    const strandSelect = document.getElementById("spark-strand");
    const fullText = input.value.trim();
    if (!fullText) return;

    // Derive a clean provisional title from first sentence or first 7 words
    const firstSentence = fullText.split(/[.!?\n]/)[0].trim();
    let provisionalTitle = firstSentence;
    if (provisionalTitle.split(/\s+/).length > 7) {
      provisionalTitle = provisionalTitle.split(/\s+/).slice(0, 7).join(" ") + "…";
    }

    const wordCount = fullText.split(/\s+/).filter(Boolean).length;
    const strandVal = strandSelect.value || "carrier-bag";

    push(cardsRef, {
      title: provisionalTitle,
      strand: strandVal,
      phase: strandVal === "carrier-bag" ? "unplaced" : "phase-1",
      pov: "Unassigned",
      status: "spark",
      words: wordCount,
      summary: fullText,
      text: fullText,
      tags: ["spark"],
      order: Date.now()
    });

    input.value = "";
  });

  // Drawer Controls
  closeDrawerBtn.addEventListener("click", () => {
    detailDrawer.classList.remove("open");
    activeCardKey = null;
  });

  cardForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!activeCardKey) return;

    const fullText = document.getElementById("edit-text").value;
    const wordCount = fullText ? fullText.split(/\s+/).filter(Boolean).length : 0;

    const updated = {
      ...localCards[activeCardKey],
      title: document.getElementById("edit-title").value.trim(),
      strand: document.getElementById("edit-strand").value,
      phase: document.getElementById("edit-phase").value,
      pov: document.getElementById("edit-pov").value.trim(),
      status: document.getElementById("edit-status").value,
      words: wordCount,
      summary: document.getElementById("edit-summary").value.trim(),
      text: fullText
    };

    set(ref(db, `cards/${activeCardKey}`), updated);
    detailDrawer.classList.remove("open");
    activeCardKey = null;
  });

  deleteBtn.addEventListener("click", () => {
    if (!activeCardKey) return;
    if (confirm("Delete this story card?")) {
      set(ref(db, `cards/${activeCardKey}`), null);
      detailDrawer.classList.remove("open");
      activeCardKey = null;
    }
  });

  // Export Dialog Handlers
  if (exportBtn && exportDialog) {
    exportBtn.addEventListener("click", () => {
      exportContentEl.value = generateMarkdownExport();
      exportDialog.showModal();
    });

    const closeDialog = () => exportDialog.close();
    closeExportDialogBtn.addEventListener("click", closeDialog);
    dismissExportBtn.addEventListener("click", closeDialog);

    copyExportBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(exportContentEl.value);
        copyExportBtn.innerHTML = '<tv-icon name="check"></tv-icon> Copied!';
        setTimeout(() => {
          copyExportBtn.innerHTML = '<tv-icon name="copy"></tv-icon> Copy Markdown';
        }, 2000);
      } catch (err) {
        exportContentEl.select();
      }
    });
  }
}

function populateStrandSelectors() {
  const sparkSelect = document.getElementById("spark-strand");
  const editSelect = document.getElementById("edit-strand");

  const buildOptions = () => {
    let html = '<option value="carrier-bag">🎒 The Carrier Bag (Unplaced)</option>';
    currentStrands.forEach((s) => {
      html += `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`;
    });
    return html;
  };

  if (sparkSelect) {
    const curVal = sparkSelect.value;
    sparkSelect.innerHTML = buildOptions();
    if (curVal) sparkSelect.value = curVal;
  }
  if (editSelect) {
    const curVal = editSelect.value;
    editSelect.innerHTML = buildOptions();
    if (curVal) editSelect.value = curVal;
  }
}

function renderBoard() {
  const lanesContainer = document.getElementById("braid-lanes");
  const carrierContainer = document.getElementById("carrier-bag-track");

  lanesContainer.innerHTML = "";
  carrierContainer.innerHTML = "";

  // Render Strands
  currentStrands.forEach((strand) => {
    const laneEl = document.createElement("div");
    laneEl.className = "lane";
    laneEl.dataset.strandId = strand.id;

    const strandCards = Object.entries(localCards)
      .filter(([k, c]) => c.strand === strand.id)
      .sort((a, b) => (a[1].order ?? 9999) - (b[1].order ?? 9999));

    laneEl.innerHTML = `
      <div class="lane-header">
        <div class="lane-title">${escapeHtml(strand.name)}</div>
        <div class="lane-count">${strandCards.length} cards</div>
      </div>
      <div class="cards-track ${strandCards.length === 0 ? "empty-drop" : ""}" data-strand="${strand.id}">
        ${strandCards.length === 0 ? "Drop cards here" : ""}
      </div>
    `;

    const trackEl = laneEl.querySelector(".cards-track");
    setupDropZone(trackEl, strand.id);

    strandCards.forEach(([key, card]) => {
      const cardEl = createCardElement(key, card);
      trackEl.appendChild(cardEl);
    });

    lanesContainer.appendChild(laneEl);
  });

  // Render Carrier Bag
  const bagCards = Object.entries(localCards)
    .filter(([k, c]) => c.strand === "carrier-bag" || !c.strand)
    .sort((a, b) => (a[1].order ?? 9999) - (b[1].order ?? 9999));
  document.getElementById("carrier-bag-count").textContent = `${bagCards.length} scraps`;

  setupDropZone(carrierContainer, "carrier-bag");
  bagCards.forEach(([key, card]) => {
    const cardEl = createCardElement(key, card);
    carrierContainer.appendChild(cardEl);
  });
}

function createCardElement(key, card) {
  const el = document.createElement("div");
  el.className = "loom-card";
  el.draggable = true;
  el.dataset.key = key;

  const statusClass = `badge-${card.status || "spark"}`;
  const wordsText = card.words ? `${card.words}w` : "scrap";

  el.innerHTML = `
    <div class="card-top">
      <span class="badge ${statusClass}">${escapeHtml(card.status || "spark")}</span>
      <span class="phase-tag">${escapeHtml(card.phase || "unplaced")}</span>
    </div>
    <h3 class="card-title">${escapeHtml(card.title)}</h3>
    <p class="card-summary">${escapeHtml(card.summary || card.text || "No notes yet.")}</p>
    <div class="card-footer">
      <div class="pov-indicator">👤 ${escapeHtml(card.pov || "Unassigned")}</div>
      <div style="display: flex; align-items: center; gap: 6px;">
        <span class="word-count">${wordsText}</span>
        <button type="button" class="nudge-btn move-prev" title="Move earlier" style="padding: 1px 4px; font-size: 10px; background: rgba(255,255,255,0.08); border: none; border-radius: 3px; color: #cbd5e1; cursor: pointer;">◀</button>
        <button type="button" class="nudge-btn move-next" title="Move later" style="padding: 1px 4px; font-size: 10px; background: rgba(255,255,255,0.08); border: none; border-radius: 3px; color: #cbd5e1; cursor: pointer;">▶</button>
      </div>
    </div>
  `;

  // Quick nudge buttons
  el.querySelector(".move-prev").addEventListener("click", (e) => {
    e.stopPropagation();
    nudgeCard(key, -1);
  });
  el.querySelector(".move-next").addEventListener("click", (e) => {
    e.stopPropagation();
    nudgeCard(key, 1);
  });

  // Drag listeners
  el.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData("text/plain", key);
    el.style.opacity = "0.4";
  });

  el.addEventListener("dragend", () => {
    el.style.opacity = "1";
  });

  // Click to open drawer
  el.addEventListener("click", () => {
    openDrawer(key, card);
  });

  return el;
}

function nudgeCard(key, direction) {
  const card = localCards[key];
  if (!card) return;
  const currentStrand = card.strand || "carrier-bag";

  const siblings = Object.entries(localCards)
    .filter(([k, c]) => (c.strand || "carrier-bag") === currentStrand)
    .sort((a, b) => (a[1].order ?? 9999) - (b[1].order ?? 9999));

  const idx = siblings.findIndex(([k]) => k === key);
  if (idx === -1) return;
  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= siblings.length) return;

  const [targetKey, targetCard] = siblings[targetIdx];
  const updates = {};
  siblings.forEach(([k, c], i) => {
    updates[`cards/${k}/order`] = i * 10;
  });
  updates[`cards/${key}/order`] = targetIdx * 10;
  updates[`cards/${targetKey}/order`] = idx * 10;

  Object.entries(updates).forEach(([path, val]) => {
    set(ref(db, path), val);
  });
}

function setupDropZone(trackEl, strandId) {
  trackEl.addEventListener("dragover", (e) => {
    e.preventDefault();
    trackEl.style.borderColor = "var(--color-primary, #6366f1)";
  });

  trackEl.addEventListener("dragleave", () => {
    trackEl.style.borderColor = "";
  });

  trackEl.addEventListener("drop", (e) => {
    e.preventDefault();
    trackEl.style.borderColor = "";
    const key = e.dataTransfer.getData("text/plain");
    if (!key || !localCards[key]) return;

    const siblings = Array.from(trackEl.querySelectorAll(".loom-card:not([style*='opacity: 0.4'])"));
    const afterEl = siblings.find(sibling => {
      const box = sibling.getBoundingClientRect();
      return e.clientX < box.left + box.width / 2;
    });

    const strandCards = Object.entries(localCards)
      .filter(([k, c]) => (c.strand || "carrier-bag") === strandId && k !== key)
      .sort((a, b) => (a[1].order ?? 9999) - (b[1].order ?? 9999));

    let newOrder = 0;
    if (!afterEl) {
      const last = strandCards[strandCards.length - 1];
      newOrder = last ? (last[1].order ?? 0) + 10 : 0;
    } else {
      const afterKey = afterEl.dataset.key;
      const afterIdx = strandCards.findIndex(([k]) => k === afterKey);
      if (afterIdx <= 0) {
        const first = strandCards[0];
        newOrder = first ? (first[1].order ?? 10) - 5 : 0;
      } else {
        const prev = strandCards[afterIdx - 1];
        const next = strandCards[afterIdx];
        newOrder = ((prev[1].order ?? 0) + (next[1].order ?? 10)) / 2;
      }
    }

    set(ref(db, `cards/${key}/strand`), strandId);
    set(ref(db, `cards/${key}/order`), newOrder);
  });
}

function openDrawer(key, card) {
  activeCardKey = key;
  populateDrawer(key, card);
  document.getElementById("detail-drawer").classList.add("open");
}

function populateDrawer(key, card) {
  document.getElementById("edit-title").value = card.title || "";
  document.getElementById("edit-strand").value = card.strand || "carrier-bag";
  document.getElementById("edit-phase").value = card.phase || "phase-1";
  document.getElementById("edit-pov").value = card.pov || "";
  document.getElementById("edit-status").value = card.status || "spark";
  document.getElementById("edit-summary").value = card.summary || "";
  document.getElementById("edit-text").value = card.text || "";
}

function generateMarkdownExport() {
  const title = document.getElementById("loom-title").textContent.trim();
  const subtitle = document.getElementById("loom-subtitle").textContent.trim();

  let md = `# ${title}\n\n`;
  if (subtitle) md += `*${subtitle}*\n\n---\n\n`;

  const phases = [
    { key: "prequel", title: "Prequel / Seeds" },
    { key: "phase-1", title: "Phase 1: Parallel Crises" },
    { key: "phase-2", title: "Phase 2: Unseen Connection" },
    { key: "phase-3", title: "Phase 3: Convergence" },
    { key: "unplaced", title: "Unplaced Scraps & Carrier Bag" }
  ];

  phases.forEach((p) => {
    const phaseCards = Object.entries(localCards)
      .filter(([k, c]) => (c.phase || "unplaced") === p.key)
      .sort((a, b) => (a[1].order ?? 9999) - (b[1].order ?? 9999));

    if (phaseCards.length > 0) {
      md += `## ${p.title}\n\n`;
      phaseCards.forEach(([k, c]) => {
        const strandObj = currentStrands.find(s => s.id === c.strand);
        const strandLabel = strandObj ? strandObj.name : (c.strand === "carrier-bag" ? "The Carrier Bag" : c.strand);
        md += `### ${c.title}\n`;
        md += `- **Strand:** ${strandLabel} | **POV:** ${c.pov || "Unassigned"} | **Status:** ${c.status || "spark"}\n\n`;
        if (c.summary) {
          md += `> ${c.summary}\n\n`;
        }
        if (c.text) {
          md += `${c.text}\n\n`;
        }
      });
    }
  });

  return md;
}

function escapeHtml(str) {
  if (!str) return "";
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

window.addEventListener("DOMContentLoaded", initLoom);
