// Public build: keep warnings/errors visible, silence development logs.
(() => {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
})();

// FastDork Background Script (Service Worker)

// --- Central Extension Logger ---
let dataMutationQueue = Promise.resolve();
let localRecoveryPending = true;
const PENDING_REPLACEMENT_KEY = "pendingLocalDataReplacement";
const CONTENT_SCRIPT_FILES = ["Script/content.js"];

function serializeDataMutation(mutation) {
  const task = dataMutationQueue.then(async () => {
    // A worker can be terminated between replacing values and removing obsolete keys.
    // Retry an interrupted cleanup before allowing any newer local changes.
    if (localRecoveryPending) await recoverLocalDataInQueue();
    return mutation();
  });
  dataMutationQueue = task.then(() => {}, () => {});
  return task;
}

self.addEventListener("error", (event) => {
  console.error(
    "FastDork: Uncaught background error:",
    event.message,
    `${event.filename || "unknown"}:${event.lineno || 0}:${event.colno || 0}`
  );
});

self.addEventListener("unhandledrejection", (event) => {
  console.error(
    "FastDork: Unhandled promise rejection:",
    event.reason?.message || event.reason
  );
  event.preventDefault();
});

// --- Icon Paths ---
const ICON_PATHS_DEFAULT = {
  16: "/img/icon16.png",
  19: "/img/icon19.png",
  24: "/img/icon24.png",
  32: "/img/icon32.png",
  38: "/img/icon38.png",
  48: "/img/icon48.png",
  128: "/img/icon128.png",
};
const ICON_PATHS_BLUE = {
  16: "/img/icon-blue16.png",
  19: "/img/icon-blue19.png",
  24: "/img/icon-blue24.png",
  32: "/img/icon-blue32.png",
  38: "/img/icon-blue38.png",
  48: "/img/icon-blue48.png",
  128: "/img/icon-blue128.png",
};
const ICON_PATHS_GREEN = {
  16: "/img/icon-green16.png",
  19: "/img/icon-green19.png",
  24: "/img/icon-green24.png",
  32: "/img/icon-green32.png",
  38: "/img/icon-green38.png",
  48: "/img/icon-green48.png",
  128: "/img/icon-green128.png",
};
const ICON_PATHS_RED = {
  16: "/img/icon-red16.png",
  19: "/img/icon-red19.png",
  24: "/img/icon-red24.png",
  32: "/img/icon-red32.png",
  38: "/img/icon-red38.png",
  48: "/img/icon-red48.png",
  128: "/img/icon-red128.png",
};

function getActionIconPaths(state = "default") {
  if (state === "blue") return ICON_PATHS_BLUE;
  if (state === "green") return ICON_PATHS_GREEN;
  if (state === "red") return ICON_PATHS_RED;
  return ICON_PATHS_DEFAULT;
}

function getActionVisualState(state = "default") {
  if (state === "blue") {
    return {
      badgeText: "RUN",
      badgeColor: "#0077ff",
      title: "FastDork - scraping",
    };
  }
  if (state === "green") {
    return {
      badgeText: "OK",
      badgeColor: "#00c853",
      title: "FastDork - import complete",
    };
  }
  if (state === "red") {
    return {
      badgeText: "!",
      badgeColor: "#d50000",
      title: "FastDork - CAPTCHA or import blocked",
    };
  }
  return {
    badgeText: "",
    badgeColor: "#f28c28",
    title: "FastDork",
  };
}

let currentActionIconState = "default";
let pendingActionIcon = null;
const actionIconImageDataCache = {};
const actionIconImageDataWarningKeys = new Set();
const actionIconTabStateCache = new Map();
const actionIconTabWarningKeys = new Set();

async function getActionIconImageData(state = "default") {
  if (actionIconImageDataCache[state]) {
    return actionIconImageDataCache[state];
  }

  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") {
    throw new Error("OffscreenCanvas/createImageBitmap unavailable in this browser context");
  }

  const imageDataBySize = {};
  const iconPaths = getActionIconPaths(state);

  for (const [size, iconPath] of Object.entries(iconPaths)) {
    const numericSize = Number(size);
    const iconUrl = chrome.runtime.getURL(iconPath.replace(/^\//, ""));
    const response = await fetch(iconUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch action icon asset: ${iconPath}`);
    }

    const bitmap = await createImageBitmap(await response.blob());
    const canvas = new OffscreenCanvas(numericSize, numericSize);
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, numericSize, numericSize);
    context.drawImage(bitmap, 0, 0, numericSize, numericSize);
    imageDataBySize[numericSize] = context.getImageData(
      0,
      0,
      numericSize,
      numericSize
    );
    if (typeof bitmap.close === "function") {
      bitmap.close();
    }
  }

  actionIconImageDataCache[state] = imageDataBySize;
  return imageDataBySize;
}

function warnActionIconImageDataOnce(state, context, error) {
  const warningKey = `${state}:${error?.message || error}`;
  if (actionIconImageDataWarningKeys.has(warningKey)) return;
  actionIconImageDataWarningKeys.add(warningKey);
  console.warn(
    `[${context}] Failed to apply "${state}" toolbar icon via imageData fallback:`,
    error
  );
}

function warnActionIconTabOnce(state, context, error) {
  const warningKey = `${state}:${error?.message || error}`;
  if (actionIconTabWarningKeys.has(warningKey)) return;
  actionIconTabWarningKeys.add(warningKey);
  console.warn(
    `[${context}] Failed to apply "${state}" toolbar icon to open tabs:`,
    error
  );
}

async function setActionIconForOpenTabs(state = "default", context = "setActionIcon") {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch (error) {
    warnActionIconTabOnce(state, context, error);
    return 0;
  }

  const iconPaths = getActionIconPaths(state);
  const visualState = getActionVisualState(state);
  let iconImageData = null;
  try {
    iconImageData = await getActionIconImageData(state);
  } catch (error) {
    warnActionIconImageDataOnce(state, `${context}:tabs`, error);
  }

  let appliedCount = 0;
  await Promise.all(
    tabs.map(async (tab) => {
      if (typeof tab.id !== "number") return;

      let tabIconApplied = false;
      try {
        await chrome.action.setIcon({ tabId: tab.id, path: iconPaths });
        tabIconApplied = true;
      } catch (error) {
        warnActionIconTabOnce(state, context, error);
      }

      if (iconImageData) {
        try {
          await chrome.action.setIcon({ tabId: tab.id, imageData: iconImageData });
          tabIconApplied = true;
        } catch (error) {
          warnActionIconTabOnce(state, context, error);
        }
      }

      try {
        await chrome.action.setIcon({ tabId: tab.id, path: iconPaths });
        tabIconApplied = true;
      } catch (error) {
        warnActionIconTabOnce(state, `${context}:final-path`, error);
      }

      if (tabIconApplied) {
        await chrome.action
          .setTitle({ tabId: tab.id, title: visualState.title })
          .catch((error) => warnActionIconTabOnce(state, context, error));
        await chrome.action
          .setBadgeText({ tabId: tab.id, text: visualState.badgeText })
          .catch((error) => warnActionIconTabOnce(state, context, error));
        await chrome.action
          .setBadgeBackgroundColor({
            tabId: tab.id,
            color: visualState.badgeColor,
          })
          .catch((error) => warnActionIconTabOnce(state, context, error));
        if (chrome.action.setBadgeTextColor) {
          await chrome.action
            .setBadgeTextColor({ tabId: tab.id, color: "#ffffff" })
            .catch((error) => warnActionIconTabOnce(state, context, error));
        }
        actionIconTabStateCache.set(tab.id, state);
        appliedCount++;
      } else {
        actionIconTabStateCache.delete(tab.id);
      }
    })
  );

  if (appliedCount > 0) {
    console.log(
      `[${context}] Applied "${state}" toolbar icon to ${appliedCount} open tab(s).`
    );
  }
  return appliedCount;
}

function getCurrentImportActionIconState() {
  if (!isAutoImporting) return currentActionIconState;
  return hasRunnableAutoImportTabs()
    ? "blue"
    : hasCaptchaPendingTabs()
      ? "red"
      : "blue";
}

function reapplyCurrentActionIcon(context = "reapplyCurrentActionIcon") {
  if (currentActionIconState === "default") return;
  return setActionIcon(currentActionIconState, context);
}

function setActionIcon(state = "default", context = "setActionIcon") {
  // Focus events must see the latest request even while the old PNG is loading.
  // Serialize the entire icon, badge and title update, including tab overrides.
  if (pendingActionIcon && state === currentActionIconState) return pendingActionIcon;
  currentActionIconState = state;
  const write = Promise.resolve(pendingActionIcon).then(async () => {
    if (pendingActionIcon !== write) return;
    try {
      await paintActionIcon(state, context);
    } finally {
      if (pendingActionIcon === write) pendingActionIcon = null;
    }
  });
  pendingActionIcon = write;
  return write;
}

async function paintActionIcon(state, context) {
  let iconApplied = false;
  const appliedMethods = [];
  try {
    const visualState = getActionVisualState(state);
    try {
      await chrome.action.setIcon({ path: getActionIconPaths(state) });
      iconApplied = true;
      appliedMethods.push("global-path");
    } catch (error) {
      console.warn(
        `[${context}] Failed to set "${state}" extension toolbar icon via path:`,
        error
      );
    }
    try {
      await chrome.action.setIcon({
        imageData: await getActionIconImageData(state),
      });
      iconApplied = true;
      appliedMethods.push("global-imageData");
    } catch (imageDataError) {
      warnActionIconImageDataOnce(state, context, imageDataError);
    }
    try {
      await chrome.action.setIcon({ path: getActionIconPaths(state) });
      iconApplied = true;
      appliedMethods.push("global-path-final");
    } catch (error) {
      console.warn(
        `[${context}] Failed to finalize "${state}" extension toolbar icon via path:`,
        error
      );
    }
    const tabAppliedCount = await setActionIconForOpenTabs(state, context);
    if (tabAppliedCount > 0) {
      iconApplied = true;
      appliedMethods.push(`tab-image:${tabAppliedCount}`);
    }
    await chrome.action.setTitle({ title: visualState.title }).catch((e) =>
      console.warn(`[${context}] Failed to set action title:`, e)
    );
    await chrome.action.setBadgeText({ text: visualState.badgeText }).catch((e) =>
      console.warn(`[${context}] Failed to set action badge text:`, e)
    );
    await chrome.action
      .setBadgeBackgroundColor({ color: visualState.badgeColor })
      .catch((e) =>
        console.warn(`[${context}] Failed to set action badge color:`, e)
      );
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ color: "#ffffff" }).catch((e) =>
        console.warn(`[${context}] Failed to set action badge text color:`, e)
      );
    }
    if (iconApplied) {
      console.log(
        `[${context}] Extension toolbar icon set to "${state}" via ${appliedMethods.join(", ") || "cached-tab-state"}.`
      );
    } else {
      console.warn(`[${context}] No toolbar icon application succeeded for "${state}".`);
    }
  } catch (e) {
    console.warn(`[${context}] Failed to set "${state}" extension toolbar icon:`, e);
  }
}

function reinforceActionIcon(state, context, attempts = 4, intervalMs = 600) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    setTimeout(() => {
      if (currentActionIconState !== state) return;
      setActionIcon(state, `${context}:reinforce-${attempt}`);
    }, attempt * intervalMs);
  }
}

// --- Global State ---
let isAutoImporting = false; // Tracks if an auto-import batch is active
let pendingImports = {};
let pendingResponseWatchdogs = {};
let autoImportTabIds = new Set();
let firstAutoImportTabId = null;
let expectedImportsCount = 0;
let importCancellationVersion = 0;
const validatingImportDestinations = new Set();
const IMPORT_JUST_FINISHED_KEY = "importJustFinished"; // Key for session storage (Auto)
const LAST_AUTO_IMPORT_LIST_KEY = "lastAutoImportListKey"; // Key for the list ID (Auto)
const MANUAL_IMPORT_JUST_FINISHED_KEY = "manualImportJustFinished"; // Key for session storage (Manual)
const LAST_MANUAL_IMPORT_LIST_KEY = "lastManualImportListKey"; // Key for the list ID (Manual)
const LAST_IMPORT_ACTIVITY_KEY = "lastImportActivity";
const LIST_UPDATED_AT_PREFIX = "listUpdatedAt-";
const LIST_REVISION_PREFIX = "listRevision-";
const ACTIVE_IMPORT_WORK_KEY = "activeImportWork";
const ABANDONED_IMPORT_KEY = "abandonedImport";
let abandonedImport = null;
let startupStateReady = Promise.resolve();
const ENABLE_TAB_FAVICON_STATUS = true;

function isImportCancelled(version) {
  return version !== importCancellationVersion;
}

function createImportCancelledError() {
  const error = new Error("Import cancelled.");
  error.name = "AbortError";
  return error;
}

function newDataToken() {
  return crypto.randomUUID();
}

function dataConflict(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function equalData(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every(
    (key, index) => key === rightKeys[index] && equalData(left[key], right[key])
  );
}

function validateListKey(listKey, creating = false) {
  if (typeof listKey !== "string" || !listKey.startsWith("List-") ||
    (creating && (!/^List-[DR]-/.test(listKey) || !fdListNames.valid(listKey.slice(7))))) {
    throw dataConflict("INVALID_LIST", "Invalid list key.");
  }
}

async function listSnapshotInQueue(listKey) {
  const revisionKey = `${LIST_REVISION_PREFIX}${listKey}`;
  const updatedAtKey = getListUpdatedAtStorageKey(listKey);
  const data = await getStorageData([listKey, revisionKey, updatedAtKey]);
  if (!Object.prototype.hasOwnProperty.call(data, listKey) || data[listKey] === undefined) {
    return { exists: false, items: [], revision: null, updatedAt: null };
  }
  if (!Array.isArray(data[listKey])) throw dataConflict("INVALID_LIST", "Stored list data is invalid.");
  let revision = data[revisionKey];
  if (typeof revision !== "string" || !revision) {
    revision = newDataToken();
    await setStorageData({ [revisionKey]: revision });
  }
  return { exists: true, items: data[listKey], revision, updatedAt: data[updatedAtKey] || null };
}

async function cancelDataDependentImports() {
  importCancellationVersion++;
  await resetAllImportStates();
  chrome.runtime.sendMessage({ action: "updateImportStatus", isImporting: false })
    .catch(ignoreExpectedRuntimeError);
}

async function abandonImportWork(reason, listKey = null) {
  importCancellationVersion++;
  await resetAllImportStates(false);
  abandonedImport = { reason, listKey, abandonedAt: new Date().toISOString() };
  await chrome.storage.session.set({ [ABANDONED_IMPORT_KEY]: abandonedImport });
  setActionIcon("red", "abandonImportWork");
  chrome.runtime.sendMessage({ action: "updateImportStatus", isImporting: false, abandonedImport })
    .catch(ignoreExpectedRuntimeError);
  if (listKey) notifyImportError(listKey, reason);
}

async function initializeAbandonedImportState() {
  try {
    const data = await chrome.storage.session.get([
      ACTIVE_IMPORT_WORK_KEY, ABANDONED_IMPORT_KEY, LAST_AUTO_IMPORT_LIST_KEY, IMPORT_JUST_FINISHED_KEY,
    ]);
    abandonedImport = data[ABANDONED_IMPORT_KEY] || null;
    const previousWork = data[ACTIVE_IMPORT_WORK_KEY];
    if (previousWork || (data[LAST_AUTO_IMPORT_LIST_KEY] && !data[IMPORT_JUST_FINISHED_KEY])) {
      await abandonImportWork("Previous import was abandoned after the background restarted.",
        previousWork?.listKey || data[LAST_AUTO_IMPORT_LIST_KEY] || null);
    }
  } catch (error) {
    console.warn("Could not read interrupted import state:", error);
  }
}

async function clearAbandonedImportState() {
  abandonedImport = null;
  await chrome.storage.session.remove(ABANDONED_IMPORT_KEY);
  chrome.runtime.sendMessage({ action: "updateImportStatus", isImporting: isAutoImporting, abandonedImport: null })
    .catch(ignoreExpectedRuntimeError);
}

async function cancelListDependentImports(listKey) {
  const dependsOnList = Object.values(pendingImports).some((info) => info.resultListKey === listKey) ||
    [...validatingImportDestinations].some((entry) => entry.listKey === listKey);
  if (dependsOnList) await cancelDataDependentImports();
}

const DRAFT_KEY = /^editorDraft-(panel|popup|tab)-\d+-(List-.+)$/;

function draftLists(records) {
  return new Set(Object.keys(records).map(key => DRAFT_KEY.exec(key)?.[2]).filter(Boolean));
}

function checkListCapacity(data, items) {
  const keys = Object.keys(data).filter(key => key.startsWith("List-"));
  if (keys.length >= BACKUP_LIMITS.lists || keys.reduce(
    (sum, key) => sum + countBackupLines(data[key]), countBackupLines(items)
  ) > BACKUP_LIMITS.totalLines) {
    throw dataConflict("LIST_LIMIT", "This list would exceed the backup limits.");
  }
}

// Local file management shares the editor's write queue and revision checks.
// The caller supplies the new name only. The stored text is the source of truth.
async function copySavedList(message, snapshot) {
  const { listKey, newName, action } = message;
  const rename = action === "renameList";
  const prefix = listKey.match(/^List-(?:[DR]-)?/)[0];
  if (!fdListNames.valid(newName) || !isTextList(snapshot.items)) {
    throw dataConflict("INVALID_LIST", "Invalid list name or contents.");
  }
  // An old, uncategorized key must not turn into a Dork or Result key.
  if (prefix === "List-" && /^[DR]-/.test(newName)) {
    throw dataConflict("LEGACY_LIST_NAME", "This name would change the list type.");
  }
  const destination = prefix + newName;
  const data = await getStorageData(null);
  if (Object.hasOwn(data, destination)) throw dataConflict("LIST_EXISTS", "This list already exists.");
  const session = await chrome.storage.session.get(null);
  const drafts = draftLists({ ...data, ...session });
  if (drafts.has(destination) || (rename && drafts.has(listKey))) {
    throw dataConflict("LIST_DRAFT", "Save or discard the draft for this list first.");
  }
  if (rename && (Object.values(pendingImports).some(info => info.resultListKey === listKey) ||
      [...validatingImportDestinations].some(entry => entry.listKey === listKey))) {
    throw dataConflict("LIST_BUSY", "This list is currently in use.");
  }
  if (!rename) checkListCapacity(data, snapshot.items);
  const revision = newDataToken();
  const updatedAt = new Date().toISOString();
  const next = {
    [destination]: snapshot.items, [LIST_REVISION_PREFIX + destination]: revision,
    [getListUpdatedAtStorageKey(destination)]: updatedAt,
  };
  if (rename && data["favorite-" + listKey]) next["favorite-" + destination] = true;
  const savedKeys = Object.keys(next);
  const prefs = rename ? Object.keys(data).filter(k =>
    (k.startsWith("tab2Save-") || k === "list-save-tab1") && data[k] === listKey) : [];
  for (const key of prefs) next[key] = destination;
  // A failed copy (including quota errors) must leave the original intact.
  await setStorageData(next);
  if (rename) {
    try {
      await removeStorageData([listKey, LIST_REVISION_PREFIX + listKey, getListUpdatedAtStorageKey(listKey), "favorite-" + listKey]);
    } catch (error) {
      const restore = [...prefs, ...savedKeys].filter(k => Object.hasOwn(data, k));
      if (restore.length) await setStorageData(Object.fromEntries(restore.map(k => [k, data[k]])));
      await removeStorageData(savedKeys.filter(k => !Object.hasOwn(data, k)));
      throw error;
    }
  }
  return { listKey: destination, revision, updatedAt };
}

function mutateList(message) {
  validateListKey(message.listKey, message.action === "createList");
  return serializeDataMutation(async () => {
    const { listKey, action } = message;
    const snapshot = await listSnapshotInQueue(listKey);
    if (action === "getListSnapshot") return snapshot;
    const pinKey = "favorite-" + listKey;
    if (action === "setFavorite") {
      if (!snapshot.exists || typeof message.pinned !== "boolean") {
        throw dataConflict("LIST_CONFLICT", "The list is unavailable.");
      }
      if (message.pinned) await setStorageData({ [pinKey]: true });
      else await removeStorageData(pinKey);
      return { pinned: message.pinned };
    }
    if (action === "undoDelete" || action === "forgetDelete") {
      const { deletedList } = await chrome.storage.session.get("deletedList");
      if (!deletedList || deletedList.listKey !== listKey || deletedList.token !== message.token) {
        throw dataConflict("UNDO_EXPIRED", "Deletion no longer available.");
      }
      if (action === "undoDelete") {
        if (snapshot.exists) throw dataConflict("LIST_EXISTS", "This name is in use.");
        checkListCapacity(await getStorageData(null), deletedList.items);
        await setStorageData({
          [listKey]: deletedList.items,
          [LIST_REVISION_PREFIX + listKey]: newDataToken(),
          [getListUpdatedAtStorageKey(listKey)]: new Date().toISOString(),
          ...(deletedList.pinned ? { [pinKey]: true } : {}),
        });
      }
      await chrome.storage.session.remove("deletedList");
      return { listKey };
    }
    if (action === "createList") {
      if (snapshot.exists) throw dataConflict("LIST_EXISTS", "This list already exists.");
    } else if (!snapshot.exists || snapshot.revision !== message.expectedRevision ||
      !Array.isArray(message.expectedItems) || !equalData(snapshot.items, message.expectedItems)) {
      throw dataConflict("LIST_CONFLICT", "This list changed or was deleted. Reload it before trying again.");
    }
    if (action === "renameList" || action === "duplicateList") {
      return copySavedList(message, snapshot);
    }
    if (action === "deleteList") {
      const allData = await getStorageData(null);
      const session = await chrome.storage.session.get(null);
      if (draftLists({ ...allData, ...session }).has(listKey)) {
        throw dataConflict("LIST_DRAFT", "Save or discard this draft first.");
      }
      const preferences = Object.keys(allData).filter((key) =>
        (key.startsWith("tab2Save-") || key === "list-save-tab1") && allData[key] === listKey
      );
      // Reserve space for undo before removing anything. No durable trash.
      const deletedList = { listKey, items: snapshot.items, pinned: !!allData[pinKey], token: newDataToken() };
      await chrome.storage.session.set({ deletedList });
      try {
        await cancelListDependentImports(listKey);
        await removeStorageData([
          listKey, LIST_REVISION_PREFIX + listKey, getListUpdatedAtStorageKey(listKey), pinKey, ...preferences,
        ]);
      } catch (error) {
        if (session.deletedList) await chrome.storage.session.set({ deletedList: session.deletedList });
        else await chrome.storage.session.remove("deletedList");
        throw error;
      }
      return { exists: false, items: [], revision: null, updatedAt: null, deleted: true };
    }
    const items = action === "createList" ? [] : message.items;
    if (!Array.isArray(items) || items.some((item) => typeof item !== "string")) {
      throw dataConflict("INVALID_LIST", "List items must be text.");
    }
    if (action !== "createList") await cancelListDependentImports(listKey);
    const revision = newDataToken();
    const updatedAt = new Date().toISOString();
    await setStorageData({
      [listKey]: items,
      [`${LIST_REVISION_PREFIX}${listKey}`]: revision,
      [getListUpdatedAtStorageKey(listKey)]: updatedAt,
    });
    return { exists: true, items, revision, updatedAt };
  });
}

function isTextList(value) {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function validOptions(options) {
  return options && typeof options.Target === "string" &&
    ["0", "1"].includes(options.ModeV) && typeof options.SearchEngine === "string" &&
    Object.keys(options).every(key => ["Target", "ModeV", "SearchEngine"].includes(key));
}

// A browser can accept sidePanel.open() and still create a zero-width view.
// Check from the worker because opening a panel can dismiss the original popup.
let panelRequest = 0;
function checkPanelAfterOpening(windowId, revision) {
  const request = panelRequest;
  setTimeout(async () => {
    if (request !== panelRequest) return;
    try {
      const visible = await Promise.race([
        chrome.runtime.sendMessage({ action: "isPanelVisible", windowId }).catch(() => false),
        new Promise(resolve => setTimeout(() => resolve(false), 500)),
      ]);
      if (visible === true || request !== panelRequest) return;

      await serializeDataMutation(async () => {
        const prefs = await getStorageData(["sidePanelEnabled", "dataResetRevision"]);
        if (request !== panelRequest || !prefs.sidePanelEnabled ||
            (prefs.dataResetRevision ?? null) !== revision) return;
        const tabs = await chrome.tabs.query({ windowId });
        if (!tabs.length || request !== panelRequest) return;
        await setStorageData({ sidePanelEnabled: false });
        await chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false })
          .catch(ignoreExpectedRuntimeError);
        const url = chrome.runtime.getURL("FastDork.html");
        const editor = tabs.find(tab => tab.url === url);
        if (editor) await chrome.tabs.update(editor.id, { active: true });
        else await chrome.tabs.create({ windowId, url, active: true });
      });
    } catch (error) {
      console.warn("Could not open the editor tab:", error.message);
    }
  }, 2000);
}

function viewDataRequest(message) {
  return serializeDataMutation(async () => {
    const { dataResetRevision, ...preferences } = await getStorageData([
      STORAGE_KEYS.DATA_RESET_REVISION, "saveTargetCheckboxState", "saveOption",
      "list-save-tab1", "sidePanelEnabled", "keepDrafts",
    ]);
    const revision = dataResetRevision ?? null;
    if (message.action === "getViewData") return { revision, preferences };
    if (revision !== message.expectedResetRevision) {
      throw dataConflict("STALE_VIEW", "The data was replaced in another window.");
    }
    const { key, kind, draft, enabled, options, selectedList } = message;
    const drafts = preferences.keepDrafts ? chrome.storage.local : chrome.storage.session;
    if (kind === "draft" && typeof key === "string" && DRAFT_KEY.test(key)) {
      if (draft === null) await drafts.remove(key);
      else if (typeof draft?.value === "string" && typeof draft.revision === "string" && isTextList(draft.items)) {
        await drafts.set({ [key]: {
          resetRevision: revision, value: draft.value, revision: draft.revision, items: draft.items,
          changedAt: Date.now(), token: newDataToken(),
        } });
      } else throw new Error("Invalid draft.");
    } else if (kind === "keepDrafts" && typeof enabled === "boolean") {
      if (enabled === !!preferences.keepDrafts) return {};
      const records = Object.fromEntries(Object.entries(await drafts.get(null)).filter(([k]) => DRAFT_KEY.test(k)));
      // Publish the preference together with the local copies. Keep the
      // previous store authoritative if the target has insufficient space.
      const localKeys = ["keepDrafts", ...Object.keys(records)];
      const sessionKeys = Object.keys(records);
      if (enabled) await setStorageData({ ...records, keepDrafts: true });
      else if (sessionKeys.length) await chrome.storage.session.set(records);
      try {
        if (!enabled) await removeStorageData(localKeys);
        else if (sessionKeys.length) await chrome.storage.session.remove(sessionKeys);
      } catch (error) {
        if (enabled) await removeStorageData(localKeys);
        else if (sessionKeys.length) await chrome.storage.session.remove(sessionKeys);
        throw error;
      }
    } else if (kind === "resumeDraft" && typeof key === "string" && DRAFT_KEY.test(key)) {
      const target = message.destination;
      if (typeof target !== "string" || DRAFT_KEY.exec(target)?.[2] !== DRAFT_KEY.exec(key)[2]) {
        throw new Error("Invalid destination.");
      }
      const records = await drafts.get([key, target]);
      const saved = records[key];
      if (!saved || saved.resetRevision !== revision || saved.token !== message.token ||
          (key !== target && records[target])) {
        throw dataConflict("LIST_DRAFT", "Check drafts before resuming.");
      }
      if (target !== key) {
        await drafts.set({ [target]: saved });
        try { await drafts.remove(key); }
        catch (error) {
          await drafts.remove(target);
          throw error;
        }
      }
      return { saved };
    } else if (kind === "panel" && typeof enabled === "boolean") {
      await setStorageData({ sidePanelEnabled: enabled });
      panelRequest++;
      if (enabled && Number.isInteger(message.windowId) && message.windowId >= 0) {
        checkPanelAfterOpening(message.windowId, revision);
      }
    } else if (kind === "selection" && typeof key === "string" && /^tab2Save-[\w.-]+$/.test(key)) {
      validateListKey(message.list);
      if (Array.isArray((await getStorageData(message.list))[message.list])) {
        await setStorageData({ [key]: message.list });
      }
    } else if (kind === "options" && typeof enabled === "boolean") {
      // Only a deliberate change to Save can re-enable persistence in another view.
      if (!message.toggle && !preferences.saveTargetCheckboxState) return {};
      if (!enabled) {
        await removeStorageData(["saveTargetCheckboxState", "saveOption", "list-save-tab1"]);
      } else {
        if (!validOptions(options) || typeof selectedList !== "string" ||
            (selectedList !== "0" && !selectedList.startsWith("List-D-"))) throw new Error("Invalid preferences.");
        await setStorageData({
          saveTargetCheckboxState: true,
          saveOption: options,
          "list-save-tab1": selectedList,
        });
      }
    } else throw new Error("Invalid settings change.");
    return {};
  });
}

function mutateSiteConfiguration(message) {
  const { domain, operation, expectedUserConfig, expectedDefaultConfig, config } = message;
  if (typeof domain !== "string" || !domain || ["__proto__", "constructor", "prototype"].includes(domain) ||
    !["save", "delete"].includes(operation) || !Object.hasOwn(message, "expectedUserConfig") ||
    !Object.hasOwn(message, "expectedDefaultConfig")) {
    throw dataConflict("INVALID_SITE_CONFIG", "Invalid site configuration change.");
  }
  return serializeDataMutation(async () => {
    const data = await getStorageData([STORAGE_KEYS.USER_SELECTORS, STORAGE_KEYS.DEFAULT_SELECTORS, STORAGE_KEYS.DATA_RESET_REVISION]);
    const userConfigs = { ...(data[STORAGE_KEYS.USER_SELECTORS] || {}) };
    const defaultConfigs = data[STORAGE_KEYS.DEFAULT_SELECTORS] || {};
    const currentUser = Object.hasOwn(userConfigs, domain) ? userConfigs[domain] : null;
    const currentDefault = Object.hasOwn(defaultConfigs, domain) ? defaultConfigs[domain] : null;
    if (!Object.hasOwn(message, "expectedResetRevision") ||
      (data[STORAGE_KEYS.DATA_RESET_REVISION] || null) !== message.expectedResetRevision ||
      !equalData(currentUser, expectedUserConfig) || !equalData(currentDefault, expectedDefaultConfig)) {
      throw dataConflict("SITE_CONFIG_CONFLICT", "This configuration changed. Reload it before trying again.");
    }
    if (operation === "save") {
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        throw dataConflict("INVALID_SITE_CONFIG", "Invalid site configuration.");
      }
      userConfigs[domain] = config;
    } else {
      delete userConfigs[domain];
    }
    await setStorageData({ [STORAGE_KEYS.USER_SELECTORS]: userConfigs });
    chrome.runtime.sendMessage({ action: "configChanged" }).catch(ignoreExpectedRuntimeError);
    return {};
  });
}

function ignoreExpectedRuntimeError(error) {
  const message = error?.message || String(error || "");
  if (
    message.includes("Could not establish connection") ||
    message.includes("Receiving end does not exist") ||
    message.includes("The message port closed")
  ) {
    return;
  }
  console.warn("FastDork: Ignored runtime message error:", message);
}

function getListUpdatedAtStorageKey(listKey) {
  if (!listKey || listKey === "0") return null;
  return `${LIST_UPDATED_AT_PREFIX}${listKey}`;
}

const STORAGE_KEYS = {
  DEFAULT_SELECTORS: "defaultSiteSelectors",
  USER_SELECTORS: "userSiteSelectors",
  DEFAULTS_INITIALIZED: "defaultsInitialized",
  SITE_CAPTCHA_DEFAULTS_MIGRATED: "siteCaptchaDefaultsMigratedV1",
  DATA_RESET_REVISION: "dataResetRevision",
};
const DEFAULT_DELAY = 500; // Default delay in ms if not provided
const AUTO_IMPORT_TIMEOUT = 20000; // Increased timeout slightly (20s)
const PAGINATION_NAVIGATION_TIMEOUT = 20000;
const CAPTCHA_CHECK_INTERVAL = 8000; // Check every 8 seconds if CAPTCHA is resolved
const CAPTCHA_MAX_WAIT_TIME = 180000; // Give up on CAPTCHA tab after 3 minutes
const CAPTCHA_RECOVERY_MAX_RETRIES = 4; // Retries after CAPTCHA appears resolved
const SAFE_URL_PROTOCOLS = new Set(["http:", "https:"]);
const IMPORT_COMPLETION_KEYS = [
  IMPORT_JUST_FINISHED_KEY,
  LAST_AUTO_IMPORT_LIST_KEY,
  MANUAL_IMPORT_JUST_FINISHED_KEY,
  LAST_MANUAL_IMPORT_LIST_KEY,
];
const SITE_CAPTCHA_CONFIG_KEYS = [
  "captchaUrlPatterns",
  "captchaTextPatterns",
  "captchaSelectors",
];

// --- State Variables (Ensure only one declaration) ---
let currentImportState = {
  isActive: false, // Is any bulk process (dorking/auto-import) running?
  isPaused: false, // DEPRECATED - keeping for compatibility but no longer used for global pause
  pausedTabId: null, // DEPRECATED
  pausedListKey: null, // DEPRECATED
};

// Helper to get storage data asynchronously
function getStorageData(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime.lastError) {
        console.error("Could not read local storage.");
        return reject(chrome.runtime.lastError);
      }
      resolve(result);
    });
  });
}

// Helper to set storage data asynchronously
function setStorageData(items) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(items, () => {
      if (chrome.runtime.lastError) {
        console.error("Could not write to local storage.");
        return reject(chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

// Helper to remove storage data asynchronously
function removeStorageData(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.remove(keys, () => {
      if (chrome.runtime.lastError) {
        console.error("Could not remove local storage entries.");
        return reject(chrome.runtime.lastError);
      }
      resolve();
    });
  });
}

function normalizeSafeHttpUrl(url) {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (!SAFE_URL_PROTOCOLS.has(parsed.protocol)) return null;
    return parsed.href;
  } catch (error) {
    return null;
  }
}

function buildSafeSearchUrl(baseUrl, query, defaultParams = "") {
  if (!normalizeSafeHttpUrl(baseUrl)) return null;
  const params = typeof defaultParams === "string" ? defaultParams : "";
  return normalizeSafeHttpUrl(`${baseUrl}${encodeURIComponent(query)}${params}`);
}

function sanitizeImportedListItem(item) {
  if (typeof item !== "string") return null;
  const cleaned = item
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!cleaned) return null;

  const blockedSchemeMatch = cleaned.match(
    /^(javascript|data|vbscript|file|chrome|chrome-extension|blob|about):/i
  );
  if (blockedSchemeMatch) return null;

  return cleaned;
}

function getSanitizedImportedItems(data) {
  if (typeof data === "string") {
    return data
      .split("\n")
      .map((item) => sanitizeImportedListItem(item))
      .filter(Boolean);
  }
  if (Array.isArray(data)) {
    return data
      .map((item) => sanitizeImportedListItem(item == null ? "" : String(item)))
      .filter(Boolean);
  }
  return [];
}

function getUniqueImportedItemCount(data) {
  return new Set(getSanitizedImportedItems(data)).size;
}

// Runs in the extension's isolated world. A site may offer SVG, alternate PNG
// and shortcut icons at once. Let the browser choose only the status icon.
function updateFaviconInPage(iconUrl, expectedPage) {
  const view = globalThis.fastDorkFavicon || { originals: new Map() };
  if (!iconUrl) {
    view.addedIcon?.remove();
    for (const [link, original] of view.originals) {
      if (!link.isConnected || link.href !== view.url) continue;
      for (const [key, value] of Object.entries(original)) {
        if (value === null) link.removeAttribute(key);
        else link.setAttribute(key, value);
      }
    }
    delete globalThis.fastDorkFavicon;
    return;
  }
  if (!document.head || location.origin + location.pathname !== expectedPage) return;

  // Keep the site's link elements in place so it can still switch themes.
  globalThis.fastDorkFavicon = view;
  for (const link of view.originals.keys()) {
    if (!link.isConnected) view.originals.delete(link);
  }
  const icons = document.head.querySelectorAll('link[rel~="icon" i]');
  if (!icons.length) {
    view.addedIcon = document.createElement("link");
    view.addedIcon.rel = "icon";
    document.head.appendChild(view.addedIcon);
  }
  for (const link of icons.length ? icons : [view.addedIcon]) {
    if (link !== view.addedIcon && link.href !== view.url) {
      view.originals.set(link, {
        href: link.getAttribute("href"),
        type: link.getAttribute("type"),
      });
    }
    if (link.type !== "image/png") link.type = "image/png";
    if (link.href !== iconUrl) link.href = iconUrl;
  }
  view.url = iconUrl;
}

function getTabFaviconPath(state = "default") {
  if (state === "blue") return "img/icon-blue48.png";
  if (state === "green") return "img/icon-green48.png";
  if (state === "red") return "img/icon-red48.png";
  return "img/icon48.png";
}

const tabFaviconDataUrlCache = {};

async function getTabFaviconDataUrl(state = "default") {
  const path = getTabFaviconPath(state);
  if (tabFaviconDataUrlCache[path]) {
    return tabFaviconDataUrlCache[path];
  }

  const url = chrome.runtime.getURL(path);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch icon asset: ${path}`);
  }
  const blob = await response.blob();
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Failed to read icon asset: ${path}`));
    reader.readAsDataURL(blob);
  });
  tabFaviconDataUrlCache[path] = dataUrl;
  return dataUrl;
}

// Keep only the presentation state in memory. A new document loses its <head>,
// while a history change may replace the site's icon in the existing document.
const tabFavicons = new Map();

function clearTabFavicon(tabId) {
  const view = tabFavicons.get(tabId);
  tabFavicons.delete(tabId);
  if (!view) return;
  return view.write.then(() => {
    if (!view.documentId || tabFavicons.has(tabId)) return;
    return chrome.scripting.executeScript({
      target: { tabId, documentIds: [view.documentId] },
      func: updateFaviconInPage,
      args: [null],
    }).catch(() => {}); // The document may already be gone.
  });
}

function paintTabFavicon(tabId, view, tab) {
  const state = view.state;
  view.write = view.write.then(async () => {
    if (tabFavicons.get(tabId) !== view || state !== view.state) return;
    const currentTab = tab || await chrome.tabs.get(tabId);
    if (tabFavicons.get(tabId) !== view) return;
    const address = currentTab.pendingUrl || currentTab.url;
    if (!address || !/^https?:/.test(address)) {
      if (view.scope) clearTabFavicon(tabId);
      return;
    }
    const url = new URL(address);
    const page = url.origin + url.pathname;
    // Keep /section/1 and /section/2 together, distinct from /section/.
    const scope = page.replace(/\/\d+\/?$/, "/#");
    if (view.scope && view.scope !== scope) {
      clearTabFavicon(tabId);
      return;
    }
    view.scope = scope;
    if (currentTab.status === "loading") return;
    const icon = await getTabFaviconDataUrl(state);
    if (tabFavicons.get(tabId) !== view || state !== view.state) return;
    view.icon = icon;
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: updateFaviconInPage,
      args: [icon, page],
    });
    view.documentId = frame?.documentId;
  }).catch(error => {
    console.warn("FastDork: Could not display tab icon", tabId, error.message);
  });
  return view.write;
}

function setTabFaviconState(tabId, state = "default") {
  if (!ENABLE_TAB_FAVICON_STATUS) return Promise.resolve();
  const view = tabFavicons.get(tabId) || { write: Promise.resolve() };
  view.state = state;
  view.siteIconChanges = 0;
  tabFavicons.set(tabId, view);
  return paintTabFavicon(tabId, view);
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  const view = tabFavicons.get(tabId);
  if (!view) return;
  // Allow late theme icons after navigation, without fighting an animated favicon.
  if (change.url || change.status === "complete") {
    view.siteIconChanges = 0;
  } else {
    if (!change.favIconUrl || change.favIconUrl === view.icon || view.siteIconChanges >= 3) return;
    view.siteIconChanges++;
  }
  return paintTabFavicon(tabId, view, tab);
});

// --- Function to check if a tab is part of the current auto-import batch ---
function isTabPartOfAutoImport(tabId) {
  // Check if auto-import is active AND the tab is in our tracking list
  return (
    isAutoImporting &&
    pendingImports.hasOwnProperty(tabId) &&
    pendingImports[tabId]?.isAutoImport === true
  );
}

function hasCaptchaPendingTabs() {
  return Object.values(pendingImports).some(
    (importInfo) => importInfo && importInfo.hasCaptcha === true
  );
}

function getPendingCaptchaInfo() {
  const entry = Object.entries(pendingImports).find(
    ([, importInfo]) => importInfo && importInfo.hasCaptcha === true
  );
  if (!entry) return null;
  const [tabId, importInfo] = entry;
  return {
    tabId: Number(tabId),
    reason: importInfo.captchaReason || "CAPTCHA detected",
    listKey: importInfo.resultListKey || null,
  };
}

function hasRunnableAutoImportTabs() {
  return Object.values(pendingImports).some(
    (importInfo) =>
      importInfo &&
      importInfo.isAutoImport === true &&
      importInfo.hasCaptcha !== true
  );
}

function isAutoImportBlockedByCaptcha() {
  return (
    isAutoImporting &&
    hasCaptchaPendingTabs() &&
    !hasRunnableAutoImportTabs()
  );
}

function notifyCaptchaBlockedIfAllBlocked(context = "captcha") {
  if (!isAutoImportBlockedByCaptcha()) return false;
  const captchaInfo = getPendingCaptchaInfo();
  if (!captchaInfo) return false;

  console.log(
    `[${context}] All remaining auto-import tabs are blocked by CAPTCHA. Notifying popup.`
  );
  chrome.runtime
    .sendMessage({
      type: "IMPORT_PAUSED",
      tabId: captchaInfo.tabId,
      reason: captchaInfo.reason,
      activeListKey: captchaInfo.listKey,
      allRemainingBlocked: true,
    })
    .catch(ignoreExpectedRuntimeError);
  return true;
}

function refreshImportActionIcon() {
  if (!isAutoImporting) {
    setActionIcon("default", "refreshImportActionIcon");
    return;
  }

  setActionIcon(getCurrentImportActionIconState(), "refreshImportActionIcon");
}

function clearPendingResponseWatchdog(tabId) {
  const watchdog = pendingResponseWatchdogs[tabId];
  if (!watchdog) return;
  clearTimeout(watchdog.timerId);
  delete pendingResponseWatchdogs[tabId];
}

function clearAllPendingResponseWatchdogs() {
  Object.keys(pendingResponseWatchdogs).forEach((tabId) => {
    clearPendingResponseWatchdog(Number(tabId));
  });
}

function registerPendingResponseWatchdog(tabId, page, resultListKey) {
  clearPendingResponseWatchdog(tabId);

  const timeoutMs = AUTO_IMPORT_TIMEOUT + 5000;
  const timerId = setTimeout(() => {
    const importInfo = pendingImports[tabId];
    if (!importInfo) {
      clearPendingResponseWatchdog(tabId);
      return;
    }

    // Ignore stale watchdogs for older pages.
    if (importInfo.currentPage !== page) {
      clearPendingResponseWatchdog(tabId);
      return;
    }

    const retries = importInfo.watchdogRetries || 0;
    if (retries < 1) {
      importInfo.watchdogRetries = retries + 1;
      console.warn(
        `[BG watchdog:T${tabId} P${page}] No response in ${timeoutMs}ms. Retrying extraction once.`
      );
      clearPendingResponseWatchdog(tabId);
      extractAndSaveDataFromTab(tabId, resultListKey, page);
      return;
    }

    console.error(
      `[BG watchdog:T${tabId} P${page}] No response after retry. Treating as extraction failure.`
    );
    clearPendingResponseWatchdog(tabId);
    finishPendingImportFailure(tabId, `[BG watchdog:T${tabId} P${page}]`,
      `Import abandoned: no response from content script after ${timeoutMs}ms and its existing retry.`);
  }, timeoutMs);

  pendingResponseWatchdogs[tabId] = {
    timerId,
    page,
    resultListKey,
    startedAt: Date.now(),
  };
}

function getLikelyCaptchaUrlReason(url) {
  if (typeof url !== "string" || !url) return false;
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    if (hostname.includes("google.") && pathname.startsWith("/sorry")) {
      return "Google sorry/CAPTCHA page";
    }
    if (
      hostname.endsWith("bing.com") &&
      (pathname.startsWith("/turing/captcha") ||
        pathname.includes("/captcha"))
    ) {
      return "Bing CAPTCHA challenge page";
    }
    return false;
  } catch (error) {
    return false;
  }
}

function isLikelyCaptchaUrl(url) {
  return Boolean(getLikelyCaptchaUrlReason(url));
}

function normalizeConfigHostname(hostname) {
  return String(hostname || "").toLowerCase().replace(/^www\./, "");
}

function getConfigListValue(config, key) {
  const value = config?.[key];
  if (Array.isArray(value)) {
    return value.map((item) => String(item || "").trim()).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return [value.trim()];
  }
  return [];
}

async function getSiteConfigForUrl(url) {
  if (typeof url !== "string" || !url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch (error) {
    return null;
  }

  const hostname = normalizeConfigHostname(parsed.hostname);
  const baseDomain = hostname.split(".").slice(-2).join(".");
  const lowerHref = parsed.href.toLowerCase();
  const data = await getStorageData([
    STORAGE_KEYS.USER_SELECTORS,
    STORAGE_KEYS.DEFAULT_SELECTORS,
  ]);
  const allConfigs = {
    ...(data[STORAGE_KEYS.DEFAULT_SELECTORS] || {}),
    ...(data[STORAGE_KEYS.USER_SELECTORS] || {}),
  };

  if (allConfigs[hostname]) return allConfigs[hostname];
  if (allConfigs[baseDomain]) return allConfigs[baseDomain];

  return (
    Object.values(allConfigs).find((config) =>
      getConfigListValue(config, "matchPatterns").some((pattern) =>
        lowerHref.includes(pattern.toLowerCase())
      )
    ) || null
  );
}

async function getConfiguredCaptchaUrlReason(url) {
  if (typeof url !== "string" || !url) return false;
  const config = await getSiteConfigForUrl(url);
  const lowerHref = url.toLowerCase();
  const matchedPattern = getConfigListValue(config, "captchaUrlPatterns").find(
    (pattern) => lowerHref.includes(pattern.toLowerCase())
  );
  return matchedPattern
    ? `Configured CAPTCHA URL pattern matched: ${matchedPattern}`
    : false;
}

async function getCaptchaUrlReason(url) {
  return getLikelyCaptchaUrlReason(url) || (await getConfiguredCaptchaUrlReason(url));
}

function markCaptchaDetectedForTab(tabId, reason = "CAPTCHA detected") {
  console.log(`FastDork: CAPTCHA detected for tab ${tabId}. Reason: ${reason}`);
  clearPendingResponseWatchdog(tabId);
  setTabFaviconState(tabId, "red");

  if (!isTabPartOfAutoImport(tabId)) {
    console.log(
      `FastDork: CAPTCHA detected on tab ${tabId}, but it's not part of an active import. Ignoring.`
    );
    return;
  }

  const importInfo = pendingImports[tabId];
  if (importInfo.hasCaptcha) {
    console.log(`FastDork: Tab ${tabId} already marked as CAPTCHA-blocked.`);
    return;
  }

  importInfo.hasCaptcha = true;
  importInfo.captchaDetectedAt = Date.now();
  importInfo.captchaReason = reason;

  console.log(
    `FastDork: CAPTCHA detected on tab ${tabId}. Marking tab for automatic retry. Other tabs continue normally.`
  );

  refreshImportActionIcon();
  focusCaptchaTab(tabId);
  notifyCaptchaBlockedIfAllBlocked("markCaptchaDetectedForTab");
  chrome.scripting
    .executeScript({
      target: { tabId: tabId },
      func: showCaptchaBannerInPage,
    })
    .catch((err) =>
      console.warn(`Error injecting CAPTCHA banner into tab ${tabId}:`, err.message)
    );

  scheduleCaptchaCheck(tabId);
}

function normalizeUrlForNavigationCheck(url) {
  if (typeof url !== "string" || !url) return null;
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.href;
  } catch (error) {
    return url;
  }
}

function getGoogleSearchStartOffset(url) {
  if (typeof url !== "string" || !url) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes("google.") || parsed.pathname !== "/search") {
      return null;
    }
    const start = Number(parsed.searchParams.get("start") || "0");
    return Number.isFinite(start) ? start : null;
  } catch (error) {
    return null;
  }
}

function getPaginationPageIdentity(url) {
  if (typeof url !== "string" || !url) return null;
  try {
    const parsed = new URL(url);
    parsed.hash = "";

    if (parsed.hostname.includes("google.") && parsed.pathname === "/search") {
      const query = parsed.searchParams.get("q") || "";
      const start = parsed.searchParams.get("start") || "0";
      const filter = parsed.searchParams.get("filter") || "";
      return `google:${parsed.hostname}:${query}:start=${start}:filter=${filter}`;
    }

    return parsed.href;
  } catch (error) {
    return url;
  }
}

function waitForPaginatedTabReady(tabId, previousUrl, expectedUrl, logPrefix) {
  const normalizedPrevious = normalizeUrlForNavigationCheck(previousUrl);
  const normalizedExpected = normalizeUrlForNavigationCheck(expectedUrl);

  return new Promise((resolve) => {
    let settled = false;
    let lastUrl = null;

    const cleanup = () => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearInterval(pollTimer);
      clearTimeout(timeoutTimer);
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const isReadyUrl = (url, status) => {
      if (typeof url !== "string" || !url.startsWith("http")) return false;
      const normalizedUrl = normalizeUrlForNavigationCheck(url);
      const reachedExpected =
        normalizedExpected && normalizedUrl === normalizedExpected;
      const leftPrevious =
        normalizedPrevious && normalizedUrl && normalizedUrl !== normalizedPrevious;

      return status === "complete" && (reachedExpected || leftPrevious);
    };

    const checkTabState = (url, status, reason) => {
      if (settled) return;
      if (url) lastUrl = url;
      if (isReadyUrl(url, status)) {
        console.log(
          `${logPrefix} Pagination target ready via ${reason}. URL: ${url}`
        );
        finish({ success: true, url, reason });
      }
    };

    function onUpdated(updatedTabId, changeInfo, tab) {
      if (updatedTabId !== tabId) return;
      const url = tab?.url || changeInfo?.url || lastUrl;
      const status = changeInfo?.status || tab?.status;
      checkTabState(url, status, "tabs.onUpdated");
    }

    chrome.tabs.onUpdated.addListener(onUpdated);

    const pollTimer = setInterval(async () => {
      try {
        const tab = await chrome.tabs.get(tabId);
        checkTabState(tab.url, tab.status, "poll");
      } catch (error) {
        console.warn(
          `${logPrefix} Pagination wait failed while polling tab ${tabId}: ${
            error.message || error
          }`
        );
        finish({ success: false, url: lastUrl, reason: "tab unavailable" });
      }
    }, 250);

    const timeoutTimer = setTimeout(() => {
      console.warn(
        `${logPrefix} Pagination wait timed out after ${PAGINATION_NAVIGATION_TIMEOUT}ms. Previous: ${
          previousUrl || "(unknown)"
        }, expected: ${expectedUrl || "(unknown)"}, last: ${
          lastUrl || "(unknown)"
        }`
      );
      finish({ success: false, url: lastUrl, reason: "timeout" });
    }, PAGINATION_NAVIGATION_TIMEOUT);
  });
}

async function forceExpectedPaginationUrl(tabId, expectedUrl, logPrefix, cancellationVersion = importCancellationVersion) {
  const safeExpectedUrl = normalizeSafeHttpUrl(expectedUrl);
  if (!safeExpectedUrl) {
    console.warn(`${logPrefix} Refusing to force unsafe pagination URL: ${expectedUrl || "(empty)"}`);
    return false;
  }

  try {
    const tab = await chrome.tabs.get(tabId);
    if (isImportCancelled(cancellationVersion)) return false;
    const currentUrl = normalizeUrlForNavigationCheck(tab.url);
    const normalizedExpected = normalizeUrlForNavigationCheck(safeExpectedUrl);

    if (currentUrl === normalizedExpected) {
      console.log(`${logPrefix} Expected pagination URL is already loaded.`);
      return true;
    }

    console.warn(
      `${logPrefix} Pagination click did not finish in time. Forcing expected URL: ${safeExpectedUrl}`
    );
    await chrome.tabs.update(tabId, { url: safeExpectedUrl });
    return true;
  } catch (error) {
    console.warn(
      `${logPrefix} Could not force expected pagination URL: ${
        error.message || error
      }`
    );
    return false;
  }
}

function scheduleExtractionAfterPagination(
  tabId,
  resultListKey,
  nextPage,
  previousUrl,
  expectedUrl
) {
  const logPrefix = `[BG pagination:P${nextPage} T:${tabId}]`;
  const importInfo = pendingImports[tabId];
  const cancellationVersion = importCancellationVersion;
  if (importInfo) {
    importInfo.status = "navigating";
    importInfo.expectedPageUrl = expectedUrl || null;
    refreshImportActionIcon();
  }

  waitForPaginatedTabReady(tabId, previousUrl, expectedUrl, logPrefix).then(
    async (waitResult) => {
      if (
        isImportCancelled(cancellationVersion) ||
        pendingImports[tabId] !== importInfo ||
        !pendingImports.hasOwnProperty(tabId) ||
        pendingImports[tabId].hasCaptcha
      ) {
        console.log(
          `${logPrefix} Aborting scheduled extraction (CAPTCHA detected or tab removed).`
        );
        return;
      }

      if (!waitResult.success && expectedUrl) {
        const forced = await forceExpectedPaginationUrl(
          tabId,
          expectedUrl,
          logPrefix,
          cancellationVersion
        );
        if (forced) {
          waitResult = await waitForPaginatedTabReady(
            tabId,
            previousUrl,
            expectedUrl,
            `${logPrefix}:forced`
          );
        }
      }

      if (
        isImportCancelled(cancellationVersion) ||
        pendingImports[tabId] !== importInfo ||
        !pendingImports.hasOwnProperty(tabId) ||
        pendingImports[tabId].hasCaptcha
      ) {
        console.log(
          `${logPrefix} Aborting scheduled extraction after forced navigation (CAPTCHA detected or tab removed).`
        );
        return;
      }

      if (!waitResult.success) {
        console.warn(
          `${logPrefix} Proceeding after pagination wait ${waitResult.reason}. Extraction will validate the page.`
        );
      }

      const pageDelay = pendingImports[tabId]?.delayBetweenPages || 0;
      if (pageDelay > 0) {
        console.log(
          `${logPrefix} Waiting ${pageDelay}ms before extracting next page.`
        );
        pendingImports[tabId].status = "waiting";
        refreshImportActionIcon();
        await new Promise((resolve) => setTimeout(resolve, pageDelay));
      }

      if (
        isImportCancelled(cancellationVersion) ||
        pendingImports[tabId] !== importInfo ||
        !pendingImports.hasOwnProperty(tabId) ||
        pendingImports[tabId].hasCaptcha
      ) {
        console.log(
          `${logPrefix} Aborting delayed extraction (CAPTCHA detected or tab removed).`
        );
        return;
      }

      console.log(`${logPrefix} Triggering extraction.`);
      extractAndSaveDataFromTab(tabId, resultListKey, nextPage);
    }
  );
}

async function focusCaptchaTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.tabs.update(tabId, { active: true });
    if (typeof tab.windowId === "number") {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
  } catch (e) {
    console.warn(`[CAPTCHA Focus] Unable to focus tab ${tabId}:`, e.message);
  }
}

function showCaptchaBannerInPage() {
  const bannerId = "fastdork-captcha-banner";
  if (document.getElementById(bannerId)) return;

  const banner = document.createElement("div");
  banner.id = bannerId;
  banner.textContent =
    "FastDork: CAPTCHA detected on this tab. Solve it here, then FastDork will resume import automatically.";
  banner.style.position = "fixed";
  banner.style.top = "0";
  banner.style.left = "0";
  banner.style.right = "0";
  banner.style.zIndex = "2147483647";
  banner.style.background = "#b30000";
  banner.style.color = "#fff";
  banner.style.padding = "10px 14px";
  banner.style.fontSize = "14px";
  banner.style.fontFamily = "Arial, sans-serif";
  banner.style.textAlign = "center";
  banner.style.boxShadow = "0 2px 8px rgba(0,0,0,0.3)";
  document.documentElement.appendChild(banner);
}

function removeCaptchaBannerInPage() {
  const banner = document.getElementById("fastdork-captcha-banner");
  if (banner) banner.remove();
}

async function getImportCompletionState() {
  const [sessionData, localData] = await Promise.all([
    chrome.storage.session.get(IMPORT_COMPLETION_KEYS).catch((error) => {
      console.warn("Session completion state read failed:", error);
      return {};
    }),
    chrome.storage.local.get(IMPORT_COMPLETION_KEYS).catch((error) => {
      console.warn("Local completion state read failed:", error);
      return {};
    }),
  ]);

  return {
    [IMPORT_JUST_FINISHED_KEY]:
      sessionData[IMPORT_JUST_FINISHED_KEY] === true ||
      localData[IMPORT_JUST_FINISHED_KEY] === true,
    [LAST_AUTO_IMPORT_LIST_KEY]:
      sessionData[LAST_AUTO_IMPORT_LIST_KEY] ||
      localData[LAST_AUTO_IMPORT_LIST_KEY],
    [MANUAL_IMPORT_JUST_FINISHED_KEY]:
      sessionData[MANUAL_IMPORT_JUST_FINISHED_KEY] === true ||
      localData[MANUAL_IMPORT_JUST_FINISHED_KEY] === true,
    [LAST_MANUAL_IMPORT_LIST_KEY]:
      sessionData[LAST_MANUAL_IMPORT_LIST_KEY] ||
      localData[LAST_MANUAL_IMPORT_LIST_KEY],
  };
}

async function setImportCompletionState(resultListKey = null) {
  const completionState = { [IMPORT_JUST_FINISHED_KEY]: true };
  if (resultListKey) {
    completionState[LAST_AUTO_IMPORT_LIST_KEY] = resultListKey;
  }

  await Promise.all([
    chrome.storage.session.set(completionState),
    chrome.storage.local.set(completionState),
  ]);
}

function clearImportCompletionState() {
  return Promise.all([
    chrome.storage.session.remove(IMPORT_COMPLETION_KEYS),
    chrome.storage.local.remove(IMPORT_COMPLETION_KEYS),
  ]).catch((error) => {
    console.warn("Completion state clear failed:", error);
  });
}

async function recordImportActivity(
  listKey,
  { count = 0, duplicateCount = 0, foundCount = 0 } = {}
) {
  const numericCount = Number(count) || 0;
  const numericDuplicateCount = Number(duplicateCount) || 0;
  const numericFoundCount = Number(foundCount) || 0;
  if (!listKey || numericFoundCount <= 0) return;

  try {
    const data = await chrome.storage.session.get(LAST_IMPORT_ACTIVITY_KEY);
    const previous = data[LAST_IMPORT_ACTIVITY_KEY] || null;
    const sameList = previous?.listKey === listKey;
    const previousCount = sameList ? Number(previous.count) || 0 : 0;
    const previousDuplicateCount = sameList
      ? Number(previous.duplicateCount) || 0
      : 0;
    const previousFoundCount = sameList ? Number(previous.foundCount) || 0 : 0;
    const nextCount = previousCount + numericCount;
    const nextDuplicateCount = previousDuplicateCount + numericDuplicateCount;
    const nextFoundCount = previousFoundCount + numericFoundCount;
    if (nextCount <= 0 && nextDuplicateCount <= 0) return;

    await chrome.storage.session.set({
      [LAST_IMPORT_ACTIVITY_KEY]: {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        listKey,
        count: nextCount,
        duplicateCount: nextDuplicateCount,
        foundCount: nextFoundCount,
        updatedAt: Date.now(),
      },
    });
  } catch (error) {
    console.warn("Failed to persist import activity:", error);
  }
}

// --- Function to reset ALL import-related state ---
function resetAllImportStates(resetIcon = true, clearCompletionFlags = true) {
  console.log("Resetting ALL import states. Reset icon:", resetIcon);
  clearAllPendingResponseWatchdogs();
  isAutoImporting = false;
  pendingImports = {};
  autoImportTabIds.clear();
  firstAutoImportTabId = null;
  expectedImportsCount = 0;
  currentImportState.isActive = false;
  currentImportState.isPaused = false;
  currentImportState.pausedTabId = null;
  currentImportState.pausedListKey = null;
  let clearCompletionFlagsPromise = Promise.resolve();
  if (clearCompletionFlags) {
    clearCompletionFlagsPromise = clearImportCompletionState();
  }

  // Only reset icon if explicitly requested (for error cases, not success)
  if (resetIcon) {
    for (const tabId of tabFavicons.keys()) clearTabFavicon(tabId);
    setActionIcon("default", "resetAllImportStates");
  }

  return Promise.all([
    clearCompletionFlagsPromise,
    chrome.storage.session.remove(ACTIVE_IMPORT_WORK_KEY).catch(ignoreExpectedRuntimeError),
  ]);
}

// --- Function to schedule periodic CAPTCHA resolution checks for a specific tab ---
function scheduleCaptchaCheck(tabId) {
  if (!pendingImports.hasOwnProperty(tabId)) {
    console.log(`[CAPTCHA Check] Tab ${tabId} no longer pending, aborting check.`);
    return;
  }

  const importInfo = pendingImports[tabId];
  if (!importInfo.hasCaptcha) {
    console.log(`[CAPTCHA Check] Tab ${tabId} no longer has CAPTCHA flag, aborting check.`);
    return;
  }

  // Check if we've exceeded max wait time
  const waitTime = Date.now() - importInfo.captchaDetectedAt;
  if (waitTime > CAPTCHA_MAX_WAIT_TIME) {
    console.warn(
      `[CAPTCHA Check] Tab ${tabId} exceeded max wait time (${CAPTCHA_MAX_WAIT_TIME}ms). Giving up on this tab.`
    );
    handleCaptchaTimeout(tabId);
    return;
  }

  // Schedule the next check
  setTimeout(async () => {
    await checkIfCaptchaResolved(tabId);
  }, CAPTCHA_CHECK_INTERVAL);
}

// --- Function to check if CAPTCHA has been resolved on a specific tab ---
async function checkIfCaptchaResolved(tabId) {
  const logPrefix = `[CAPTCHA Resolve:T${tabId}]`;

  if (!pendingImports.hasOwnProperty(tabId)) {
    console.log(`${logPrefix} Tab no longer in pendingImports. Stopping checks.`);
    return;
  }

  const importInfo = pendingImports[tabId];
  if (!importInfo.hasCaptcha) {
    console.log(`${logPrefix} CAPTCHA flag cleared. Stopping checks.`);
    return;
  }

  console.log(`${logPrefix} Checking if CAPTCHA is resolved...`);

  try {
    // Try to extract data - if successful, CAPTCHA is resolved
    const tab = await chrome.tabs.get(tabId);
    console.log(`${logPrefix} Tab still exists. URL: ${tab.url}`);

    // Send a test extraction message to see if page is now accessible
    chrome.tabs
      .sendMessage(tabId, {
        action: "checkCaptchaStatus"
      })
      .then((response) => {
        if (response && response.captchaResolved) {
          console.log(`${logPrefix} CAPTCHA RESOLVED! Resuming extraction.`);
          handleCaptchaResolved(tabId);
        } else {
          console.log(`${logPrefix} CAPTCHA still present. Will check again.`);
          scheduleCaptchaCheck(tabId);
        }
      })
      .catch((err) => {
        console.log(`${logPrefix} Check failed (${err.message}). Retrying extraction directly.`);
        // Try extraction anyway - might work now
        attemptExtractionAfterCaptcha(tabId);
      });
  } catch (error) {
    console.error(`${logPrefix} Error during check:`, error.message);
    // Tab might be closed, remove from pending
    if (pendingImports.hasOwnProperty(tabId)) {
      handleCaptchaTimeout(tabId);
    }
  }
}

// --- Function called when CAPTCHA is resolved ---
function handleCaptchaResolved(tabId) {
  if (!pendingImports.hasOwnProperty(tabId)) return;

  const importInfo = pendingImports[tabId];
  importInfo.hasCaptcha = false;
  importInfo.awaitingCaptchaRecovery = true;
  importInfo.captchaRecoveryRetries = 0;
  delete importInfo.captchaDetectedAt;

  console.log(`[CAPTCHA Resolved] Tab ${tabId} CAPTCHA cleared. Resuming extraction.`);

  // Restore tab favicon to scraping (blue)
  setTabFaviconState(tabId, "blue");

  // Resume extraction from current page
  refreshImportActionIcon();
  chrome.scripting
    .executeScript({
      target: { tabId: tabId },
      func: removeCaptchaBannerInPage,
    })
    .catch((err) =>
      console.warn(`Error removing CAPTCHA banner on tab ${tabId}:`, err.message)
    );
  extractAndSaveDataFromTab(
    tabId,
    importInfo.resultListKey,
    importInfo.currentPage
  );
}

// --- Function to attempt extraction after potential CAPTCHA resolution ---
function attemptExtractionAfterCaptcha(tabId) {
  if (!pendingImports.hasOwnProperty(tabId)) return;

  const importInfo = pendingImports[tabId];
  console.log(`[CAPTCHA Attempt] Tab ${tabId} trying extraction at page ${importInfo.currentPage}`);

  // Try extraction - if it works, CAPTCHA was resolved
  extractAndSaveDataFromTab(
    tabId,
    importInfo.resultListKey,
    importInfo.currentPage
  );

  // Schedule next check in case this attempt fails
  setTimeout(() => {
    if (pendingImports.hasOwnProperty(tabId) && pendingImports[tabId].hasCaptcha) {
      scheduleCaptchaCheck(tabId);
    }
  }, CAPTCHA_CHECK_INTERVAL);
}

// --- Function called when CAPTCHA times out ---
function handleCaptchaTimeout(tabId) {
  if (!pendingImports.hasOwnProperty(tabId)) return;

  const resultListKey = pendingImports[tabId]?.resultListKey || null;
  console.warn(`[CAPTCHA Timeout] Tab ${tabId} failed to resolve CAPTCHA. Removing from pending.`);

  clearPendingResponseWatchdog(tabId);
  delete pendingImports[tabId];
  if (expectedImportsCount > 0) {
    expectedImportsCount--;
  }

  console.log(`[CAPTCHA Timeout] Expected remaining: ${expectedImportsCount}`);
  if (expectedImportsCount > 0) {
    refreshImportActionIcon();
  } else {
    setActionIcon("red", "handleCaptchaTimeout");
  }
  chrome.scripting
    .executeScript({
      target: { tabId: tabId },
      func: removeCaptchaBannerInPage,
    })
    .catch((err) =>
      console.warn(`Error removing CAPTCHA banner on timeout for tab ${tabId}:`, err.message)
    );

  // Check if all imports are done
  if (isAutoImporting && expectedImportsCount === 0) {
    console.warn(
      "LOG: Auto-import stopped because CAPTCHA was not resolved. Not marking as successful."
    );
    resetAllImportStates(false);
    chrome.runtime
      .sendMessage({
        action: "showImportError",
        listKey: resultListKey,
        error: "Google CAPTCHA was not resolved before timeout.",
      })
      .catch(ignoreExpectedRuntimeError);
    chrome.runtime
      .sendMessage({ action: "updateImportStatus", isImporting: false })
      .catch(ignoreExpectedRuntimeError);
  }
}

// --- Helper to finalize auto-import completion ---
async function finalizeAutoImport(resultListKey = null) {
  const cancellationVersion = importCancellationVersion;
  try {
    await setImportCompletionState(resultListKey);
  } catch (error) {
    console.warn("Failed to persist import completion state:", error);
  }
  if (isImportCancelled(cancellationVersion)) return;

  for (const tabId of autoImportTabIds) {
    setTabFaviconState(tabId, "green");
  }
  await setActionIcon("green", "finalizeAutoImport");
  if (isImportCancelled(cancellationVersion)) return;
  reinforceActionIcon("green", "finalizeAutoImport");

  const wasImporting = isAutoImporting;
  await resetAllImportStates(false, false); // Don't reset icon or completion flags.

  if (wasImporting) {
    chrome.runtime
      .sendMessage({
        action: "updateImportStatus",
        isImporting: false,
      })
      .catch(ignoreExpectedRuntimeError);
  }
}

async function completeAutoImportTab(tabId, listKey, logPrefix) {
  const cancellationVersion = importCancellationVersion;
  setTabFaviconState(tabId, "green");
  clearPendingResponseWatchdog(tabId);
  delete pendingImports[tabId];
  expectedImportsCount--;
  console.log(`${logPrefix} Expected remaining: ${expectedImportsCount}`);

  if (expectedImportsCount === 0) {
    console.log("LOG: All expected auto-imports complete. Finalizing.");
    await finalizeAutoImport(listKey);
    if (isImportCancelled(cancellationVersion)) return;
    chrome.runtime
      .sendMessage({
        action: "showImportSuccess",
        listKey,
      })
      .catch(ignoreExpectedRuntimeError);
  } else if (notifyCaptchaBlockedIfAllBlocked("completeAutoImportTab")) {
    console.log(
      `${logPrefix} Remaining imports are waiting on CAPTCHA resolution.`
    );
  } else if (expectedImportsCount < 0) {
    console.warn(
      `Expected imports count is negative (${expectedImportsCount})! Resetting state.`
    );
    resetAllImportStates();
    chrome.runtime
      .sendMessage({ action: "updateImportStatus", isImporting: false })
      .catch(ignoreExpectedRuntimeError);
  }
}

function notifyImportError(listKey, errorMessage) {
  chrome.runtime
    .sendMessage({
      action: "showImportError",
      listKey,
      error: errorMessage,
    })
    .catch(ignoreExpectedRuntimeError);
}

function finishPendingImportFailure(tabId, logPrefix, errorMessage) {
  const info = pendingImports[tabId];
  if (!info) return;
  console.error(`${logPrefix} Import abandoned.`);
  abandonImportWork(errorMessage || "Import abandoned after an extraction failure.", info.resultListKey)
    .catch((error) => console.error("Could not persist abandoned import state:", error));
}

async function ensureContentScriptInjected(tabId, logPrefix, cancellationVersion = importCancellationVersion) {
  if (isImportCancelled(cancellationVersion)) return false;
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      action: "fastDorkPing",
    });
    if (isImportCancelled(cancellationVersion)) return false;
    if (response?.ready) {
      console.log(`${logPrefix} Content script already ready.`);
      return true;
    }
  } catch (pingError) {
    console.log(
      `${logPrefix} Content script ping failed; injecting now: ${pingError.message}`
    );
  }

  if (isImportCancelled(cancellationVersion)) return false;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: CONTENT_SCRIPT_FILES,
    });
    console.log(`${logPrefix} Content script injection successful.`);
    return true;
  } catch (firstError) {
    const firstMessage = firstError.message || "";
    const normalizedMessage = firstMessage.toLowerCase();
    const canRetry =
      normalizedMessage.includes("cannot access") ||
      normalizedMessage.includes("no tab with id");

    if (!canRetry) {
      if (normalizedMessage.includes("duplicate script")) {
        console.log(`${logPrefix} Content script was already injected.`);
        return true;
      }
      console.error(`${logPrefix} Content script injection failed: ${firstMessage}`);
      return false;
    }

    console.warn(
      `${logPrefix} Initial injection failed (${firstMessage}). Retrying after 200ms...`
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (isImportCancelled(cancellationVersion)) return false;

    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: CONTENT_SCRIPT_FILES,
      });
      console.log(`${logPrefix} Content script injection successful on retry.`);
      return true;
    } catch (secondError) {
      console.error(
        `${logPrefix} Content script injection failed on retry: ${secondError.message}`
      );
      return false;
    }
  }
}

function isTrustedExtensionPageSender(sender = {}) {
  const extensionUrl = chrome.runtime.getURL("");
  return (
    (!sender?.id || sender.id === chrome.runtime.id) &&
    !sender?.tab &&
    typeof sender?.url === "string" &&
    sender.url.startsWith(extensionUrl)
  );
}

function requireLocalMutationSender(message, sender, sendResponse, pages = ["FastDork.html"]) {
  const trusted = sender?.id === chrome.runtime.id && typeof sender.url === "string" && pages.some((page) => {
    const expected = chrome.runtime.getURL(page);
    return page === "siteconfig.html"
      ? sender.url.split(/[?#]/)[0] === expected
      : sender.url === expected;
  });
  if (trusted) return true;
  rejectUntrustedMessage(message?.action, sender, sendResponse, "FastDork local data editor");
  return false;
}

function isTrustedContentScriptSender(sender = {}) {
  const senderUrl = sender?.url || sender?.tab?.url || "";
  return (
    (!sender?.id || sender.id === chrome.runtime.id) &&
    typeof sender?.tab?.id === "number" &&
    /^https?:\/\//i.test(senderUrl)
  );
}

function rejectUntrustedMessage(action, sender, sendResponse, expectedSource) {
  const senderDescription =
    sender?.url || sender?.tab?.url || sender?.id || "unknown sender";
  console.warn(
    `[security] Rejected ${action || "unknown message"} from ${senderDescription}; expected ${expectedSource}.`
  );
  sendResponse({
    success: false,
    error: `Rejected untrusted ${action || "message"} sender.`,
  });
}

function requireExtensionPageSender(message, sender, sendResponse) {
  if (isTrustedExtensionPageSender(sender)) return true;
  rejectUntrustedMessage(
    message?.action || message?.type,
    sender,
    sendResponse,
    "FastDork extension page"
  );
  return false;
}

function requireContentScriptSenderForTab(message, sender, sendResponse) {
  if (!isTrustedContentScriptSender(sender)) {
    rejectUntrustedMessage(
      message?.action || message?.type,
      sender,
      sendResponse,
      "FastDork content script"
    );
    return false;
  }

  const messageTabId = Number(message?.tabId ?? sender.tab.id);
  if (!Number.isFinite(messageTabId) || messageTabId !== sender.tab.id) {
    console.warn(
      `[security] Rejected ${
        message?.action || message?.type
      }: message tabId=${message?.tabId} does not match sender tabId=${sender.tab.id}.`
    );
    sendResponse({
      success: false,
      error: "Rejected message with mismatched tab ID.",
    });
    return false;
  }

  return true;
}

// --- Main Message Listener ---
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Messages may contain entire backups, list contents or private preferences.
  if (!message) {
    console.warn("Background received null/undefined message");
    sendResponse({ success: false, error: "Invalid message received" });
    return false;
  }

  if (message.action === "validateBackup") {
    if (!requireLocalMutationSender(message, sender, sendResponse)) return false;
    try {
      readBackup(message.text, message.mode, { listsOnlyExport: message.mode === "lists" });
      sendResponse({ success: true });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
    return false;
  }
  if (message.action === "previewBackup" || message.action === "restoreBackup") {
    if (!requireLocalMutationSender(message, sender, sendResponse, ["restore.html"])) return false;
    serializeDataMutation(() => restoreBackupInQueue(message))
      .then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  if (message.action === "getViewData" || message.action === "updateViewData") {
    if (!requireLocalMutationSender(message, sender, sendResponse)) return false;
    viewDataRequest(message)
      .then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, code: error.code, error: error.message }));
    return true;
  }
  if (["getListSnapshot", "createList", "saveListSnapshot", "deleteList", "renameList", "duplicateList",
       "setFavorite", "undoDelete", "forgetDelete", "mutateSiteConfiguration"].includes(message.action)) {
    const pages = message.action === "mutateSiteConfiguration"
      ? ["FastDork.html", "siteconfig.html"] : ["FastDork.html"];
    if (!requireLocalMutationSender(message, sender, sendResponse, pages)) return false;
    Promise.resolve().then(() => message.action === "mutateSiteConfiguration"
      ? mutateSiteConfiguration(message) : mutateList(message))
      .then((result) => sendResponse({ success: true, ...result }))
      .catch((error) => sendResponse({ success: false, code: error.code || "STORAGE_ERROR", error: error.message || "Could not update local data." }));
    return true;
  } else if (message.action === "resetDefaultLists") {
    if (!requireLocalMutationSender(message, sender, sendResponse)) return false;
    console.log("Background: Received request to reset defaults.");
    resetDefaults(message.expectedResetRevision)
      .then((result) => {
        console.log("Background: Defaults reset successfully.");
        sendResponse(result);
      })
      .catch((error) => {
        console.error("Background: Reset failed:", error);
        sendResponse({
          success: false,
          error: error.message || "Unknown error during reset.",
        });
    });
    return true;
  } else if (message.action === "executeDorksWithDelay") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    console.log("Background: Received request to execute dorks with delay.");
    if (isAutoImporting || currentImportState.isActive) {
      console.warn(
        "Background: Ignoring executeDorksWithDelay because an import is already active."
      );
      sendResponse({
        success: false,
        error: "An import is already running.",
      });
      return false;
    }
    const destination = message.options?.autoImport ? { listKey: message.options.resultListKey } : null;
    if (destination) validatingImportDestinations.add(destination);
    executeDorksInBackground(message.options)
      .then((result) => {
        if (result.cancelled) {
          sendResponse({ success: false, cancelled: true, error: result.error || "Import cancelled." });
          return;
        }
        console.log(
          "Background: executeDorksInBackground completed successfully."
        );
        sendResponse({
          success: true,
          message:
            `Opened ${result.openedCount} tabs.` +
            (result.skippedCount > 0 ? ` Skipped ${result.skippedCount}.` : ""),
        });
      })
      .catch((error) => {
        console.error("Background: executeDorksInBackground failed:", error);
        sendResponse({
          success: false,
          error: error.message || "Unknown execution error",
        });
      }).finally(() => { if (destination) validatingImportDestinations.delete(destination); });
    return true;
  } else if (
    message.type === "CAPTCHA_DETECTED" &&
    sender.tab &&
    sender.tab.id
  ) {
    if (!requireContentScriptSenderForTab(message, sender, sendResponse)) {
      return false;
    }
    const tabId = sender.tab.id;

    markCaptchaDetectedForTab(tabId, "content script CAPTCHA_DETECTED");
    return false;
  } else if (message.action === "extractedPageData") {
    if (!requireContentScriptSenderForTab(message, sender, sendResponse)) {
      return false;
    }
    if (!pendingImports[message.tabId] || message.importId !== pendingImports[message.tabId].importId) {
      sendResponse({ success: false, code: "STALE_IMPORT", error: "This import is no longer active. Its results were discarded." });
      return false;
    }
    const cancellationVersion = importCancellationVersion;
    (async () => {
    const receivedTabId = message.tabId;
    let { page, dataResult, paginationSuccess, pageUrl, terminalReason } = message;

    console.log(
      `[BG extractedPageData Handler] Received message for tabId: ${receivedTabId}, page: ${page}, reported success: ${paginationSuccess}${
        terminalReason ? `, terminal reason: ${terminalReason}` : ""
      }`
    );

    if (receivedTabId && pendingImports.hasOwnProperty(receivedTabId)) {
      clearPendingResponseWatchdog(receivedTabId);
      const importInfo = pendingImports[receivedTabId];

      // If this tab has CAPTCHA and data extraction succeeded, mark CAPTCHA as resolved
      if (importInfo.hasCaptcha && dataResult && (Array.isArray(dataResult) ? dataResult.length > 0 : dataResult.trim().length > 0)) {
          console.log(`[BG extractedPageData] Tab ${receivedTabId} successfully extracted data - CAPTCHA appears resolved!`);
          importInfo.hasCaptcha = false;
          importInfo.awaitingCaptchaRecovery = false;
          importInfo.captchaRecoveryRetries = 0;
          delete importInfo.captchaDetectedAt;
          refreshImportActionIcon();
          chrome.scripting
            .executeScript({
              target: { tabId: receivedTabId },
              func: removeCaptchaBannerInPage,
            })
            .catch((err) =>
              console.warn(
                `Error removing CAPTCHA banner on resolved tab ${receivedTabId}:`,
                err.message
              )
            );

          // Restore tab favicon to scraping (blue)
          setTabFaviconState(receivedTabId, "blue");
      }

      const currentListKey = importInfo.resultListKey;
      console.log(
        `[BG extractedPageData:P${page}] Processing data for Tab ID: ${receivedTabId}. Reported Success: ${paginationSuccess}. Is Auto: ${isAutoImporting}${
          terminalReason ? `. Terminal reason: ${terminalReason}` : ""
        }`
      );
      importInfo.awaitingCaptchaRecovery = false;
      importInfo.captchaRecoveryRetries = 0;
      importInfo.watchdogRetries = 0;
      refreshImportActionIcon();

      const foundItemCount = getUniqueImportedItemCount(dataResult);
      let savedItemCount;
      try {
        savedItemCount = await saveImportedDataToList(
          currentListKey,
          dataResult,
          cancellationVersion
        );
      } catch (error) {
        sendResponse({ success: false, error: error.message || "Could not save imported data." });
        return;
      }
      if (isImportCancelled(cancellationVersion) || pendingImports[receivedTabId] !== importInfo) {
        sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
        return;
      }
      const alreadyImportedCount = Math.max(0, foundItemCount - savedItemCount);
      if (foundItemCount > 0) {
        await serializeDataMutation(() => {
          if (isImportCancelled(cancellationVersion)) return;
          return recordImportActivity(currentListKey, {
            count: savedItemCount,
            duplicateCount: alreadyImportedCount,
            foundCount: foundItemCount,
          });
        });
        if (isImportCancelled(cancellationVersion) || pendingImports[receivedTabId] !== importInfo) {
          sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
          return;
        }
        chrome.runtime
          .sendMessage({
            action: "importPageSaved",
            listKey: currentListKey,
            count: savedItemCount,
            duplicateCount: alreadyImportedCount,
            foundCount: foundItemCount,
          })
          .catch((err) => {
            /* ignore connection errors */
          });
      }

      if (isTabPartOfAutoImport(receivedTabId)) {
        let currentResultsSet = new Set();
        if (Array.isArray(dataResult)) {
          dataResult.forEach((item) =>
            currentResultsSet.add(String(item).trim())
          );
        } else if (typeof dataResult === "string") {
          dataResult.split("\n").forEach((item) => {
            const trimmed = item.trim();
            if (trimmed) currentResultsSet.add(trimmed);
          });
        }

        const previousResultsSet = importInfo.previousResultsSet;
        const previousPageUrl = importInfo.previousPageUrl;
        const currentPageIdentity = getPaginationPageIdentity(pageUrl);
        const visitedPageIdentities =
          importInfo.visitedPageIdentities instanceof Set
            ? importInfo.visitedPageIdentities
            : new Set();
        const currentGoogleStart = getGoogleSearchStartOffset(pageUrl);
        const previousGoogleStart =
          typeof importInfo.previousGoogleStartOffset === "number"
            ? importInfo.previousGoogleStartOffset
            : null;

        if (
          paginationSuccess &&
          currentPageIdentity &&
          visitedPageIdentities.has(currentPageIdentity)
        ) {
          console.warn(
            `[BG extractedPageData:P${page}] Pagination page identity was already visited. Stopping to avoid a loop. Identity: ${currentPageIdentity}`
          );
          paginationSuccess = false;
        }

        if (
          paginationSuccess &&
          page > 1 &&
          currentGoogleStart !== null &&
          previousGoogleStart !== null &&
          currentGoogleStart <= previousGoogleStart
        ) {
          console.warn(
            `[BG extractedPageData:P${page}] Google pagination did not advance (previous start=${previousGoogleStart}, current start=${currentGoogleStart}). Stopping this tab.`
          );
          paginationSuccess = false;
        }

        if (page > 1 && previousResultsSet && paginationSuccess) {
          if (currentResultsSet.size === previousResultsSet.size) {
            let allMatch = true;
            for (const item of currentResultsSet) {
              if (!previousResultsSet.has(item)) {
                allMatch = false;
                break;
              }
            }
            if (allMatch) {
              const samePageUrl =
                typeof pageUrl === "string" &&
                typeof previousPageUrl === "string" &&
                pageUrl === previousPageUrl;
              if (samePageUrl) {
                console.warn(
                  `[BG extractedPageData:P${page}] **Duplicate results on the same URL detected!** Stopping to avoid a pagination loop. URL: ${pageUrl}`
                );
                paginationSuccess = false;
              } else {
                console.warn(
                  `[BG extractedPageData:P${page}] Duplicate results detected, but page URL changed. Continuing pagination.`
                );
              }
            }
          }
        }
        if (paginationSuccess && page > 1 && savedItemCount === 0) {
          console.warn(
            `[BG extractedPageData:P${page}] No new unique items saved, but next page is available. Continuing pagination.`
          );
        }
        if (currentPageIdentity) {
          visitedPageIdentities.add(currentPageIdentity);
          importInfo.visitedPageIdentities = visitedPageIdentities;
        }
        if (currentGoogleStart !== null) {
          importInfo.previousGoogleStartOffset = currentGoogleStart;
        }
        importInfo.previousResultsSet = currentResultsSet;
        importInfo.previousPageUrl = typeof pageUrl === "string" ? pageUrl : null;
      }

      if (isTabPartOfAutoImport(receivedTabId) && paginationSuccess) {
        // Don't schedule next page if this tab has CAPTCHA
        if (importInfo.hasCaptcha) {
          console.log(
            `[BG extractedPageData:P${page}] Tab ${receivedTabId} has CAPTCHA. Not scheduling next page (will retry after CAPTCHA resolved).`
          );
        } else {
          const navigationResponse = await chrome.tabs
            .sendMessage(receivedTabId, { action: "navigateNext" })
            .catch((error) => ({
              success: false,
              error: error.message || "Could not trigger pagination.",
            }));
          if (isImportCancelled(cancellationVersion) || pendingImports[receivedTabId] !== importInfo) {
            sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
            return;
          }

          if (!navigationResponse?.success) {
            const error = "Navigation failed. Import stopped. Previously saved items were kept.";
            await abandonImportWork(error, currentListKey);
            sendResponse({ success: false, error });
            return;
          }

          const currentGoogleStart = getGoogleSearchStartOffset(pageUrl);
          const nextGoogleStart = getGoogleSearchStartOffset(
            navigationResponse.nextUrl
          );
          if (
            currentGoogleStart !== null &&
            nextGoogleStart !== null &&
            nextGoogleStart <= currentGoogleStart
          ) {
            console.warn(
              `[BG extractedPageData:P${page}] Next Google URL does not move forward (current start=${currentGoogleStart}, next start=${nextGoogleStart}). Completing tab. Next URL: ${navigationResponse.nextUrl}`
            );
            await completeAutoImportTab(
              receivedTabId,
              currentListKey,
              `[BG extractedPageData:P${page}] Tab ${receivedTabId} complete after non-forward Google pagination.`
            );
            sendResponse({ success: true });
            return;
          }

          importInfo.currentPage++;
          const nextPage = importInfo.currentPage;
          console.log(
            `[BG extractedPageData:P${page}] Scheduling extract for page ${nextPage}`
          );
          scheduleExtractionAfterPagination(
            receivedTabId,
            currentListKey,
            nextPage,
            pageUrl,
            navigationResponse.nextUrl
          );
        }
      } else {
        const completionReason = !isTabPartOfAutoImport(receivedTabId)
          ? `Manual page import finished for page ${page}.`
          : `Auto-import complete (page ${page}, pagination failed or end detected).`;
        console.log(
          `[BG extractedPageData:P${page}] Import finished for Tab ${receivedTabId}. Reason: ${completionReason}`
        );

        if (isTabPartOfAutoImport(receivedTabId)) {
          await completeAutoImportTab(
            receivedTabId,
            currentListKey,
            `DEBUG extractedPageData: Tab ${receivedTabId} finished SUCCESS/END.`
          );
        } else if (pendingImports.hasOwnProperty(receivedTabId)) {
          if (paginationSuccess && !importInfo.hasCaptcha) {
            const navigationResponse = await chrome.tabs
              .sendMessage(receivedTabId, { action: "navigateNext" })
              .catch((error) => ({
                success: false,
                error: error.message || "Could not trigger manual pagination.",
              }));
            if (isImportCancelled(cancellationVersion) || pendingImports[receivedTabId] !== importInfo) {
              sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
              return;
            }

            if (navigationResponse?.success) {
              console.log(
                `[BG extractedPageData:P${page} Manual] Moved tab ${receivedTabId} to next page after import. Next URL: ${
                  navigationResponse.nextUrl || "(unknown)"
                }`
              );
            } else {
              const error = "Navigation failed. Import stopped. Previously saved items were kept.";
              await abandonImportWork(error, currentListKey);
              sendResponse({ success: false, error });
              return;
            }
          }

          setTabFaviconState(receivedTabId, "green");
          clearPendingResponseWatchdog(receivedTabId);
          delete pendingImports[receivedTabId];
          console.log(
            `[BG extractedPageData (Manual)] Removed Tab ID: ${receivedTabId} from pending list.`
          );
          try {
            await chrome.storage.session.set({
              [MANUAL_IMPORT_JUST_FINISHED_KEY]: true,
              [LAST_MANUAL_IMPORT_LIST_KEY]: currentListKey,
            });
            if (!isAutoImporting && Object.keys(pendingImports).length === 0) {
              await chrome.storage.session.remove(ACTIVE_IMPORT_WORK_KEY);
            }
            if (isImportCancelled(cancellationVersion)) {
              sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
              return;
            }
            chrome.runtime
              .sendMessage({
                action: "manualImportSaved",
                listKey: currentListKey,
                count: savedItemCount,
                duplicateCount: alreadyImportedCount,
                foundCount: foundItemCount,
              })
              .catch(ignoreExpectedRuntimeError);
          } catch (e) {
            console.warn(
              `[BG extractedPageData (Manual)] Failed to persist manual completion state for tab ${receivedTabId}:`,
              e
            );
          }
        }
      }
    } else {
      console.log(
        `[BG extractedPageData] Received data for unknown or already finished Tab ID: ${receivedTabId}. Ignoring.`
      );
    }
    if (isImportCancelled(cancellationVersion)) {
      sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
      return;
    }
    sendResponse({ success: true });
    })().catch((error) => {
      console.error("[BG extractedPageData Handler] Unhandled error:", error);
      sendResponse({
        success: false,
        error: error.message || "Unknown extractedPageData error",
      });
    });
    return true;
  } else if (message.action === "extractionFailed") {
    if (!requireContentScriptSenderForTab(message, sender, sendResponse)) {
      return false;
    }
    if (!pendingImports[message.tabId] || message.importId !== pendingImports[message.tabId].importId) {
      sendResponse({ success: false, code: "STALE_IMPORT", error: "This import is no longer active." });
      return false;
    }
    const { tabId, page, error } = message;
    clearPendingResponseWatchdog(tabId);
    console.error(
      `[BG extractionFailed:P${page}] Content script reported error for Tab ID ${tabId}: ${error}`
    );

    // Always notify popup of the error
    if (pendingImports.hasOwnProperty(tabId)) {
      chrome.runtime
        .sendMessage({
          action: "showImportError",
          listKey: pendingImports[tabId].resultListKey,
          error: `Import failed on page ${page}: ${error}`,
        })
        .catch(ignoreExpectedRuntimeError);
    } else {
      /* Send generic error */
    }

    // Handle state update ONLY if it was part of the *active* auto-import process
    if (isTabPartOfAutoImport(tabId)) {
      // Don't remove tab if it has CAPTCHA - it will retry automatically
      const importInfo = pendingImports[tabId];
      if (importInfo && importInfo.hasCaptcha) {
        console.log(
          `[BG extractionFailed] Failure for tab ${tabId} but has CAPTCHA flag. Tab remains in pendingImports for automatic retry.`
        );
        scheduleCaptchaCheck(tabId);
      } else if (importInfo && importInfo.awaitingCaptchaRecovery) {
        importInfo.captchaRecoveryRetries =
          (importInfo.captchaRecoveryRetries || 0) + 1;

        if (importInfo.captchaRecoveryRetries <= CAPTCHA_RECOVERY_MAX_RETRIES) {
          const retryDelay = 1500 * importInfo.captchaRecoveryRetries;
          console.warn(
            `[BG extractionFailed] Tab ${tabId} failed right after CAPTCHA resolution. Retry ${importInfo.captchaRecoveryRetries}/${CAPTCHA_RECOVERY_MAX_RETRIES} in ${retryDelay}ms.`
          );
          setTimeout(() => {
            if (pendingImports.hasOwnProperty(tabId)) {
              const info = pendingImports[tabId];
              extractAndSaveDataFromTab(
                tabId,
                info.resultListKey,
                info.currentPage || page || 1
              );
            }
          }, retryDelay);
          sendResponse({ success: true, retryScheduled: true });
          return false;
        }

        console.warn(
          `[BG extractionFailed] Tab ${tabId} exceeded post-CAPTCHA retries. Marking as failed.`
        );
        importInfo.awaitingCaptchaRecovery = false;
        finishPendingImportFailure(
          tabId,
          `[BG extractionFailed:P${page} T:${tabId}]`,
          null
        );
      } else {
        finishPendingImportFailure(
          tabId,
          `[BG extractionFailed:P${page} T:${tabId}]`,
          null
        );
      }
    } else {
      finishPendingImportFailure(tabId, `[BG extractionFailed:P${page} T:${tabId}]`,
        `Import abandoned on page ${page}: ${error}`);
    }

    sendResponse({ success: true });
    return false;
  } else if (message.action === "stopAutoImport") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    console.log("[BG stopAutoImport] Received stop request.");
    const previouslyImporting = isAutoImporting;
    importCancellationVersion++;
    resetAllImportStates();
    clearAbandonedImportState().catch(ignoreExpectedRuntimeError);
    console.log("[BG stopAutoImport] State reset.");
    if (previouslyImporting) {
      console.log(
        "[BG stopAutoImport] Sending updateImportStatus(false) to popup."
      );
      chrome.runtime
        .sendMessage({ action: "updateImportStatus", isImporting: false })
        .catch((e) =>
          console.warn(
            "[BG SendMsg Error] Could not send updateImportStatus on stop:",
            e.message
          )
        );
    }
    sendResponse({ success: true, message: "Auto-import stopped." });
    return false;
  } else if (message.type === "RESUME_IMPORT") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    console.log("[BG RESUME_IMPORT] Received resume request.");
    if (!isAutoImporting) {
      sendResponse({
        success: false,
        error: "No active auto-import to resume.",
      });
      return false;
    }

    const pausedEntries = Object.entries(pendingImports).filter(
      ([, importInfo]) => importInfo && importInfo.hasCaptcha
    );

    if (pausedEntries.length === 0) {
      console.log("[BG RESUME_IMPORT] No CAPTCHA-paused tabs found.");
      chrome.runtime
        .sendMessage({ action: "updateImportStatus", isImporting: isAutoImporting, isPaused: false })
        .catch(ignoreExpectedRuntimeError);
      sendResponse({ success: true, resumedTabs: 0 });
      return false;
    }

    for (const [tabIdStr, importInfo] of pausedEntries) {
      const tabId = Number(tabIdStr);
      importInfo.hasCaptcha = false;
      delete importInfo.captchaDetectedAt;
      extractAndSaveDataFromTab(tabId, importInfo.resultListKey, importInfo.currentPage || 1);
    }

    chrome.runtime
      .sendMessage({ type: "IMPORT_RESUMING" })
      .catch(ignoreExpectedRuntimeError);
    chrome.runtime
      .sendMessage({ action: "updateImportStatus", isImporting: true, isPaused: false })
      .catch(ignoreExpectedRuntimeError);
    sendResponse({ success: true, resumedTabs: pausedEntries.length });
    return false;
  } else if (message.action === "requestManualImport") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    const cancellationVersion = importCancellationVersion;
    const destination = { listKey: message.resultListKey };
    validatingImportDestinations.add(destination);
    (async () => {
      const requestedTabId = Number(message.tabId);
      const { resultListKey } = message;
      console.log(
        `[BG requestManualImport] Received request for Tab ID: ${message.tabId}, List: ${resultListKey}`
      );

      if (
        !Number.isInteger(requestedTabId) ||
        requestedTabId <= 0 ||
        !resultListKey ||
        resultListKey === "0"
      ) {
        console.error("[BG requestManualImport] Invalid options received.");
        sendResponse({
          success: false,
          error: "Missing tab ID or result list key.",
        });
        return;
      }

      await startupStateReady;
      if (isImportCancelled(cancellationVersion)) throw createImportCancelledError();
      await clearAbandonedImportState();
      if (isImportCancelled(cancellationVersion)) throw createImportCancelledError();
      const tab = await chrome.tabs.get(requestedTabId);
      if (isImportCancelled(cancellationVersion)) {
        sendResponse({ success: false, cancelled: true, error: "Import cancelled." });
        return;
      }
      if (!normalizeSafeHttpUrl(tab.url || "")) {
        sendResponse({
          success: false,
          error: "Manual import is only allowed on HTTP(S) pages.",
        });
        return;
      }

      if (pendingImports.hasOwnProperty(requestedTabId)) {
        console.warn(
          `[BG requestManualImport] Tab ID: ${requestedTabId} is already processing an import. Ignoring manual request.`
        );
        sendResponse({
          success: false,
          error: "Tab is already processing an import.",
        });
        return;
      }

      pendingImports[requestedTabId] = {
        importId: newDataToken(),
        resultListKey: resultListKey,
        currentPage: 1,
        previousResultsSet: null,
        isAutoImport: false,
      };
      await chrome.storage.session.set({ [ACTIVE_IMPORT_WORK_KEY]: { listKey: resultListKey } });
      if (isImportCancelled(cancellationVersion)) throw createImportCancelledError();
      console.log(
        `Registered Tab ID ${requestedTabId} for MANUAL import into ${resultListKey}.`
      );

      extractAndSaveDataFromTab(requestedTabId, resultListKey, 1);

      sendResponse({
        success: true,
        message: "Manual import process initiated.",
      });
    })().catch((error) => {
      console.error("[BG requestManualImport] Failed:", error);
      sendResponse({
        success: false,
        cancelled: error.name === "AbortError",
        error: error.message || "Manual import failed.",
      });
    }).finally(() => validatingImportDestinations.delete(destination));
    return true;
  } else if (message.action === "configChanged") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    console.log("Background received configChanged message.");
    sendResponse({ success: true });
    return false;
  } else if (message.action === "consumeLastImportActivity") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    serializeDataMutation(async () => {
      const data = await chrome.storage.session.get(LAST_IMPORT_ACTIVITY_KEY);
      const activity = data[LAST_IMPORT_ACTIVITY_KEY] || null;
      if (activity) await chrome.storage.session.remove(LAST_IMPORT_ACTIVITY_KEY);
      return activity;
    }).then(activity => sendResponse({ success: true, activity }))
      .catch(error => sendResponse({
        success: false,
        error: error.message || "Could not consume import activity.",
      }));
    return true;
  } else if (message.action === "popupOpened") {
    if (!requireExtensionPageSender(message, sender, sendResponse)) return false;
    console.log(">>> Background: 'popupOpened' message received.");
    (async () => {
      try {
        if (isAutoImporting) {
          console.log(">>> Background [popupOpened]: Import active. Refreshing scrape icon state.");
          refreshImportActionIcon();
        } else {
          await clearImportCompletionState();
          if (!isAutoImporting) {
            await setActionIcon(message.preserveCompletionIcon ? "green" : "default", "popupOpened");
          }
        }

        const captchaInfo = isAutoImportBlockedByCaptcha()
          ? getPendingCaptchaInfo()
          : null;
        let statusPayload = {
          action: "updateImportStatus",
          isImporting: isAutoImporting,
          isPaused: Boolean(captchaInfo),
          pausedTabId: captchaInfo?.tabId || null,
          captchaReason: captchaInfo?.reason || null,
          activeListKey: captchaInfo?.listKey || null,
        };
        if (isAutoImporting) {
          console.log(">>> Background [popupOpened]: Auto-import is ACTIVE.");
          const sessionData = await chrome.storage.session.get(
            LAST_AUTO_IMPORT_LIST_KEY
          );
          statusPayload.activeListKey =
            statusPayload.activeListKey || sessionData[LAST_AUTO_IMPORT_LIST_KEY];
        } else {
          console.log(">>> Background [popupOpened]: Auto-import is INACTIVE.");
        }
        console.log(
          `>>> Background [popupOpened]: Sending state:`,
          statusPayload
        );
        chrome.runtime.sendMessage(statusPayload).catch((err) => {
          /* ignore */
        });
        sendResponse({ success: true });
      } catch (error) {
        console.error(
          ">>> Background [popupOpened]: Error processing popup open:",
          error
        );
        sendResponse({
          success: false,
          error: error.message || "Unknown popupOpened error",
        });
      }
    })();
    return true;
  } else if (message.action === "getImportState") {
    if (!requireLocalMutationSender(message, sender, sendResponse)) return false;
    (async () => {
    await startupStateReady;
    console.log("[BG getImportState] Received request.");
    let currentActiveListKey = null;
    const captchaInfo = isAutoImportBlockedByCaptcha()
      ? getPendingCaptchaInfo()
      : null;
    if (isAutoImporting) {
      try {
        const sessionData = await chrome.storage.session.get(
          LAST_AUTO_IMPORT_LIST_KEY
        );
        currentActiveListKey = sessionData[LAST_AUTO_IMPORT_LIST_KEY];
      } catch (e) {
        console.warn("Error getting session list key for getImportState", e);
      }
    }
    sendResponse({
      abandonedImport,
      isImporting: isAutoImporting,
      isPaused: Boolean(captchaInfo),
      pausedTabId: captchaInfo?.tabId || null,
      captchaReason: captchaInfo?.reason || null,
      activeListKey: captchaInfo?.listKey || currentActiveListKey,
    });
    })().catch((error) => {
      console.error("[BG getImportState] Failed:", error);
      sendResponse({
        success: false,
        error: error.message || "Unknown getImportState error",
      });
    });
    return true;
  } else {
    console.warn(
      "Background: Received unknown message action/type:",
      message.action || message.type
    );
    sendResponse({
      success: false,
      error: `Unknown action/type: ${message.action || message.type}`,
    });
    return false;
  }
});

async function executeDorksInBackground(options) {
  const cancellationVersion = importCancellationVersion;
  console.log("Executing dorks in background with options:", options);
  const { target, listKey, mode, engineKey, delay, autoImport, resultListKey } =
    options;
  const effectiveDelay =
    typeof delay === "number" && delay >= 0 ? delay : DEFAULT_DELAY;
  let openedCount = 0,
    skippedCount = 0;
  const cancelledResult = () => ({ openedCount, skippedCount, cancelled: true });
  const willAutoImport = autoImport && resultListKey && resultListKey !== "0";

  await startupStateReady;
  if (isImportCancelled(cancellationVersion)) return cancelledResult();
  await resetAllImportStates(!willAutoImport);
  if (isImportCancelled(cancellationVersion)) return cancelledResult();
  await clearAbandonedImportState();
  if (isImportCancelled(cancellationVersion)) return cancelledResult();

  if (willAutoImport) {
    currentImportState.isActive = true;
    isAutoImporting = true;
    try {
      await chrome.storage.session.set({
        [LAST_AUTO_IMPORT_LIST_KEY]: resultListKey,
        [ACTIVE_IMPORT_WORK_KEY]: { listKey: resultListKey },
      });
      console.log(`LOG: Stored last auto-import list key: ${resultListKey}`);
    } catch (sessionSetError) {
      console.warn(
        "LOG: Failed to set last auto-import list key in session storage:",
        sessionSetError
      );
    }
    if (isImportCancelled(cancellationVersion)) return cancelledResult();
    try {
      await setActionIcon("blue", "executeDorksInBackground");
      console.log("LOG: setIcon (BLUE) promise resolved.");
    } catch (iconError) {
      console.warn("Failed to set blue icon:", iconError);
    }
    if (isImportCancelled(cancellationVersion)) return cancelledResult();
  }

  if (autoImport && (!resultListKey || resultListKey === "0")) {
    throw new Error("Auto-Import requires a valid Result List.");
  }

  try {
    const configData = await getStorageData([
      STORAGE_KEYS.USER_SELECTORS,
      STORAGE_KEYS.DEFAULT_SELECTORS,
    ]);
    if (isImportCancelled(cancellationVersion)) return cancelledResult();
    const userConfigs = configData[STORAGE_KEYS.USER_SELECTORS] || {};
    const defaultConfigs = configData[STORAGE_KEYS.DEFAULT_SELECTORS] || {};
    const siteConfig = userConfigs[engineKey] || defaultConfigs[engineKey];

    if (!siteConfig || !siteConfig.baseUrl) {
      throw new Error(
        `Search engine configuration not found or invalid for key: ${engineKey}`
      );
    }
    const baseUrl = siteConfig.baseUrl;
    const defaultParams = siteConfig.defaultParams || "";

    const listData = await getStorageData(listKey);
    if (isImportCancelled(cancellationVersion)) return cancelledResult();
    if (!listData || !Array.isArray(listData[listKey])) {
      throw new Error(`Dork list not found or invalid for key: ${listKey}`);
    }
    const items = listData[listKey].filter(Boolean);

    if (items.length === 0) {
      const reason = "Import abandoned: the selected list is empty.";
      await abandonImportWork(reason, resultListKey || null);
      return { ...cancelledResult(), error: reason };
    }

    let calculatedExpectedCount = 0;
    if (willAutoImport) {
      calculatedExpectedCount = items.filter((item) => {
        let finalQuery = "";
        const trimmedItem = item.trim();
        if (mode === 1) {
          if (target.includes("$target") || target.includes("$t")) return true;
          else return false;
        } else {
          if (trimmedItem.includes("$target") || trimmedItem.includes("$t"))
            return true;
          else return false;
        }
      }).length;
    }
    if (willAutoImport && calculatedExpectedCount !== items.length) {
      const reason = "Import abandoned: the list contains entries without the required placeholder.";
      await abandonImportWork(reason, resultListKey);
      return { ...cancelledResult(), error: reason };
    }
    expectedImportsCount = calculatedExpectedCount;
    console.log(`Calculated expectedImportsCount: ${expectedImportsCount}`);

    console.log(
      `Processing ${items.length} items with delay ${effectiveDelay}ms.`
    );
    for (const item of items) {
      if (isImportCancelled(cancellationVersion)) return cancelledResult();
      let finalQuery = "";
      const trimmedItem = item.trim();
      let shouldSkip = false;

      if (mode === 1) {
        if (target.includes("$target"))
          finalQuery = target.replace(/\$target/g, trimmedItem);
        else if (target.includes("$t"))
          finalQuery = target.replace(/\$t/g, trimmedItem);
        else {
          shouldSkip = true;
          console.warn(
            `Skipping item (Mode 1): Placeholder missing in target.`
          );
        }
      } else {
        if (trimmedItem.includes("$target"))
          finalQuery = trimmedItem.replace(/\$target/g, target);
        else if (trimmedItem.includes("$t"))
          finalQuery = trimmedItem.replace(/\$t/g, target);
        else {
          shouldSkip = true;
          console.warn(
            `Skipping item (Mode 0): Placeholder missing in list item.`
          );
        }
      }

      if (!finalQuery && !shouldSkip) {
        shouldSkip = true;
        console.warn(`Skipping item: Final query empty.`);
      }

      if (shouldSkip) {
        skippedCount++;
        if (willAutoImport && expectedImportsCount > 0) {
          expectedImportsCount--;
          console.log(
            `DEBUG executeDorks: Decremented expected count due to skip. New count: ${expectedImportsCount}`
          );
        }
        continue;
      }

      const fullUrl = buildSafeSearchUrl(baseUrl, finalQuery, defaultParams);
      if (!fullUrl) {
        console.warn(
          `Skipping item: generated URL was invalid or unsafe for engine ${engineKey}.`
        );
        skippedCount++;
        if (willAutoImport && expectedImportsCount > 0) {
          expectedImportsCount--;
        }
        continue;
      }

      try {
        if (willAutoImport && firstAutoImportTabId === null) {
          const tempTab = await chrome.tabs.create({
            url: fullUrl,
            active: false,
          });
          openedCount++;
          if (isImportCancelled(cancellationVersion)) return cancelledResult();
          firstAutoImportTabId = tempTab.id;
          console.log(
            `Opened FIRST tab ${openedCount} [ID: ${tempTab.id}]: ${finalQuery}`
          );
          console.log(`Stored firstAutoImportTabId: ${firstAutoImportTabId}`);

          pendingImports[tempTab.id] = {
            importId: newDataToken(),
            resultListKey: resultListKey,
            currentPage: 1,
            previousResultsSet: null,
            isAutoImport: true,
            delayBetweenPages: effectiveDelay,
          };
          autoImportTabIds.add(tempTab.id);
          setTabFaviconState(tempTab.id, "default");
          refreshImportActionIcon();
          console.log(
            `Registered FIRST Tab ID ${tempTab.id} for auto-import into ${resultListKey}.`
          );
        } else if (willAutoImport) {
          if (openedCount > 0 && effectiveDelay > 0) {
            await new Promise((resolve) => setTimeout(resolve, effectiveDelay));
          }
          if (isImportCancelled(cancellationVersion)) return cancelledResult();
          const subsequentTab = await chrome.tabs.create({
            url: fullUrl,
            active: false,
          });
          openedCount++;
          if (isImportCancelled(cancellationVersion)) return cancelledResult();
          console.log(
            `Opened tab ${openedCount} [ID: ${subsequentTab.id}]: ${finalQuery}`
          );

          pendingImports[subsequentTab.id] = {
            importId: newDataToken(),
            resultListKey: resultListKey,
            currentPage: 1,
            previousResultsSet: null,
            isAutoImport: true,
            delayBetweenPages: effectiveDelay,
          };
          autoImportTabIds.add(subsequentTab.id);
          setTabFaviconState(subsequentTab.id, "default");
          refreshImportActionIcon();
          console.log(
            `Registered Tab ID ${subsequentTab.id} for auto-import into ${resultListKey}.`
          );
        } else {
          if (openedCount > 0 && effectiveDelay > 0) {
            await new Promise((resolve) => setTimeout(resolve, effectiveDelay));
          }
          if (isImportCancelled(cancellationVersion)) return cancelledResult();
          const nonAutoTab = await chrome.tabs.create({
            url: fullUrl,
            active: false,
          });
          openedCount++;
          if (isImportCancelled(cancellationVersion)) return cancelledResult();
          console.log(
            `Opened non-auto-import tab ${openedCount} [ID: ${nonAutoTab.id}]: ${finalQuery}`
          );
        }
      } catch (tabError) {
        console.error(`Error opening tab for URL ${fullUrl}:`, tabError);
        if (!isImportCancelled(cancellationVersion)) {
          await abandonImportWork(`Import abandoned: could not open a requested tab. ${tabError.message || tabError}`, resultListKey);
        }
        return { ...cancelledResult(), error: tabError.message || "Could not open a requested tab." };
      }
    }

    console.log(
      `Finished LOOPING through items. Opened: ${openedCount}, Skipped: ${skippedCount}. Final expected count: ${expectedImportsCount}`
    );

    if (willAutoImport && openedCount === 0) {
      console.log(
        "LOG: No tabs were opened for auto-import. Resetting state and icon."
      );
      const wasImporting = isAutoImporting;
      isAutoImporting = false;
      firstAutoImportTabId = null;
      if (wasImporting) {
        chrome.runtime
          .sendMessage({ action: "updateImportStatus", isImporting: false })
          .catch((err) => {
            if (!err.message.includes("Receiving end does not exist")) {
              console.warn(
                "[BG SendMsg Error] Could not send updateImportStatus (no tabs):",
                err.message
              );
            }
          });
      }
      try {
        await setActionIcon("default", "executeDorksInBackground");
      } catch (iconError) {
        console.warn("Failed to reset icon (no tabs opened):", iconError);
      }
    }

    return { openedCount, skippedCount };
  } catch (error) {
    console.error("Error in executeDorksInBackground:", error);
    if (!isImportCancelled(cancellationVersion)) await resetAllImportStates();
    throw error;
  }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (
    changeInfo.status === "complete" &&
    pendingImports.hasOwnProperty(tabId) &&
    pendingImports[tabId].isAutoImport === true &&
    pendingImports[tabId].currentPage === 1
  ) {
    const importInfo = pendingImports[tabId];
    if (tab.url && tab.url.startsWith("http")) {
      if (importInfo.status === "processing" || importInfo.status === "extracting") {
        console.log(
          `Tab ${tabId} completed initial load again while extraction is already active. Ignoring duplicate onUpdated event.`
        );
        return;
      }
      importInfo.status = "processing";
      console.log(
        `Tab ${tabId} completed initial load (${tab.url}). Triggering FIRST auto-import into list ${importInfo.resultListKey}.`
      );
      extractAndSaveDataFromTab(tabId, importInfo.resultListKey, 1);
    } else if (tab.url && !tab.url.startsWith("http")) {
      finishPendingImportFailure(tabId, "[tabs.onUpdated]", "Import stopped because the page was unavailable.");
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  autoImportTabIds.delete(tabId);
  actionIconTabStateCache.delete(tabId);
  tabFavicons.delete(tabId);
  if (!pendingImports.hasOwnProperty(tabId)) return;

  finishPendingImportFailure(tabId, "[tabs.onRemoved]", "Import stopped because a pending tab was closed.");
});

if (chrome.tabs?.onActivated) {
  chrome.tabs.onActivated.addListener((activeInfo) => {
    reapplyCurrentActionIcon(
      `tabs.onActivated:T${activeInfo.tabId}:W${activeInfo.windowId}`
    );
    setTimeout(
      () =>
        reapplyCurrentActionIcon(
          `tabs.onActivated:T${activeInfo.tabId}:reinforce`
        ),
      250
    );
  });
}

if (chrome.windows?.onFocusChanged) {
  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    reapplyCurrentActionIcon(`windows.onFocusChanged:W${windowId}`);
    setTimeout(
      () => reapplyCurrentActionIcon(`windows.onFocusChanged:W${windowId}:reinforce`),
      250
    );
  });
}

async function extractAndSaveDataFromTab(tabId, resultListKey, currentPage) {
  const cancellationVersion = importCancellationVersion;
  const importInfo = pendingImports[tabId];
  if (!importInfo) return;
  const isCancelled = () =>
    isImportCancelled(cancellationVersion) || pendingImports[tabId] !== importInfo;
  const logPrefix = `[BG extract:P${currentPage} T:${tabId}]`;
  console.log(`${logPrefix} Attempting extraction. List: ${resultListKey}`);
  setTabFaviconState(tabId, "blue");
  if (pendingImports.hasOwnProperty(tabId)) {
    pendingImports[tabId].status = "extracting";
    refreshImportActionIcon();
  }

  try {
    const tab = await chrome.tabs.get(tabId);
    if (isCancelled()) return;
    console.log(`${logPrefix} Tab URL: ${tab.url}`);
    const captchaUrlReason = await getCaptchaUrlReason(tab.url);
    if (isCancelled()) return;
    if (captchaUrlReason) {
      console.warn(
        `${logPrefix} ${captchaUrlReason} detected before extraction. Waiting for manual resolution.`
      );
      markCaptchaDetectedForTab(tabId, `${captchaUrlReason} before extraction`);
      return;
    }

    const injectionSuccess = await ensureContentScriptInjected(tabId, logPrefix, cancellationVersion);
    if (isCancelled()) return;

    if (!injectionSuccess) {
      console.error(`${logPrefix} Final injection state: FAILED.`);
      finishPendingImportFailure(
        tabId,
        logPrefix,
        `Import failed: Cannot inject script into page ${tab.url}. Page: ${currentPage}`
      );
      return;
    }

    console.log(`${logPrefix} Sending extractData message to tab.`);
    try {
      const extractResponse = await chrome.tabs.sendMessage(tabId, {
        action: "extractData",
        importId: importInfo.importId,
        currentPage: currentPage,
        originatingTabId: tabId,
      });
      if (isCancelled()) return;
      if (extractResponse?.captchaDetected) {
        markCaptchaDetectedForTab(
          tabId,
          extractResponse.reason || "content script reported CAPTCHA"
        );
        return;
      }
    } catch (err) {
      if (isCancelled()) return;
      console.error(
        `${logPrefix} Error sending message post-injection: ${err.message}`
      );
      finishPendingImportFailure(
        tabId,
        logPrefix,
        `Import failed: Could not message content script on page ${currentPage}: ${err.message}`
      );
      return;
    }
    console.log(`${logPrefix} Message sent. Waiting for response message...`);
    registerPendingResponseWatchdog(tabId, currentPage, resultListKey);
  } catch (error) {
    if (isCancelled()) return;
    console.error(
      `${logPrefix} Outer error (e.g., tab closed before check):`,
      error
    );
    finishPendingImportFailure(
      tabId,
      logPrefix,
      `Import failed before extraction could start on page ${currentPage}: ${
        error.message || error
      }`
    );
  }
}

async function saveImportedDataToList(listKey, newData, cancellationVersion = importCancellationVersion) {
  if (!listKey || listKey === "0") {
    throw dataConflict("INVALID_LIST", "A destination list is required.");
  }
  const newDataArray = getSanitizedImportedItems(newData);
  if (newDataArray.length === 0) return 0;

  return serializeDataMutation(async () => {
    try {
      if (isImportCancelled(cancellationVersion)) throw createImportCancelledError();
      const storageData = await getStorageData(listKey);
      if (isImportCancelled(cancellationVersion)) throw createImportCancelledError();
      if (!Array.isArray(storageData?.[listKey])) {
        throw dataConflict("LIST_CONFLICT", "The destination list was deleted or replaced. Import abandoned.");
      }
      // Stored entries include user-authored text. Only filter incoming data.
      const existingList = storageData[listKey];
      const existingItems = new Set(existingList);
      const additions = [...new Set(newDataArray)].filter(item => !existingItems.has(item));
      if (!additions.length) return 0;
      const updatedAtKey = getListUpdatedAtStorageKey(listKey);
      await setStorageData({
        [listKey]: existingList.concat(additions),
        [`${LIST_REVISION_PREFIX}${listKey}`]: newDataToken(),
        [updatedAtKey]: new Date().toISOString(),
      });
      return additions.length;
    } catch (error) {
      if (!isImportCancelled(cancellationVersion)) {
        // Abandon queued work before this failed write releases the mutation queue.
        await abandonImportWork(`Could not save imported data: ${error.message || error}`, listKey);
      }
      throw error;
    }
  });
}

function mergeMissingSiteConfigFields(existingConfigs, sourceConfigs, fields) {
  let changed = false;
  const mergedConfigs = { ...(existingConfigs || {}) };

  Object.entries(sourceConfigs || {}).forEach(([domain, sourceConfig]) => {
    const existingConfig = mergedConfigs[domain];
    if (!existingConfig) return;

    let configChanged = false;
    const updatedConfig = { ...existingConfig };

    fields.forEach((field) => {
      const sourceValue = sourceConfig?.[field];
      if (
        typeof updatedConfig[field] === "undefined" &&
        Array.isArray(sourceValue) &&
        sourceValue.length > 0
      ) {
        updatedConfig[field] = [...sourceValue];
        configChanged = true;
      }
    });

    if (configChanged) {
      mergedConfigs[domain] = updatedConfig;
      changed = true;
    }
  });

  return { configs: mergedConfigs, changed };
}

async function migrateCaptchaConfigDefaults(
  defaultSiteSelectors,
  initialUserSiteSelectors
) {
  const data = await getStorageData([
    STORAGE_KEYS.DEFAULT_SELECTORS,
    STORAGE_KEYS.USER_SELECTORS,
    STORAGE_KEYS.SITE_CAPTCHA_DEFAULTS_MIGRATED,
  ]);

  if (data[STORAGE_KEYS.SITE_CAPTCHA_DEFAULTS_MIGRATED] === true) {
    console.log("Background: CAPTCHA config defaults migration already done.");
    return;
  }

  const defaultMerge = mergeMissingSiteConfigFields(
    data[STORAGE_KEYS.DEFAULT_SELECTORS] || {},
    defaultSiteSelectors,
    SITE_CAPTCHA_CONFIG_KEYS
  );
  const userMerge = mergeMissingSiteConfigFields(
    data[STORAGE_KEYS.USER_SELECTORS] || {},
    initialUserSiteSelectors,
    SITE_CAPTCHA_CONFIG_KEYS
  );

  const updates = {
    [STORAGE_KEYS.SITE_CAPTCHA_DEFAULTS_MIGRATED]: true,
  };
  if (defaultMerge.changed) {
    updates[STORAGE_KEYS.DEFAULT_SELECTORS] = defaultMerge.configs;
  }
  if (userMerge.changed) {
    updates[STORAGE_KEYS.USER_SELECTORS] = userMerge.configs;
  }

  await setStorageData(updates);
  console.log(
    `Background: CAPTCHA config defaults migration complete. Default changed: ${defaultMerge.changed}, user changed: ${userMerge.changed}.`
  );
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const BACKUP_LIMITS = {
  bytes: 32 * 1024 * 1024, lists: 250, listLines: 50000, totalLines: 100000,
  name: 128, line: 8192, sites: 100, rules: 100, ruleLength: 1024,
};

function isBackupDomain(name) {
  return name.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(name);
}

function safeLegacyValue(value, depth = 0) {
  if (depth > 8) return false;
  if (value === null || typeof value !== "object") return true;
  return Object.entries(value).every(([key, child]) =>
    !["__proto__", "prototype", "constructor"].includes(key) && safeLegacyValue(child, depth + 1));
}

function isBackupSite(config) {
  if (!isRecord(config)) return false;
  // Version 1 files can contain singular selector fields from older releases.
  for (const key of ["linkSelector", "nextPageSelector"]) {
    if (!Object.hasOwn(config, key)) continue;
    if (typeof config[key] !== "string") return false;
    const plural = key + "s";
    if (!Object.hasOwn(config, plural)) config[plural] = config[key] ? [config[key]] : [];
    delete config[key];
  }
  if (!isTextList(config.linkSelectors) || !config.linkSelectors.length) return false;
  const arrays = ["linkSelectors", "nextPageSelectors", "matchPatterns", ...SITE_CAPTCHA_CONFIG_KEYS];
  for (const [key, value] of Object.entries(config)) {
    if (arrays.includes(key)) {
      if (!isTextList(value) || value.length > BACKUP_LIMITS.rules ||
          value.some(item => !item.trim() || item.length > BACKUP_LIMITS.ruleLength)) return false;
    } else if (["checkVisibility", "useInEngineSelect"].includes(key)) {
      if (typeof value !== "boolean") return false;
    } else if (key === "dataType") {
      if (!["href", "innerText"].includes(value)) return false;
    } else if (key === "baseUrl") {
      if (!normalizeSafeHttpUrl(value) || value.length > BACKUP_LIMITS.line ||
          !/^https?:\/\/[^/]/i.test(value) || /[\\\s\u0000-\u001f\u007f]/.test(value)) return false;
      const address = new URL(value);
      if (address.username || address.password) return false;
    } else if (key === "legacyOptions") {
      if (!isRecord(value) || !safeLegacyValue(value)) return false;
    } else if (key !== "defaultParams" || typeof value !== "string" || value.length > BACKUP_LIMITS.line) return false;
  }
  return !config.useInEngineSelect || Boolean(config.baseUrl);
}

// Bound nesting and collection sizes before allocating the parsed document.
// JSON.parse alone silently keeps only the last occurrence of a repeated key.
function checkBackupKeys(text, invalid) {
  const objects = [];
  let quote = -1;
  let depth = 0;
  let separators = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      quote = i;
      while (++i < text.length && text[i] !== '"') {
        if (text[i] === "\\") i++;
      }
    } else if (text[i] === "{" || text[i] === "[") {
      if (++depth > 16) throw new Error("Backup data is nested too deeply.");
      if (text[i] === "{") objects.push(new Set());
    } else if (text[i] === "}" || text[i] === "]") {
      if (--depth < 0) invalid();
      if (text[i] === "}") objects.pop();
    } else if (text[i] === ",") {
      if (++separators > 250000) throw new Error("Too many entries in this backup.");
    } else if (text[i] === ":") {
      // Outside a string, a colon always follows a property name. Decode
      // escapes so that equivalent spellings compare as the same key.
      if (quote < 0 || !objects.length) invalid();
      let key;
      try { key = JSON.parse(text.slice(quote, i)); } catch { invalid(); }
      quote = -1;
      const keys = objects.at(-1);
      if (keys.has(key)) throw new Error("Duplicate key in backup.");
      keys.add(key);
    }
  }
}

function isBackupDate(value) {
  // Both export and list update times are written with Date.toISOString().
  return typeof value === "string" && new Date(value).toJSON() === value;
}

function countBackupLines(items) {
  let lines = 0;
  for (const item of items) {
    if (item.length > BACKUP_LIMITS.line) throw new Error("A list entry exceeds 8,192 characters.");
    lines += 1 + (item.match(/\r\n?|\n/g)?.length || 0);
    if (lines > BACKUP_LIMITS.listLines) throw new Error("A list exceeds 50,000 lines.");
  }
  return lines;
}

function readBackup(text, mode = "lists", { listsOnlyExport = false } = {}) {
  const invalid = () => { throw new Error("Choose a valid FastDork JSON backup (format 1)."); };
  if (mode !== "lists" && mode !== "full") invalid();
  if (typeof text !== "string" || text.length > BACKUP_LIMITS.bytes ||
      new TextEncoder().encode(text).length > BACKUP_LIMITS.bytes) invalid();
  checkBackupKeys(text, invalid);
  let backup;
  try { backup = JSON.parse(text); } catch { invalid(); }
  if (!isRecord(backup) || backup.format !== "fastdork-backup" || backup.version !== 1 ||
      !isRecord(backup.data) || Object.keys(backup).length !== 4) invalid();
  if (!isBackupDate(backup.exportedAt)) throw new Error("Invalid export date in backup.");

  const { data } = backup;
  const listKeys = [];
  const siteDetails = [];
  let totalLines = 0;
  for (const [key, value] of Object.entries(data)) {
    // Existing users may have historical category names and spaces.
    if (key.startsWith("List-")) {
      const name = key.replace(/^List-(?:[RD]-)?/, "");
      if (!name.trim() || /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(name)) {
        throw new Error("The backup contains an empty or invalid list name.");
      }
      if (!isTextList(value)) invalid();
      if (name.length > BACKUP_LIMITS.name) throw new Error("List names can have at most 128 characters.");
      if (listKeys.length >= BACKUP_LIMITS.lists) throw new Error("A backup can contain at most 250 lists.");
      totalLines += countBackupLines(value);
      if (totalLines > BACKUP_LIMITS.totalLines) throw new Error("This backup exceeds 100,000 lines.");
      listKeys.push(key);
    } else if (key.startsWith(LIST_UPDATED_AT_PREFIX)) {
      if (!isTextList(data[key.slice(LIST_UPDATED_AT_PREFIX.length)])) invalid();
      if (!isBackupDate(value)) throw new Error("Invalid list date in backup.");
    } else if (key === "userSiteSelectors") {
      if (!isRecord(value)) invalid();
      for (const [domain, config] of Object.entries(value)) {
        if (siteDetails.length >= BACKUP_LIMITS.sites) throw new Error("A backup can contain at most 100 sites.");
        if (!isBackupDomain(domain) || !isBackupSite(config)) {
          throw new Error("Check the saved settings for " + domain.slice(0, 100) + ".");
        }
        const address = config.baseUrl ? new URL(config.baseUrl) : null;
        const host = domain.toLowerCase();
        if (mode === "full" && address) {
          if (address.protocol !== "https:" || (address.hostname !== host && !address.hostname.endsWith("." + host))) {
            throw new Error("The destination for " + domain + " must use HTTPS on that domain or a subdomain. You can still import lists only.");
          }
          // Keep the authority separate from any text later appended to the URL.
          if (!/[/?#]/.test(config.baseUrl.slice("https://".length))) config.baseUrl = address.href;
        }
        siteDetails.push({ domain, origin: address?.origin || "", engine: config.useInEngineSelect === true });
      }
    } else if (key === "sidePanelEnabled" || key === "saveTargetCheckboxState") {
      if (typeof value !== "boolean") invalid();
    } else if (key === "saveOption") {
      if (!validOptions(value) || value.Target.length > BACKUP_LIMITS.line || value.SearchEngine.length > 253) invalid();
    } else if (key === "list-save-tab1") {
      if (typeof value !== "string" || (value !== "0" && !value.startsWith("List-D-"))) invalid();
    } else if (key.startsWith("tab2Save-")) {
      if (!isBackupDomain(key.slice(9)) || typeof value !== "string" || !value.startsWith("List-")) invalid();
    } else invalid();
  }
  if (!listKeys.length && !Object.hasOwn(data, "userSiteSelectors")) invalid();
  const listsOnlyFile = Object.keys(data).length === listKeys.length;
  if (mode === "full" && listsOnlyFile) throw new Error("This file contains lists only. Choose Lists only to keep your settings.");
  if (listsOnlyExport && !listsOnlyFile) throw new Error("A lists-only export cannot include settings.");
  // Earlier versions could leave orphaned settings when Save was off.
  if (data.saveTargetCheckboxState !== true) delete data.saveOption;
  for (const key of Object.keys(data)) {
    if ((key.startsWith("tab2Save-") || key === "list-save-tab1") &&
        (!isTextList(data[data[key]]) || (key === "list-save-tab1" && !data.saveTargetCheckboxState))) delete data[key];
  }
  data.userSiteSelectors ??= {};
  return { data, listKeys, siteDetails, totalLines, exportedAt: backup.exportedAt };
}

async function restoreBackupInQueue(message) {
  const { mode = "lists" } = message;
  const backup = readBackup(message.text, mode);
  const previous = await getStorageData(null);
  const session = await chrome.storage.session.get(null);
  const drafts = Object.keys(session).filter(key => key.startsWith("editorDraft-")).sort();
  const keys = Object.keys(previous).filter(isReplaceableDataKey).sort();
  // Bind the confirmation to both the file and what it would replace. Nothing
  // from the file is written until the user reviews and confirms this preview.
  const snapshot = JSON.stringify([mode, message.text, keys.map(k => [k, previous[k]]), drafts.map(k => [k, session[k]])]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot));
  const previewId = Array.from(new Uint8Array(digest)).join("-");
  // Only new list keys can be written by a shared file. A deleted list may
  // still have a recoverable draft with the same name in another window.
  const reserved = draftLists({ ...previous, ...session });
  const additions = backup.listKeys.filter(key => !Object.hasOwn(previous, key) && !reserved.has(key));
  const currentLists = keys.filter(key => key.startsWith("List-"));
  if (mode === "lists" && additions.length) {
    // Applying multiple individually valid files must still leave an exportable collection.
    if (currentLists.length + additions.length > BACKUP_LIMITS.lists) {
      throw new Error("Adding these lists would exceed the 250-list limit.");
    }
    let lines = 0;
    for (const key of currentLists) {
      if (!isTextList(previous[key])) throw new Error("Check your saved lists before importing.");
      lines += countBackupLines(previous[key]);
    }
    for (const key of additions) lines += countBackupLines(backup.data[key]);
    if (lines > BACKUP_LIMITS.totalLines) {
      throw new Error("Adding these lists would exceed the 100,000-line limit.");
    }
  }
  if (message.action === "previewBackup") {
    return {
      previewId, lists: backup.listKeys.length, sites: backup.siteDetails.length, exportedAt: backup.exportedAt,
      added: additions.length, skipped: backup.listKeys.length - additions.length,
      siteDetails: backup.siteDetails, totalLines: backup.totalLines,
      listDetails: backup.listKeys.map(key => ({ key, skipped: mode === "lists" && !additions.includes(key) })),
      listComparison: compareBackupLists(backup, previous, currentLists, additions, mode),
      currentLists: currentLists.length, drafts: drafts.length + keys.filter(key => DRAFT_KEY.test(key)).length,
      currentListKeys: mode === "full" ? currentLists : [],
    };
  }
  if (message.previewId !== previewId) {
    throw new Error("Your data or the file changed. Select the file again to review the new preview.");
  }
  if (message.confirmed !== true || (mode === "full" && message.confirmSettings !== true)) {
    throw new Error("Review and confirm this import before continuing.");
  }
  if (mode === "lists") {
    if (!additions.length) throw new Error("No new lists to import.");
    const values = {};
    const now = new Date().toISOString();
    for (const key of additions) {
      values[key] = backup.data[key];
      values[LIST_REVISION_PREFIX + key] = newDataToken();
      values[getListUpdatedAtStorageKey(key)] = now;
    }
    await setStorageData(values);
    chrome.runtime.sendMessage({ action: "backupListsAdded" }).catch(ignoreExpectedRuntimeError);
    return { added: additions.length };
  }
  await cancelDataDependentImports();
  await clearAbandonedImportState();
  const values = { ...backup.data, dataResetRevision: newDataToken() };
  const removeKeys = keys.filter(key => !Object.values(STORAGE_KEYS).includes(key));
  await replaceLocalDataInQueue(values, removeKeys, "restore", previous);
  return {};
}

function isReplaceableDataKey(key) {
  return typeof key === "string" && (
    key === "keepDrafts" || DRAFT_KEY.test(key) || key.startsWith("favorite-List-") ||
    key.startsWith("List-") || key.startsWith(LIST_REVISION_PREFIX) ||
    key.startsWith(LIST_UPDATED_AT_PREFIX) || key.startsWith("tab2Save-") ||
    ["saveOption", "list-save-tab1", "saveTargetCheckboxState", "sidePanelEnabled"].includes(key) ||
    Object.values(STORAGE_KEYS).includes(key)
  );
}

async function clearLocalSessionData() {
  const session = await chrome.storage.session.get(null);
  const keys = Object.keys(session).filter(key =>
    key === LAST_IMPORT_ACTIVITY_KEY || key === "deletedList" || key.startsWith("editorDraft-")
  );
  if (keys.length) await chrome.storage.session.remove(keys);
  return Object.fromEntries(keys.map(key => [key, session[key]]));
}

async function notifyLocalReplacement(values) {
  panelRequest++;
  if (chrome.sidePanel?.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: values.sidePanelEnabled === true })
      .catch(ignoreExpectedRuntimeError);
  }
  chrome.runtime.sendMessage({ action: "localDataReplaced", revision: values.dataResetRevision })
    .catch(ignoreExpectedRuntimeError);
}

async function recoverLocalDataInQueue() {
  const pending = (await getStorageData(PENDING_REPLACEMENT_KEY))[PENDING_REPLACEMENT_KEY];
  if (pending) {
    if (!Array.isArray(pending.removeKeys) || !pending.removeKeys.every(isReplaceableDataKey)) {
      throw new Error("Cannot finish an invalid local data replacement.");
    }
    if (!pending.rollback) await clearLocalSessionData();
    await removeStorageData([...pending.removeKeys, PENDING_REPLACEMENT_KEY]);
    if (!pending.rollback) await notifyLocalReplacement(await getStorageData(["dataResetRevision", "sidePanelEnabled"]));
  }
  localRecoveryPending = false;
}

// Must run inside serializeDataMutation. Only the cleanup keys are journaled:
// a second durable copy of all lists could exceed the extension storage quota.
async function replaceLocalDataInQueue(values, removeKeys, operation = "reset", previous = null) {
  if (![...Object.keys(values), ...removeKeys].every(isReplaceableDataKey)) {
    throw new Error("Invalid local data replacement keys.");
  }
  const obsolete = removeKeys.filter(key => !Object.hasOwn(values, key));
  const before = previous ?? await getStorageData(null);
  await setStorageData({
    ...values,
    [PENDING_REPLACEMENT_KEY]: { removeKeys: obsolete },
  });
  localRecoveryPending = true;
  let sessionBackup;
  try {
    sessionBackup = await clearLocalSessionData();
    await removeStorageData([...obsolete, PENDING_REPLACEMENT_KEY]);
    localRecoveryPending = false;
  } catch (cleanupError) {
    // Reversing the write may itself be interrupted. Journal the reverse cleanup
    // in the same write as the previous values, never alongside the new values.
    const changed = [...Object.keys(values), ...obsolete];
    const restoreKeys = changed.filter(key => Object.hasOwn(before, key));
    const added = changed.filter(key => !Object.hasOwn(before, key));
    try {
      // Reinstate the drafts before publishing the old revision. A restarted
      // worker then sees either the forward cleanup or a complete old session.
      // A rejected session write must not prevent recovery of the saved lists.
      let sessionError;
      if (sessionBackup && Object.keys(sessionBackup).length) {
        try {
          await chrome.storage.session.set(sessionBackup);
        } catch (error) {
          sessionError = error;
        }
      }
      await setStorageData({
        ...Object.fromEntries(restoreKeys.map(key => [key, before[key]])),
        [PENDING_REPLACEMENT_KEY]: { removeKeys: added, rollback: true },
      });
      await removeStorageData([...added, PENDING_REPLACEMENT_KEY]);
      localRecoveryPending = false;
      if (sessionError) throw sessionError;
    } catch (restoreError) {
      throw new Error(`Data ${operation} failed and rollback did not finish: ${restoreError.message}`);
    }
    throw cleanupError;
  }
  await notifyLocalReplacement(values);
}

function setupDefaultData(forceReset = false) {
  return serializeDataMutation(() => setupDefaultDataInQueue(forceReset));
}

async function setupDefaultDataInQueue(forceReset = false) {
  return new Promise(async (resolve, reject) => {
    try {
      const initData = await getStorageData(STORAGE_KEYS.DEFAULTS_INITIALIZED);
      const defaultsAlreadyInitialized =
        !forceReset && initData[STORAGE_KEYS.DEFAULTS_INITIALIZED] === true;

      console.log(
        defaultsAlreadyInitialized
          ? "Background: Defaults already initialized, checking migrations."
          : `Background: Setting up default data (Force Reset: ${forceReset}).`
      );

      const defaultDorkLists = {
        "List-D-Default": [
          "site:$target inurl:installer-log.txt intext:DUPLICATOR INSTALL-LOG",
          "site:$target confidential | top secret | classified | undisclosed",
          'site:$target intitle:"Index of"',
          "site:$target filetype:xls",
          'site:$target "<?php"',
          "site:$target inurl:redirect",
          'inurl:$target site:http://s3.amazonaws.com confidential OR "top secret"',
          'site:"$target" ext:(doc | pdf | xls | txt | rtf | odt | ppt | xml)',
        ],
        "List-D-Recon": [
          "site:repl.it intext:$target",
          "site:zoom.us inurl:$target",
          "site:atlassian.net inurl:$target",
          "site:s3.amazonaws.com inurl:$target",
          "site:trello.com $target",
          "site:jsdelivr.net $target",
          "site:codeshare.io $target",
          "site:pastebin.com $target",
          "site:bitbucket.org $target",
          "site:*.atlassian.net $target",
          "site:gitlab $target",
          "site:scribd.com $target",
          "site:npmjs.com $target",
        ],
        "List-D-Github": [
          '"$target" db_password',
          '"$target" "Authorization: Bearer"',
          '"$target" filename:vim_settings.xml',
          '"$target" language:shell',
          '"$target" language:python',
          '"$target" fb_secret',
          '"$target" sendkeys',
          '"$target" pwd',
          '"$target" mailgun',
          '"$target" mailchimp',
          '"$target" dotfiles',
          '"$target" filename:.dockercfg auth',
          '"$target" apikey',
          '"$target" ssh language:yaml',
        ],
        "List-D-Domain": [
          "example.com",
          "subdomain.example.com",
          "dev.example.com",
          "test.example.com",
        ],
        "List-D-Exts": [
          "site:$target ext:php",
          "site:$target ext:jsp",
          "site:$target ext:axd",
          "site:$target ext:ashx",
          "site:$target ext:aspx",
          "site:$target ext:cfm",
        ],
      };
      const defaultResultLists = {
        "List-R-Result": [],
      };

      const defaultSiteSelectors = {
        "google.com": {
          linkSelectors: [
            "div.v5yQqb a[jsname='UWckNb']",
            "div.MjjYud a[jsname='UWckNb']",
            "div.yuRUbf > a:first-child",
            "div.g a[href]:not([class])",
            "div.Gx5Zad a[href]",
          ],
          nextPageSelectors: [
            "a#pnnext[aria-disabled='false']",
            "a#pnnext:not([aria-disabled='true'])",
            'a[aria-label="Next page"]:not([aria-disabled="true"])',
            '.d6cvqb a[aria-label="Next page"]:not([aria-disabled="true"])',
            "td.d6cvqb a:last-child",
            ".GNJvt.ipz2Oe",
          ],
          baseUrl: "https://www.google.com/search?q=",
          defaultParams: "&filter=0",
          useInEngineSelect: true,
          matchPatterns: ["google.com/search"],
          captchaUrlPatterns: ["google.com/sorry"],
          captchaTextPatterns: [
            "our systems have detected unusual traffic",
            "unusual traffic from your computer network",
            "to continue, please type the characters",
          ],
          captchaSelectors: [
            'iframe[src*="recaptcha"]',
            "div.g-recaptcha",
          ],
          dataType: "href",
          checkVisibility: true,
        },
        "github.com": {
          linkSelectors: [".search-title a"],
          nextPageSelectors: [
            'a.next_page[rel="next"]:not(.disabled):not([aria-disabled="true"])',
            'a.next[rel="next"]:not(.disabled):not([aria-disabled="true"])',
            'a[rel="next"]:not(.disabled):not([aria-disabled="true"])',
          ],
          baseUrl: "https://github.com/search?q=",
          defaultParams: "&type=Code",
          useInEngineSelect: true,
          matchPatterns: ["github.com/search"],
          dataType: "href",
          checkVisibility: true,
        },
      };

      const initialUserSiteSelectors = {
        "hackerone.com": {
          linkSelectors: [".spec-asset-identifier strong"],
          dataType: "innerText",
          useInEngineSelect: false,
          matchPatterns: ["hackerone.com/", "/policy_scopes", "/reports/"],
        },
        "exploit-db.com": {
          linkSelectors: ["#exploits-table tbody td:nth-child(2) a"],
          dataType: "innerText",
          nextPageSelectors: [
            "#exploits-table_paginate li.next:not(.disabled) a",
            "#exploits-table_paginate .paginate_button.next:not(.disabled)",
          ],
          useInEngineSelect: false,
          matchPatterns: [
            "exploit-db.com/google-hacking-database",
            "exploit-db.com/search",
          ],
          checkVisibility: true,
        },
        "intigriti.com": {
          linkSelectors: [".domain"],
          dataType: "innerText",
          useInEngineSelect: false,
          matchPatterns: ["app.intigriti.com/programs/"],
        },
        "bugcrowd.com": {
          linkSelectors: [".cc-rewards-link-table__endpoint"],
          dataType: "innerText",
          useInEngineSelect: false,
          matchPatterns: ["bugcrowd.com/programs/"],
        },
        "bing.com": {
          linkSelectors: ["#b_results li.b_algo h2 a[href]", "li.b_algo h2 a"],
          nextPageSelectors: [
            "a.sb_pagN:not(.sb_pagD)",
            'a.sw_next[title="Next page"]:not([aria-disabled="true"])',
            'a.sw_next[title="Next page"]:not(.disabled)',
          ],
          baseUrl: "https://www.bing.com/search?q=",
          useInEngineSelect: true,
          matchPatterns: ["bing.com/search"],
          captchaUrlPatterns: [
            "bing.com/turing/captcha",
            "/turing/captcha",
            "/captcha",
          ],
          captchaTextPatterns: [
            "verify you are human",
            "verify that you are human",
            "make sure you are not a robot",
            "enter the characters you see",
            "human verification",
            "verification challenge",
            "solve this puzzle",
          ],
          captchaSelectors: [
            'iframe[src*="captcha"]',
            'iframe[src*="arkoselabs"]',
            'iframe[src*="funcaptcha"]',
            '[id*="captcha" i]',
            '[class*="captcha" i]',
            'form[action*="captcha" i]',
          ],
          dataType: "href",
          checkVisibility: true,
        },
        "duckduckgo.com": {
          linkSelectors: [
            'article[data-testid="result"] h2 a[data-testid="result-title-a"]',
          ],
          nextPageSelectors: [
            "#more-results",
            "input[type='submit'][value='More Results']",
            "input.result--more__btn",
            "a.result--more",
          ],
          baseUrl: "https://duckduckgo.com/?t=h_&q=",
          useInEngineSelect: true,
          matchPatterns: ["duckduckgo.com/"],
          dataType: "href",
          checkVisibility: true,
        },
      };

      if (defaultsAlreadyInitialized) {
        const resetRevision = await getStorageData(STORAGE_KEYS.DATA_RESET_REVISION);
        if (!resetRevision[STORAGE_KEYS.DATA_RESET_REVISION]) {
          await setStorageData({ [STORAGE_KEYS.DATA_RESET_REVISION]: newDataToken() });
        }
        await migrateCaptchaConfigDefaults(
          defaultSiteSelectors,
          initialUserSiteSelectors
        );
        return resolve();
      }

      const defaults = {
        ...defaultDorkLists,
        ...defaultResultLists,
        [STORAGE_KEYS.DEFAULT_SELECTORS]: defaultSiteSelectors,
        [STORAGE_KEYS.USER_SELECTORS]: initialUserSiteSelectors,
        [STORAGE_KEYS.DEFAULTS_INITIALIZED]: true,
        [STORAGE_KEYS.SITE_CAPTCHA_DEFAULTS_MIGRATED]: true,
        [STORAGE_KEYS.DATA_RESET_REVISION]: newDataToken(),
      };

      if (forceReset) {
        // Keep the previous data until Chrome accepts the replacement defaults.
        const previous = await getStorageData(null);
        await replaceLocalDataInQueue(defaults, Object.keys(previous).filter(isReplaceableDataKey), "reset", previous);
      } else {
        const current = await getStorageData(STORAGE_KEYS.DEFAULTS_INITIALIZED);
        if (!current[STORAGE_KEYS.DEFAULTS_INITIALIZED]) await setStorageData(defaults);
      }

      resolve();
    } catch (error) {
      console.error("Background: Error during setupDefaultData:", error);
      reject(error);
    }
  });
}

async function resetDefaults(expectedResetRevision) {
  console.log("Resetting default data requested...");
  try {
    await cancelDataDependentImports();
    await clearAbandonedImportState();
    await serializeDataMutation(async () => {
      if (expectedResetRevision !== undefined) {
        const { dataResetRevision } = await getStorageData(STORAGE_KEYS.DATA_RESET_REVISION);
        if ((dataResetRevision ?? null) !== expectedResetRevision) throw new Error("Data changed. Review it before resetting.");
      }
      await setupDefaultDataInQueue(true);
    });
    console.log("Defaults reset successfully via resetDefaults.");
    return { success: true };
  } catch (error) {
    console.error("Error during default reset:", error);
    return { success: false, error: error.message || "Unknown reset error" };
  }
}

async function restoreCompletionIconIfNeeded(context = "restoreCompletionIconIfNeeded") {
  try {
    const completionState = await getImportCompletionState();
    if (completionState[IMPORT_JUST_FINISHED_KEY] !== true || isAutoImporting) {
      return;
    }

    console.log(
      `[${context}] Restoring finished import toolbar state for list ${
        completionState[LAST_AUTO_IMPORT_LIST_KEY] || "(unknown)"
      }.`
    );
    await setActionIcon("green", context);
    reinforceActionIcon("green", context, 3, 700);
  } catch (error) {
    console.warn(`[${context}] Failed to restore completion icon:`, error);
  }
}

async function rememberInstalledVersion() {
  const version = chrome.runtime.getManifest?.()?.version;
  if (!version) return;
  const { installedVersion, defaultsInitialized } = await chrome.storage.local.get([
    "installedVersion", "defaultsInitialized",
  ]);
  if (installedVersion === version) return;
  // An unpacked build may change between browser sessions without an
  // onInstalled event. Before v1.1 only the initialization flag was stored.
  const upgraded = !!installedVersion || defaultsInitialized === true;
  await chrome.storage.local.set({
    installedVersion: version,
    ...(upgraded ? { pendingReleaseNotes: version } : {}),
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install" || details.reason === "update") {
    console.log(`FastDork ${details.reason} detected.`);
    setupDefaultData().finally(() =>
      restoreCompletionIconIfNeeded("runtime.onInstalled")
    );
  }
});

chrome.runtime.onStartup.addListener(() => {
  console.log("Background: Browser startup detected.");
  setupDefaultData().finally(() =>
    restoreCompletionIconIfNeeded("runtime.onStartup")
  );
});

console.log("FastDork Background Script Loaded and Listener Attached.");
startupStateReady = serializeDataMutation(async () => {
  await rememberInstalledVersion().catch(ignoreExpectedRuntimeError);
  await initializeAbandonedImportState();
})
  .catch(error => console.error("Could not complete local storage recovery:", error));
restoreCompletionIconIfNeeded("backgroundLoaded");

// Use the very same snapshot as the confirmation. The preview needs counts,
// never a copy of the user's saved text. A damaged old list must not block recovery.
function compareBackupLists(backup, previous, currentLists, additions, mode) {
  function savedLines(items) {
    if (!isTextList(items)) return null;
    try { return countBackupLines(items); } catch { return null; }
  }
  const rows = backup.listKeys.map(key => {
    const saved = previous[key];
    const incoming = backup.data[key];
    const row = { key, current: savedLines(saved), file: countBackupLines(incoming) };
    if (mode === "lists" && !additions.includes(key)) {
      return { ...row, change: "skip", draft: !Object.hasOwn(previous, key) };
    }
    if (!Object.hasOwn(previous, key)) return { ...row, change: "add" };
    if (row.current === null) return { ...row, change: "replace" };
    if (saved.length === incoming.length && saved.every((item, i) => item === incoming[i])) {
      return { ...row, change: "keep" };
    }
    // Count duplicate and multiline entries correctly, even when the totals match.
    const remaining = new Map();
    for (const entry of saved) {
      for (const line of entry.split(/\r\n?|\n/)) {
        remaining.set(line, (remaining.get(line) || 0) + 1);
      }
    }
    let shared = 0;
    for (const entry of incoming) {
      for (const line of entry.split(/\r\n?|\n/)) {
        const n = remaining.get(line);
        if (n) {
          shared++;
          remaining.set(line, n - 1);
        }
      }
    }
    return { ...row, change: "replace", added: row.file - shared, removed: row.current - shared };
  });
  if (mode === "full") {
    for (const key of currentLists) {
      if (!Object.hasOwn(backup.data, key)) {
        rows.push({ key, change: "remove", current: savedLines(previous[key]), file: null });
      }
    }
  }
  return rows;
}
