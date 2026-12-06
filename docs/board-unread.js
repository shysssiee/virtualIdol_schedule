// Keep read state per viewer and role without sending an extra write to the server.
const NAV_SELECTOR = "[data-board-unread-link]";
const INTERVAL_MS = 30_000;
const state = new Map();
let stopCurrent = () => {};

const allowed = (user) =>
  Boolean(user?.id && (user.role === "owner" || user.role === "collaborator"));

export function boardReadKey(user) {
  return allowed(user) ? `idol-calendar:board-read:v1:${user.role}:${user.id}` : null;
}

function rowKeys(rows) {
  return rows
    .filter((row) => row?.id)
    .map((row) => `${row.source || ""}:${row.id}`);
}

export function boardHasUnread(rows, readKeys) {
  return rowKeys(rows).some((key) => !readKeys.has(key));
}

function getRead(key) {
  if (state.has(key)) return state.get(key);
  try {
    const saved = JSON.parse(globalThis.localStorage.getItem(key));
    if (Array.isArray(saved)) return new Set(saved);
  } catch {
    // Storage can be disabled. In that case, the current tab still works.
  }
  return new Set();
}

function updateButton(button, value) {
  if (!button) return;
  button.querySelector("[data-board-unread-dot]").hidden = !value;
  if (value) button.setAttribute("aria-label", `${button.textContent.trim()}（有新留言）`);
  else button.removeAttribute("aria-label");
}

export function markBoardSeen(user, rows) {
  const key = boardReadKey(user);
  if (!key || !Array.isArray(rows)) return;
  const next = new Set(rowKeys(rows));
  state.set(key, next);
  try {
    globalThis.localStorage.setItem(key, JSON.stringify([...next]));
  } catch {
    // Optional browser persistence must not interrupt loading the board.
  }
  updateButton(document.querySelector(NAV_SELECTOR), false);
}

export function boardNavLabel(label) {
  return `<span style="position:relative;display:inline-block">${label.slice(0, 1)}<span data-board-unread-dot hidden aria-hidden="true" style="position:absolute;top:-2px;right:-3px;width:7px;height:7px;border-radius:50%;background:#ef4444;pointer-events:none"></span></span>${label.slice(1)}`;
}

export function watchBoardNav({ nav, getUser, fetchBoard, boardOpen }) {
  stopCurrent();
  const button = nav.querySelector(NAV_SELECTOR);
  const key = boardReadKey(getUser());
  if (!button || !key) return;
  let active = true, loading = false, latestRows;
  const isCurrent = () => active && button.isConnected && boardReadKey(getUser()) === key;
  const check = async () => {
    if (!isCurrent() || loading || document.hidden ||
        button.closest("#admin-workspace")?.hidden) return;
    loading = true;
    try {
      const rows = await fetchBoard();
      if (!isCurrent() || !Array.isArray(rows)) return;
      latestRows = rows;
      updateButton(button, boardHasUnread(rows, getRead(key)));
    } catch {
      // The badge is optional; the board itself reports failed loads.
    } finally {
      loading = false;
    }
  };
  const storage = (event) => {
    if (!isCurrent() || event.key !== key) return;
    state.delete(key);
    if (latestRows) updateButton(button, boardHasUnread(latestRows, getRead(key)));
  };
  // Opening the board already loads its feed, so don't duplicate that request.
  if (!boardOpen) check();
  const timer = setInterval(() => {
    if (!isCurrent()) stop();
    else check();
  }, INTERVAL_MS);
  const stop = () => {
    if (!active) return;
    active = false;
    if (stopCurrent === stop) stopCurrent = () => {};
    clearInterval(timer);
    window.removeEventListener("focus", check);
    window.removeEventListener("storage", storage);
  };
  stopCurrent = stop;
  window.addEventListener("focus", check);
  window.addEventListener("storage", storage);
}
