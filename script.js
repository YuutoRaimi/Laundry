import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  setDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const STORAGE_KEY = "laundryTrackerData";
const THEME_KEY = "laundryTrackerTheme";
const OWNER_KEY = "laundryTrackerActiveOwner";
const MAX_BATCH_HISTORY = 2;

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const laundryDoc = doc(db, "laundry", "shared-list");

const defaultTypes = [
  "Kemeja",
  "Jaket",
  "Hoody Panjang",
  "Hoody Pendek",
  "Kaos Uniqlo",
  "Kaos Biasa",
  "Kaos Krah / Polo",
  "Celana Pendek",
  "Celana Panjang",
  "Kaos Kaki",
];

const laundryItems = {};
const itemNotes = {};
let itemTypes = [...defaultTypes];
let batchHistory = [];
let activeOwner = localStorage.getItem(OWNER_KEY) || "Saya";
let isRemoteReady = false;

loadLocalData();
loadTheme();
updateOwnerButtons();
renderItemTypes();
renderList();
renderHistory();
startFirestoreSync();

window.addLaundryItem = addLaundryItem;
window.addCustomType = addCustomType;
window.openCustomModal = openCustomModal;
window.closeCustomModal = closeCustomModal;
window.handleCustomInputKey = handleCustomInputKey;
window.toggleTheme = toggleTheme;
window.updateItemNote = updateItemNote;
window.setActiveOwner = setActiveOwner;
window.openArchiveModal = openArchiveModal;
window.closeArchiveModal = closeArchiveModal;
window.confirmArchiveBatch = confirmArchiveBatch;
window.openHistoryModal = openHistoryModal;
window.closeHistoryModal = closeHistoryModal;

function setActiveOwner(owner) {
  activeOwner = owner;
  localStorage.setItem(OWNER_KEY, owner);
  updateOwnerButtons();
}

function updateOwnerButtons() {
  const btnSaya = document.getElementById("ownerSaya");
  const btnKoko = document.getElementById("ownerKoko");

  if (!btnSaya || !btnKoko) return;

  btnSaya.classList.toggle("active", activeOwner === "Saya");
  btnKoko.classList.toggle("active", activeOwner === "Koko");
}

function formatBatchDate(date = new Date()) {
  const days = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const dayName = days[date.getDay()];
  const dayNum = date.getDate();
  const monthName = months[date.getMonth()];
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${dayName}, ${dayNum} ${monthName} • ${hours}:${minutes}`;
}

function addLaundryItem(name, amount = 1) {
  if (!laundryItems[name]) {
    laundryItems[name] = { Saya: 0, Koko: 0 };
  }

  laundryItems[name][activeOwner] = (laundryItems[name][activeOwner] || 0) + amount;

  saveData();
  renderList();
}

function getItemStep(name) {
  return name === "Kaos Kaki" ? 2 : 1;
}

function decreaseLaundryItem(name) {
  if (!laundryItems[name]) return;

  const step = getItemStep(name);
  const otherOwner = activeOwner === "Saya" ? "Koko" : "Saya";
  let targetOwner = activeOwner;

  if ((laundryItems[name][activeOwner] || 0) <= 0 && (laundryItems[name][otherOwner] || 0) > 0) {
    targetOwner = otherOwner;
  }

  const beforeQty = laundryItems[name][targetOwner] || 0;
  laundryItems[name][targetOwner] = Math.max(0, beforeQty - step);

  const remainingTotal = (laundryItems[name].Saya || 0) + (laundryItems[name].Koko || 0);
  if (remainingTotal <= 0) {
    delete laundryItems[name];
    delete itemNotes[name];
  }

  saveData();
  renderList();
}

function openCustomModal() {
  const modal = document.getElementById("customModal");
  const input = document.getElementById("itemName");
  const ownerHint = document.getElementById("customOwnerHint");

  if (ownerHint) {
    ownerHint.textContent = `Input sebagai: ${activeOwner}`;
  }

  input.value = "";
  modal.classList.remove("hidden");

  // Auto-focus hanya di desktop; di HP/iPad user ketuk manual agar keyboard tidak menutupi layar
  const isTouchDevice = window.matchMedia("(pointer: coarse)").matches;
  if (!isTouchDevice) {
    input.focus();
  }
}

function closeCustomModal(event) {
  if (event && event.target.id !== "customModal") {
    return;
  }

  const modal = document.getElementById("customModal");
  const input = document.getElementById("itemName");
  input.blur();
  modal.classList.add("hidden");
}

function handleCustomInputKey(event) {
  if (event.key === "Enter") {
    event.preventDefault();
    addCustomType();
  }
}

function addCustomType() {
  const input = document.getElementById("itemName");
  const name = input.value.trim();

  if (!name) {
    alert("Masukkan nama jenis barang dulu.");
    return;
  }

  if (!itemTypes.includes(name)) {
    itemTypes.push(name);
  }

  addLaundryItem(name, 1);
  renderItemTypes();
  input.value = "";
  closeCustomModal();
}

function renderItemTypes() {
  const itemTypesElement = document.getElementById("itemTypes");
  itemTypesElement.innerHTML = "";

  itemTypes.forEach((name) => {
    const button = document.createElement("button");

    button.type = "button";
    button.textContent = name;
    button.onclick = () => addLaundryItem(name, getItemStep(name));
    itemTypesElement.appendChild(button);
  });
}

function getTotals() {
  let totalSaya = 0;
  let totalKoko = 0;

  Object.values(laundryItems).forEach((counts) => {
    totalSaya += counts.Saya || 0;
    totalKoko += counts.Koko || 0;
  });

  return {
    totalSaya,
    totalKoko,
    grandTotal: totalSaya + totalKoko,
  };
}

function renderList() {
  const list = document.getElementById("list");
  const totalItems = document.getElementById("totalItems");
  const ownerSubtotals = document.getElementById("ownerSubtotals");
  const archiveBtn = document.getElementById("archiveBtn");
  list.innerHTML = "";

  const hasItems = Object.keys(laundryItems).length > 0;

  if (!hasItems) {
    list.innerHTML = `<li class="empty">Belum ada barang laundry.</li>`;
  }

  Object.entries(laundryItems).forEach(([name, counts]) => {
    const sayaQty = counts.Saya || 0;
    const kokoQty = counts.Koko || 0;
    const itemTotal = sayaQty + kokoQty;

    const item = document.createElement("li");
    const itemInfo = document.createElement("div");
    const itemName = document.createElement("span");
    const itemBreakdown = document.createElement("small");
    const itemQty = document.createElement("strong");
    const actions = document.createElement("div");
    const plusButton = document.createElement("button");
    const minusButton = document.createElement("button");
    const noteInput = document.createElement("input");

    itemInfo.className = "item-info";
    itemName.textContent = name;

    const parts = [];
    if (sayaQty > 0) parts.push(`Saya: ${sayaQty}`);
    if (kokoQty > 0) parts.push(`Koko: ${kokoQty}`);
    itemBreakdown.className = "item-breakdown";
    itemBreakdown.textContent = parts.join(" • ");

    itemInfo.appendChild(itemName);
    if (parts.length > 0) {
      itemInfo.appendChild(itemBreakdown);
    }

    itemQty.textContent = `${itemTotal} pcs`;

    actions.className = "item-actions";

    plusButton.type = "button";
    plusButton.className = "small-button plus-button";
    plusButton.textContent = "+";
    plusButton.onclick = () => addLaundryItem(name, getItemStep(name));

    minusButton.type = "button";
    minusButton.className = "small-button minus-button";
    minusButton.textContent = "-";
    minusButton.onclick = () => decreaseLaundryItem(name);

    noteInput.type = "text";
    noteInput.className = "note-input";
    noteInput.placeholder = "Catatan";
    noteInput.value = itemNotes[name] || "";
    noteInput.onchange = () => updateItemNote(name, noteInput.value);

    actions.appendChild(plusButton);
    actions.appendChild(minusButton);

    item.appendChild(itemInfo);
    item.appendChild(itemQty);
    item.appendChild(actions);
    item.appendChild(noteInput);
    list.appendChild(item);
  });

  const { totalSaya, totalKoko, grandTotal } = getTotals();
  totalItems.textContent = `${grandTotal} pcs`;
  ownerSubtotals.textContent = grandTotal > 0 ? `Saya: ${totalSaya} • Koko: ${totalKoko}` : "";

  if (archiveBtn) {
    archiveBtn.classList.toggle("hidden", grandTotal === 0);
  }
}

function openHistoryModal() {
  renderHistory();
  document.getElementById("historyModal").classList.remove("hidden");
}

function closeHistoryModal(event) {
  if (event && event.target.id !== "historyModal") {
    return;
  }
  document.getElementById("historyModal").classList.add("hidden");
}

function openArchiveModal() {
  const { totalSaya, totalKoko, grandTotal } = getTotals();
  if (grandTotal === 0) return;

  const summaryText = document.getElementById("archiveSummaryText");
  if (summaryText) {
    summaryText.textContent = `Simpan ${grandTotal} pcs (Saya: ${totalSaya}, Koko: ${totalKoko}) ke dalam riwayat pengiriman, lalu kosongkan daftar untuk totebag berikutnya?`;
  }

  document.getElementById("archiveModal").classList.remove("hidden");
}

function closeArchiveModal(event) {
  if (event && event.target.id !== "archiveModal") {
    return;
  }
  document.getElementById("archiveModal").classList.add("hidden");
}

function confirmArchiveBatch() {
  const { totalSaya, totalKoko, grandTotal } = getTotals();
  if (grandTotal === 0) {
    closeArchiveModal();
    return;
  }

  const structuredItems = Object.entries(laundryItems).map(([name, counts]) => {
    const s = counts.Saya || 0;
    const k = counts.Koko || 0;
    return {
      name,
      total: s + k,
      saya: s,
      koko: k,
      note: itemNotes[name] || "",
    };
  });

  batchHistory.unshift({
    date: formatBatchDate(),
    totalPcs: grandTotal,
    totalSaya,
    totalKoko,
    items: structuredItems,
  });

  if (batchHistory.length > MAX_BATCH_HISTORY) {
    batchHistory = batchHistory.slice(0, MAX_BATCH_HISTORY);
  }

  Object.keys(laundryItems).forEach((name) => delete laundryItems[name]);
  Object.keys(itemNotes).forEach((name) => delete itemNotes[name]);
  itemTypes = [...defaultTypes];

  saveData();
  renderItemTypes();
  renderList();
  renderHistory();
  closeArchiveModal();
}

function renderHistory() {
  const historyList = document.getElementById("historyList");
  if (!historyList) return;

  historyList.innerHTML = "";

  if (batchHistory.length === 0) {
    historyList.innerHTML = `<div class="history-empty">Belum ada riwayat totebag yang dikirim.</div>`;
    return;
  }

  batchHistory.forEach((batch) => {
    const card = document.createElement("div");
    card.className = "history-card";

    const top = document.createElement("div");
    top.className = "history-card-top";

    const dateSpan = document.createElement("span");
    dateSpan.className = "history-date";
    dateSpan.textContent = batch.date;

    const badgeSpan = document.createElement("span");
    badgeSpan.className = "history-badge";
    badgeSpan.textContent = `${batch.totalPcs} pcs`;

    top.appendChild(dateSpan);
    top.appendChild(badgeSpan);

    const sub = document.createElement("div");
    sub.className = "history-sub";
    sub.textContent = `Saya: ${batch.totalSaya} pcs • Koko: ${batch.totalKoko} pcs`;

    const rowsContainer = document.createElement("div");
    rowsContainer.className = "history-item-rows";

    if (Array.isArray(batch.items)) {
      batch.items.forEach((entry) => {
        const row = document.createElement("div");
        row.className = "history-row";

        if (typeof entry === "string") {
          const textSpan = document.createElement("span");
          textSpan.className = "history-row-name";
          textSpan.textContent = entry;
          row.appendChild(textSpan);
        } else {
          const leftSpan = document.createElement("span");
          leftSpan.className = "history-row-name";
          leftSpan.textContent = entry.name;

          if (entry.note) {
            const noteSpan = document.createElement("span");
            noteSpan.className = "history-row-note";
            noteSpan.textContent = ` (${entry.note})`;
            leftSpan.appendChild(noteSpan);
          }

          const rightSpan = document.createElement("span");
          rightSpan.className = "history-row-detail";

          const owners = [];
          if (entry.saya > 0) owners.push(`Saya: ${entry.saya}`);
          if (entry.koko > 0) owners.push(`Koko: ${entry.koko}`);

          rightSpan.innerHTML = `<strong>${entry.total} pcs</strong> (${owners.join(", ")})`;

          row.appendChild(leftSpan);
          row.appendChild(rightSpan);
        }

        rowsContainer.appendChild(row);
      });
    }

    card.appendChild(top);
    card.appendChild(sub);
    card.appendChild(rowsContainer);
    historyList.appendChild(card);
  });
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeCustomModal();
    closeArchiveModal();
    closeHistoryModal();
  }
});

document.addEventListener("focusin", (event) => {
  if (event.target.tagName === "INPUT" && window.matchMedia("(pointer: coarse)").matches) {
    setTimeout(() => {
      event.target.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 300);
  }
});

async function startFirestoreSync() {
  updateSyncStatus("syncing", "Menyambungkan...");

  try {
    const snapshot = await getDoc(laundryDoc);

    if (!snapshot.exists()) {
      await saveRemoteData();
    }

    onSnapshot(
      laundryDoc,
      (docSnapshot) => {
        if (!docSnapshot.exists()) {
          return;
        }

        isRemoteReady = true;
        updateSyncStatus("online", "Online");
        applySavedData(docSnapshot.data());
        saveLocalData();
        renderItemTypes();
        renderList();
        renderHistory();
      },
      (error) => {
        console.error("Realtime Firestore gagal:", error);
        updateSyncStatus("offline", "Offline");
        isRemoteReady = false;
      }
    );
  } catch (error) {
    console.error("Firestore gagal tersambung:", error);
    updateSyncStatus("offline", "Offline");
    isRemoteReady = false;
  }
}

function saveData() {
  saveLocalData();

  if (isRemoteReady) {
    updateSyncStatus("saving", "Menyimpan...");
    saveRemoteData().catch((error) => {
      console.error("Data gagal disimpan ke Firestore:", error);
      updateSyncStatus("offline", "Offline");
    });
  }
}

function saveLocalData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(getCurrentData()));
}

async function saveRemoteData() {
  await setDoc(laundryDoc, getCurrentData());
  updateSyncStatus("online", "Tersimpan");
}

function getCurrentData() {
  return {
    laundryItems: JSON.parse(JSON.stringify(laundryItems)),
    itemNotes: { ...itemNotes },
    itemTypes,
    batchHistory: batchHistory.slice(0, MAX_BATCH_HISTORY),
    updatedAt: new Date().toISOString(),
  };
}

function loadLocalData() {
  const savedData = localStorage.getItem(STORAGE_KEY);

  if (!savedData) {
    return;
  }

  try {
    applySavedData(JSON.parse(savedData));
  } catch (error) {
    localStorage.removeItem(STORAGE_KEY);
  }
}

function applySavedData(data) {
  const savedTypes = Array.isArray(data.itemTypes) ? data.itemTypes : [];

  Object.keys(laundryItems).forEach((name) => delete laundryItems[name]);
  Object.keys(itemNotes).forEach((name) => delete itemNotes[name]);

  const rawItems = data.laundryItems || {};
  Object.entries(rawItems).forEach(([name, val]) => {
    if (typeof val === "number") {
      laundryItems[name] = { Saya: val, Koko: 0 };
    } else if (val && typeof val === "object") {
      laundryItems[name] = {
        Saya: Number(val.Saya) || 0,
        Koko: Number(val.Koko) || 0,
      };
    }
  });

  Object.assign(itemNotes, data.itemNotes || {});
  itemTypes = [...new Set([...defaultTypes, ...savedTypes])];
  batchHistory = Array.isArray(data.batchHistory)
    ? data.batchHistory.slice(0, MAX_BATCH_HISTORY)
    : [];
}

function updateItemNote(name, note) {
  if (note.trim()) {
    itemNotes[name] = note.trim();
  } else {
    delete itemNotes[name];
  }

  saveData();
  renderList();
}

function updateSyncStatus(status, text) {
  const syncStatus = document.getElementById("syncStatus");

  if (!syncStatus) {
    return;
  }

  syncStatus.className = `sync-status ${status}`;
  syncStatus.textContent = text;
}

function toggleTheme() {
  const isDarkMode = document.documentElement.classList.toggle("dark-mode");
  localStorage.setItem(THEME_KEY, isDarkMode ? "dark" : "light");
  updateThemeButton();
}

function loadTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const shouldUseDark = savedTheme ? savedTheme === "dark" : prefersDark;

  document.documentElement.classList.toggle("dark-mode", shouldUseDark);
  updateThemeButton();
}

function updateThemeButton() {
  const themeToggle = document.getElementById("themeToggle");

  if (!themeToggle) {
    return;
  }

  themeToggle.textContent = document.documentElement.classList.contains("dark-mode") ? "Light" : "Dark";
}