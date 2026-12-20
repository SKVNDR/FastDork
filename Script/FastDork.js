// Public build: keep warnings/errors visible, silence development logs.
(() => {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
})();

/**
 * FastDork - Popup Logic (Manifest V3)
 * Handles UI interactions, loading/saving lists and settings from storage.
 * Sends execution requests to the background script.
 */

// --- Session Storage Keys ---
const IMPORT_JUST_FINISHED_KEY = "importJustFinished";
const LAST_AUTO_IMPORT_LIST_KEY = "lastAutoImportListKey";
const MANUAL_IMPORT_JUST_FINISHED_KEY = "manualImportJustFinished";
const LAST_MANUAL_IMPORT_LIST_KEY = "lastManualImportListKey";
const LAST_IMPORT_ACTIVITY_KEY = "lastImportActivity";

function applyFastDorkViewContext() {
  let isPopup = false;
  try {
    isPopup = globalThis.chrome?.extension?.getViews?.({ type: "popup" })
      ?.includes(window) === true;
  } catch (error) {
    console.warn("Could not determine the extension view type:", error);
  }
  document.documentElement.classList.toggle("fastdork-popup", isPopup);
}
applyFastDorkViewContext();

// --- Single Top-Level DOMContentLoaded Listener ---
document.addEventListener("DOMContentLoaded", async function () {
  console.log("--- FastDork.js: DOMContentLoaded START ---");

  const labelForUI = globalThis.fdLabel ?? (value => value);
  const french = document.documentElement.lang === "fr";
  // --- UI Element References (Defined early) ---
  const UI = {
    // General UI & Tab 1 ('FastDork')
    targetTab1: document.getElementById("target"),
    listTab1: document.getElementById("list-tab1"),
    selectModTab1: document.getElementById("select-mod"),
    searchengineSelect: document.getElementById("searchengine-select"),
    goButton: document.getElementById("go"),
    limitButton: document.getElementById("limit"),
    nbrCounter: document.getElementById("nbr"),
    runStatusDot: document.getElementById("run-status-dot"),
    runStatusState: document.getElementById("run-status-state"),
    runStatusDetail: document.getElementById("run-status-detail"),
    saveCheckbox: document.getElementById("tarsav"),
    // Tab 2 ('EditList')
    listTab2: document.getElementById("list-tab2"),
    nbrTab2: document.getElementById("nbr2"),
    payloadInput: document.getElementById("payload-input"),
    editorListType: document.getElementById("editor-list-type"),
    editorListName: document.getElementById("editor-list-name"),
    payloadLineLabel: document.getElementById("payload-line-label"),
    payloadLineNumbers: document.getElementById("payload-line-numbers"),
    payloadUpdatedAt: document.getElementById("payload-updated-at"),
    editorImportStatus: document.getElementById("editor-import-status"),
    editorDraftStatus: document.getElementById("editor-draft-status"),
    discardDraft: document.getElementById("discardDraft"),
    importBtn: document.getElementById("import"),
    expandPayloadIcon: document.getElementById("expand-payload-icon"),
    // Tab 3 ('Settings')
    initialSettingsView: document.getElementById("initialSettingsView"),
    settingsVersion: document.getElementById("settings-version"),
    settingsGithubLink: document.getElementById("settings-github-link"),
    settingsExploitDbLink: document.getElementById("settings-exploitdb-link"),
    btnAddSiteConfig: document.getElementById("btnAddSiteConfig"),
    settingsResetButton: document.getElementById("settings-reset-button"),
    btnGoToListSettings: document.getElementById("btnGoToListSettings"),
    btnGoToSiteSettings: document.getElementById("btnGoToSiteSettings"),
    sidePanelToggle: document.getElementById("sidePanelToggle"),
    listSettingsContainer: document.getElementById("listSettingsContainer"),
    siteSettingsContainer: document.getElementById("siteSettingsContainer"),
    listNameInput: document.getElementById("listname"),
    createListBtn: document.getElementById("createlist"),
    library: null,
    isDorkList: document.getElementById("isDorkList"),
    isResultList: document.getElementById("isResultList"),
    siteSettingsListContainer: document.getElementById("siteSettingsList"),
    siteConfigHeader: document.getElementById("siteConfigHeader"),
    allListDropdowns: document.querySelectorAll(".list"),
    settingsModal: document.getElementById("settingsModal"),
    modalMessage: document.getElementById("modalMessage"),
    dorkOptionsModal: document.getElementById("dorkOptionsModal"),
    delaySelect: document.getElementById("delaySelect"),
    autoImportCheckbox: document.getElementById("autoImportCheckbox"),
    autoImportResultList: document.getElementById("autoImportResultList"),
    dorkOptionsProceed: document.getElementById("dorkOptionsProceed"),
    dorkOptionsCancel: document.getElementById("dorkOptionsCancel"),
    autoImportListRow: document.getElementById("autoImportListRow"),
    resumeImportBtn: document.getElementById("resumeImportBtn"),
  };

  // --- Global State Variables ---
  let initializeHasRun = false;
  let isCurrentlyAutoImporting = false;
  let isImportPaused = false;
  let isStartingDorkExecution = false;
  let importButtonClickListener = null;
  let autoImportStopClickListener = null;
  let viewRevision = null;
  let replacingData = false;
  let draftPrefix = null;
  let engineLoadId = 0;
  let editorListKey = null;
  let editorLoadId = 0;
  let editorRevision = 0;
  let isEditorLoading = false;
  let isEditorSaving = false;
  const editorDrafts = new Map();
  const modalStack = [];
  const modalInertState = new Map();
  let modalListenersInstalled = false;

  const CONSTANTS = {
    TAB_LIMIT: 20,
    SITE_CONFIG_STORAGE_KEY: "userSiteSelectors",
    DEFAULT_SITE_CONFIG_STORAGE_KEY: "defaultSiteSelectors",
    STORAGE_KEYS: {
      USER_SELECTORS: "userSiteSelectors",
      DEFAULT_SELECTORS: "defaultSiteSelectors",
      SAVE_OPTION: "saveOption",
      LIST_SAVE_TAB1: "list-save-tab1",
      SAVE_CHECKBOX_STATE: "saveTargetCheckboxState",
      SIDE_PANEL_ENABLED: "sidePanelEnabled",
    },
    LIST_PREFIX_DORK: "List-D-",
    LIST_PREFIX_RESULT: "List-R-",
    LIST_PREFIX_GENERAL: "List-",
    LIST_UPDATED_AT_PREFIX: "listUpdatedAt-",
  };

  // --- Helper Function Definitions ---
  function getStorageData(keys) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(keys, (result) => {
        if (chrome.runtime.lastError) {
          return reject(chrome.runtime.lastError);
        }
        resolve(result);
      });
    });
  }
  async function updateViewData(change) {
    if (replacingData) return;
    const result = await chrome.runtime.sendMessage({
      action: "updateViewData", expectedResetRevision: viewRevision, ...change,
    });
    if (!result?.success && result?.code !== "STALE_VIEW") {
      throw new Error(result?.error || "Could not save your settings.");
    }
    return result;
  }

  function getListUpdatedAtStorageKey(listKey) {
    if (!listKey || listKey === "0") return null;
    return `${CONSTANTS.LIST_UPDATED_AT_PREFIX}${listKey}`;
  }

  async function sendListRequest(action, listKey, details = {}) {
    const result = await chrome.runtime.sendMessage({ action, listKey, ...details });
    if (!result?.success) {
      const error = new Error(result?.error || "The list request did not complete.");
      error.code = result?.code;
      throw error;
    }
    return result;
  }

  function formatListUpdatedAt(value) {
    return UI.editorTools?.displayTime(value) || "";
  }

  function setPayloadUpdatedAtText(text) {
    if (!UI.payloadUpdatedAt) return;
    if (!text) UI.editorTools?.displayTime(null);
    UI.payloadUpdatedAt.textContent = text || "";
    updateEditorDraftStatus();
  }

  async function updatePayloadUpdatedAt(listKey = UI.listTab2?.value) {
    if (!UI.payloadUpdatedAt) return;
    const updatedAtKey = getListUpdatedAtStorageKey(listKey);
    if (!updatedAtKey) {
      setPayloadUpdatedAtText("");
      return;
    }

    try {
      const data = await getStorageData(updatedAtKey);
      if (UI.listTab2?.value !== listKey || editorListKey !== listKey) return;
      setPayloadUpdatedAtText(formatListUpdatedAt(data[updatedAtKey]));
    } catch (error) {
      console.warn("Could not load list updated timestamp:", error);
      if (UI.listTab2?.value === listKey) setPayloadUpdatedAtText("");
    }
  }

  function getEngineSortPriority(engineKey) {
    const normalizedKey = String(engineKey || "").toLowerCase();
    if (normalizedKey === "google.com" || normalizedKey.endsWith(".google.com")) {
      return 0;
    }
    if (normalizedKey === "github.com" || normalizedKey.endsWith(".github.com")) {
      return 1;
    }
    return 10;
  }

  function sortSearchEngines(a, b) {
    const priorityDiff =
      getEngineSortPriority(a?.key) - getEngineSortPriority(b?.key);
    if (priorityDiff !== 0) return priorityDiff;
    return String(a?.key || "")
      .toLowerCase()
      .localeCompare(String(b?.key || "").toLowerCase());
  }

  const feedbackTimers = new WeakMap();
  function showFeedbackAnimation({ text = "", type = "success", containerSelector = ".sucessCheck" } = {}) {
    const status = document.querySelector(".tabcontent.tab-active")?.querySelector(containerSelector);
    if (!status) return;
    clearTimeout(feedbackTimers.get(status));
    status.classList.toggle("list-feedback", UI.listSettingsContainer?.getClientRects().length > 0 &&
      UI.listSettingsContainer.closest(".tab-active") !== null);
    status.dataset.kind = type;
    status.textContent = labelForUI(text);
    // Keep warnings and errors visible longer so there's time to read the next step.
    const duration = type === "error" || type === "warning" ? 4500 : 2000;
    feedbackTimers.set(status, setTimeout(() => {
      status.textContent = "";
      feedbackTimers.delete(status);
    }, duration));
  }
  function showSuccessAnimation(text = "", containerSelector = ".sucessCheck") {
    showFeedbackAnimation({ text, type: "success", containerSelector });
  }
  function showErrorAnimation(text = "", severity = "error") {
    showFeedbackAnimation({ text, type: severity });
  }
  function getModalFocusTargets(modalElement) {
    return Array.from(modalElement.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(isVisibleFocusTarget);
  }

  function isVisibleFocusTarget(element) {
    return element?.isConnected && !element.disabled && !element.closest("[inert]") &&
      element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
  }

  function focusModal(modalElement, preferredTarget = null) {
    const dialog = modalElement.querySelector('[role="dialog"]') || modalElement;
    const targets = getModalFocusTargets(modalElement);
    const target = targets.includes(preferredTarget) ? preferredTarget : targets[0] || dialog;
    if (target === dialog) dialog.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  function updateModalBackground() {
    modalInertState.forEach((wasInert, element) => { element.inert = wasInert; });
    modalInertState.clear();
    modalStack.forEach((entry, index) => { entry.element.style.zIndex = String(1000 + index); });
    const activeModal = modalStack.at(-1)?.element;
    if (!activeModal) return;
    const setInert = (element, value) => {
      if (!modalInertState.has(element)) modalInertState.set(element, element.inert);
      element.inert = value;
    };
    let branch = activeModal;
    while (branch?.parentElement) {
      setInert(branch, false);
      const parent = branch.parentElement;
      Array.from(parent.children).forEach((sibling) => {
        if (sibling !== branch) setInert(sibling, true);
      });
      if (parent === document.body) break;
      branch = parent;
    }
  }

  function handleModalKeydown(event) {
    const modalElement = modalStack.at(-1)?.element;
    if (!modalElement) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      hideModal(modalElement);
      return;
    }
    if (event.key !== "Tab") return;
    const targets = getModalFocusTargets(modalElement);
    const first = targets[0];
    const last = targets.at(-1);
    if (!first) {
      event.preventDefault();
      focusModal(modalElement);
    } else if (
      !targets.includes(document.activeElement) ||
      (!event.shiftKey && document.activeElement === last) ||
      (event.shiftKey && document.activeElement === first)
    ) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus({ preventScroll: true });
    }
  }

  function openModalDialog(modalElement, preferredTarget = null) {
    if (!modalElement) return;
    if (!modalListenersInstalled) {
      document.addEventListener("keydown", handleModalKeydown, true);
      document.addEventListener("focusin", (event) => {
        const activeModal = modalStack.at(-1)?.element;
        if (activeModal && !activeModal.contains(event.target)) focusModal(activeModal);
      }, true);
      modalListenersInstalled = true;
    }
    const existingIndex = modalStack.findIndex((entry) => entry.element === modalElement);
    if (existingIndex === -1) {
      modalStack.push({ element: modalElement, opener: document.activeElement });
    } else if (existingIndex !== modalStack.length - 1) {
      modalStack.push(...modalStack.splice(existingIndex, 1));
    }
    modalElement.style.display = "flex";
    modalElement.setAttribute("aria-hidden", "false");
    updateModalBackground();
    if (!modalElement.contains(document.activeElement)) focusModal(modalElement, preferredTarget);
  }

  function closeModalDialog(modalElement) {
    if (!modalElement) return;
    const index = modalStack.findIndex((entry) => entry.element === modalElement);
    const wasTopModal = index === modalStack.length - 1 && index !== -1;
    const state = index === -1 ? null : modalStack.splice(index, 1)[0];
    modalElement.style.display = "none";
    modalElement.setAttribute("aria-hidden", "true");
    updateModalBackground();
    if (!wasTopModal) return;
    const activeModal = modalStack.at(-1)?.element;
    const opener = state?.opener;
    if (isVisibleFocusTarget(opener) && (!activeModal || activeModal.contains(opener))) {
      opener.focus({ preventScroll: true });
      if (document.activeElement === opener) return;
    }
    if (activeModal) {
      focusModal(activeModal);
    } else {
      document.querySelector('#icetab-container [aria-selected="true"]')?.focus();
    }
  }

  function hideModal(modalElement = UI.settingsModal) {
    if (modalElement === UI.dorkOptionsModal) {
      hideDorkOptionsModal();
      return;
    }
    if (modalElement) {
      closeModalDialog(modalElement);
      const messageEl =
        modalElement.querySelector("#modalMessage") || UI.modalMessage;
      const buttonsEl = modalElement.querySelector(".modal-button-group");
      if (messageEl) messageEl.textContent = "";
      if (buttonsEl) buttonsEl.replaceChildren();
    }
  }
  function showModal(
    message,
    buttons = [],
    modalElement = UI.settingsModal,
    messageElement = UI.modalMessage
  ) {
    const translate = globalThis.fdLabel ?? (value => value);
    message = translate(message);
    if (!modalElement) {
      console.error(
        "[showModal] FATAL: modalElement passed to showModal is null or undefined!"
      );
      alert(message);
      return;
    }
    if (modalElement === UI.dorkOptionsModal) {
      const errorElement = modalElement.querySelector(".modal-error");
      if (errorElement) errorElement.textContent = message;
      openModalDialog(modalElement);
      return;
    }
    const msgEl = modalElement.querySelector("#modalMessage") || messageElement;
    const actions = modalElement.querySelector(".modal-button-group");
    if (!msgEl || !actions) {
      alert(message);
      return;
    }
    msgEl.textContent = message;
    if (!buttons.length) buttons = [{ text: "OK", onClick: () => hideModal(modalElement) }];
    actions.replaceChildren(...buttons.map(({ text, class: style = "standard", onClick }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = translate(text);
      button.className = "xs " + style;
      button.addEventListener("click", () => onClick?.(), { once: true });
      return button;
    }));
    openModalDialog(modalElement, actions.querySelector("button.standard"));
  }
  function getFieldErrorSurface(element) {
    if (!element) return null;
    if (
      element === UI.targetTab1 ||
      element === UI.listTab1 ||
      element === UI.searchengineSelect ||
      element === UI.listTab2
    ) {
      return element.closest(".field-shell") || element;
    }
    return element;
  }

  function setFieldError(element, isInvalid) {
    const surface = getFieldErrorSurface(element);
    if (!surface) return;
    surface.classList.toggle("field-error", Boolean(isInvalid));
    if (surface !== element) {
      element.style.border = "";
      element.style.borderBottom = "";
      element.classList.remove("field-error");
    }
  }

  function showDorkOptionsModal() {
    if (UI.dorkOptionsModal) {
      const errorElement = UI.dorkOptionsModal.querySelector(".modal-error");
      if (errorElement) errorElement.textContent = "";
      if (UI.autoImportResultList) {
        setFieldError(UI.autoImportResultList, false);
      }
      validateDorkOptionsModal();
      // Display the selection as plain text, including user-entered punctuation.
      const count = UI.nbrCounter.textContent;
      const selection = document.getElementById("reviewTarget");
      document.getElementById("reviewCount").textContent = count + " " + labelForUI(count === "1" ? "tab" : "tabs");
      selection.textContent = UI.targetTab1.value.trim();
      selection.title = selection.textContent;
      openModalDialog(UI.dorkOptionsModal);
    }
  }
  function hideDorkOptionsModal() {
    if (UI.dorkOptionsModal) {
      closeModalDialog(UI.dorkOptionsModal);
      const selection = document.getElementById("reviewTarget");
      selection.textContent = "";
      selection.removeAttribute("title");
      const errorElement = UI.dorkOptionsModal.querySelector(".modal-error");
      if (errorElement) errorElement.textContent = "";
    }
  }
  function updateAutoImportListVisibility() {
    if (
      UI.autoImportListRow &&
      UI.autoImportCheckbox &&
      UI.autoImportResultList
    ) {
      if (
        UI.autoImportCheckbox.checked &&
        UI.autoImportResultList.value === "0"
      ) {
        setFieldError(UI.autoImportResultList, true);
      } else {
        setFieldError(UI.autoImportResultList, false);
      }
      validateDorkOptionsModal();
    }
  }
  function syncActiveTabHeight() {
    const contentContainer = document.getElementById("icetab-content");
    if (!contentContainer) return;
    contentContainer.style.height = "";
  }
  function activateTab(index) {
    const tabs = Array.from(document.querySelectorAll("#icetab-container > .icetab"));
    const panels = document.querySelectorAll("#icetab-content > .tabcontent");
    if (!tabs[index] || tabs.length !== panels.length) return false;

    const previous = tabs.findIndex(tab => tab.classList.contains("current-tab"));
    if (previous !== -1 && previous !== index) {
      document.body.dataset.tabFrom = index > previous ? "right" : "left";
    }
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.classList.toggle("current-tab", selected);
      panels[i].classList.toggle("tab-active", selected);
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    syncActiveTabHeight();
    return true;
  }
  function setupTabStructure() {
    const tabsContainer = document.getElementById("icetab-container");
    const contentContainer = document.getElementById("icetab-content");
    if (!tabsContainer || !contentContainer) return;
    const tabs = Array.from(tabsContainer.children);
    if (!tabs.length || tabs.length !== contentContainer.children.length) {
      console.error("Tab structure elements not found or mismatched.");
      return;
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        if (!document.getElementById("editor-list-form").hidden && index !== 1) UI.library?.finish();
        activateTab(index);
        if (index === 0 && UI.listTab1) {
          updateDorkCounter(UI.listTab1.value);
        } else if (index === 1) {
          initializeImportButtonLogic();
        } else if (index === 2) {
          resetSettingsTabView();
        }
      });
      tab.addEventListener("keydown", (event) => {
        let nextIndex;
        if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") nextIndex = (index + tabs.length - 1) % tabs.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = tabs.length - 1;
        else return;
        event.preventDefault();
        tabs[nextIndex].click();
        tabs[nextIndex].focus();
      });
    });
    const initial = Math.max(0, tabs.findIndex(tab => tab.classList.contains("current-tab")));
    activateTab(initial);
    if (initial === 0 && UI.listTab1) {
      updateDorkCounter(UI.listTab1.value);
    }
  }
  function createDefaultOption(text = "Select...", value = "0") {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = globalThis.fdLabel?.(text) ?? text;
    option.selected = true;
    option.disabled = true;
    return option;
  }
  function setOptionLabel(option, text, wrap) {
    // Imported labels can contain literal markup. Never parse names as HTML.
    if (wrap && typeof HTMLSelectedContentElement !== "undefined") {
      const label = document.createElement("span");
      label.className = "list-option-label";
      label.textContent = text;
      option.replaceChildren(label);
    } else {
      option.textContent = text;
    }
  }
  function appendListOptions(parent, options) {
    const wrap = parent === UI.listTab1 || parent.localName === "optgroup";
    for (const item of options) {
      const option = document.createElement("option");
      option.value = item.value;
      setOptionLabel(option, item.text, wrap);
      if (item.title) option.title = item.title;
      if (item.className) option.className = item.className;
      if (item.favoriteType) option.dataset.favoriteType = item.favoriteType;
      parent.appendChild(option);
    }
  }

  function populateDropdownWithOptions(selectElement, defaultText, options) {
    if (!selectElement) return;
    selectElement.replaceChildren(createDefaultOption(defaultText));
    if (typeof HTMLSelectedContentElement !== "undefined" &&
        [UI.listTab1, UI.searchengineSelect].includes(selectElement)) {
      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.appendChild(document.createElement("selectedcontent"));
      selectElement.prepend(trigger);
    }
    appendListOptions(selectElement, options);
    selectElement.value = "0";
    updateListTitle(selectElement);
  }

  function updateListTitle(select) {
    if (select === UI.listTab1 || select === UI.autoImportResultList) {
      select.title = select.options[select.selectedIndex]?.title || "";
    }
  }

  function populateEditorLists(groups) {
    const select = UI.listTab2;
    if (!select) return;
    const previous = select.value;
    const trigger = UI.editorListName?.parentElement;
    select.replaceChildren(createDefaultOption("Choose a list"));
    if (trigger?.localName === "button") select.prepend(trigger);
    for (const [label, options] of groups) {
      if (!options.length) continue;
      const group = document.createElement("optgroup");
      group.label = globalThis.fdLabel?.(label) ?? label;
      appendListOptions(group, options);
      select.appendChild(group);
    }
    if (!selectOptionByValue(select, previous)) select.value = "0";
  }

  function getListLabel(listKey) {
    return fdListNames.describe(listKey, document.documentElement?.lang === "fr");
  }
  async function loadAndPopulateLists(keepSelections = false) {
    rememberEditorDraft();
    console.log(`[${Date.now()}] [loadAndPopulateLists] Fetching list keys...`); // Timestamp
    let listKeys = [];
    let data;
    try {
      data = await getStorageData(null);
      listKeys = Object.keys(data).filter(
        (key) =>
          key.startsWith(CONSTANTS.LIST_PREFIX_GENERAL) &&
          Array.isArray(data[key])
      );
      listKeys.sort((a, b) => {
        const pinnedFirst = Number(!!data["favorite-" + b]) - Number(!!data["favorite-" + a]);
        if (pinnedFirst) return pinnedFirst;
        const nameA = getListLabel(a).name.toLowerCase();
        const nameB = getListLabel(b).name.toLowerCase();
        return nameA.localeCompare(nameB);
      });
      console.log(
        `[loadAndPopulateLists] Found ${listKeys.length} valid list keys.`
      );
    } catch (error) {
      console.error("Error fetching list keys:", error);
      listKeys = [];
    }
    const tab1Options = [];
    const libraryRows = [];
    const otherOptions = [];
    const autoImportOptions = [];
    for (const listKey of listKeys) {
      const label = getListLabel(listKey);
      const { category, name } = label;
      // Retain full text for screen readers, tooltips and similarly named lists.
      const option = { value: listKey, text: name, title: name };
      if (category === "Dork") tab1Options.push({ ...option, className: "addopt" });
      else if (category === "Result") autoImportOptions.push({ ...option, className: "addopt" });
      else otherOptions.push(option);
      libraryRows.push({ listKey, ...label, pinned: !!data["favorite-" + listKey], lines: data[listKey].filter(Boolean).length });
    }
    const selectedList = UI.listTab1?.value;
    const resultList = UI.autoImportResultList?.value;
    populateDropdownWithOptions(UI.listTab1, "Choose a list", tab1Options);
    selectOptionByValue(UI.listTab1, selectedList);
    const favorites = libraryRows.filter(entry => entry.pinned).map(entry => ({
      value: entry.listKey, text: entry.name, title: entry.title, favoriteType: entry.badge,
    }));
    const regular = option => !data["favorite-" + option.value];
    populateEditorLists([
      ["Favorites", favorites],
      ["Dork lists", tab1Options.filter(regular)],
      ["Result lists", autoImportOptions.filter(regular)],
      ["Other lists", otherOptions.filter(regular)],
    ]);
    UI.libraryRows = libraryRows;
    UI.library?.render(libraryRows);
    populateDropdownWithOptions(
      UI.autoImportResultList,
      "Select Result List",
      autoImportOptions
    );
    if (keepSelections) {
      selectOptionByValue(UI.autoImportResultList, resultList);
    }
    markRecoveredDrafts();
    updateEditorControls();
  }
  async function populateSearchEngineDropdown() {
    console.log("[populateSearchEngineDropdown] Populating engines...");
    if (!UI.searchengineSelect) return;
    const requestId = ++engineLoadId;
    let engineOptions = [];
    try {
      const data = await getStorageData([
        CONSTANTS.STORAGE_KEYS.USER_SELECTORS,
        CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS,
      ]);
      const userConfigs = data[CONSTANTS.STORAGE_KEYS.USER_SELECTORS] || {};
      const defaultConfigs =
        data[CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS] || {};
      const allConfigs = { ...defaultConfigs, ...userConfigs };
      const validEngines = [];
      for (const key in allConfigs) {
        if (Object.prototype.hasOwnProperty.call(allConfigs, key)) {
          const config = allConfigs[key];
          if (config && config.useInEngineSelect === true && config.baseUrl) {
            validEngines.push({ key: key, config: config });
          }
        }
      }
      validEngines.sort(sortSearchEngines);
      engineOptions = validEngines.map((engineData) => {
        let displayName = engineData.key;
        const domainParts = engineData.key.split(".");
        if (domainParts.length >= 2)
          displayName = domainParts[domainParts.length - 2];
        displayName =
          displayName.charAt(0).toUpperCase() + displayName.slice(1);
        if (displayName === "Github") displayName = "GitHub";
        if (displayName === "Duckduckgo") displayName = "DuckDuckGo";
        const truncatedDisplayName = truncateText(displayName, 15);
        return {
          value: engineData.key,
          text: truncatedDisplayName,
          title: engineData.key,
        };
      });
      if (requestId !== engineLoadId) return;
      UI.searchengineSelect.disabled = engineOptions.length === 0;
    } catch (error) {
      console.error("Error fetching search engines:", error);
      if (!UI.searchengineSelect.options.length) UI.searchengineSelect.disabled = true;
      return;
    }
    const selectedEngine = UI.searchengineSelect.value;
    populateDropdownWithOptions(
      UI.searchengineSelect,
      "Choose an engine",
      engineOptions
    );
    selectOptionByValue(UI.searchengineSelect, selectedEngine);
    if (engineOptions.length === 0)
      console.warn("No search engines found eligible for dropdown.");
    console.log("[populateSearchEngineDropdown] Finished populating engines.");
  }
  function selectOptionByValue(selectElement, valueToSelect) {
    if (
      !selectElement ||
      typeof valueToSelect === "undefined" ||
      valueToSelect === null
    )
      return false;
    for (let i = 0; i < selectElement.options.length; i++) {
      if (selectElement.options[i].value === valueToSelect) {
        selectElement.selectedIndex = i;
        updateListTitle(selectElement);
        return true;
      }
    }
    return false;
  }
  function getFirstAvailableImportListKey() {
    const options = Array.from(UI.listTab2?.options || []).filter(
      (option) => option && !option.disabled && option.value && option.value !== "0"
    );
    const resultListOption = options.find((option) =>
      option.value.startsWith(CONSTANTS.LIST_PREFIX_RESULT)
    );
    return resultListOption?.value || options[0]?.value || null;
  }
  async function getPreferredImportListKey(domainKey = null) {
    if (!UI.listTab2) return null;

    if (domainKey) {
      const storageLookupKey = `tab2Save-${domainKey}`;
      try {
        const data = await getStorageData(storageLookupKey);
        const savedListKey = data[storageLookupKey];
        if (
          savedListKey &&
          Array.from(UI.listTab2.options).some(
            (option) => option.value === savedListKey
          )
        ) {
          return savedListKey;
        }
      } catch (error) {
        console.warn(
          `[getPreferredImportListKey] Could not read saved list for ${domainKey}:`,
          error
        );
      }
    }

    if (UI.listTab2.value && UI.listTab2.value !== "0") {
      return UI.listTab2.value;
    }

    return getFirstAvailableImportListKey();
  }
  async function selectListAndRefreshTextarea(
    listKey,
    {
      switchToEditList = false,
      focusTextarea = false,
      scrollToBottom = false,
    } = {}
  ) {
    if (!listKey || !UI.listTab2) return false;
    if (isEditorLoading) return false;
    rememberEditorDraft();
    if (
      editorDrafts.get(editorListKey)?.dirty &&
      UI.listTab2.value === editorListKey
    ) {
      return editorListKey === listKey;
    }
    if (!selectOptionByValue(UI.listTab2, listKey)) {
      console.warn(`[selectListAndRefreshTextarea] List not found: ${listKey}`);
      return false;
    }

    if (!(await loadSelectedDorkListContent())) return false;
    if (switchToEditList) {
      showDorkList({ focusTextarea });
    }
    if (scrollToBottom) {
      scrollPayloadToBottom();
    }
    return true;
  }
  function resetDorkListSelections() {
    rememberEditorDraft();
    editorListKey = null;
    editorLoadId += 1;
    isEditorLoading = false;
    UI.allListDropdowns.forEach((list) => {
      if (list) list.value = "0";
    });
    if (UI.autoImportResultList) {
      UI.autoImportResultList.value = "0";
      updateListTitle(UI.autoImportResultList);
    }
    clearPayloadInput();
    if (UI.nbrCounter) {
      UI.nbrCounter.textContent = "0";
      UI.nbrCounter.hidden = true;
    }
    UI.listTab1?.dispatchEvent(new Event("change"));
    UI.listTab2?.dispatchEvent(new Event("change"));
    updateEditorControls();
  }
  async function handleGoButtonClick() {
    hideErrorTab1();
    if (!UI.goButton?.classList.contains("go-button-ready")) {
      const listCount = parseInt(UI.nbrCounter?.textContent || "0");
      let message = "Cannot start: ";
      if (!areTab1InputsValid(false)) {
        message += "Please fill Target, select Engine and Dork List.";
      } else if (listCount === 0) {
        message += "Selected Dork List is empty.";
      } else if (listCount > CONSTANTS.TAB_LIMIT) {
        message += `Too many tabs (${listCount}/${CONSTANTS.TAB_LIMIT} max).`;
      } else {
        message += "Inputs invalid or list empty.";
      }
      showModal(message);
      highlightInvalidTab1Inputs();
      return;
    }
    updateAutoImportListVisibility();
    showDorkOptionsModal();
  }
  function setDorkExecutionStarting(isStarting) {
    isStartingDorkExecution = isStarting;
    if (!UI.dorkOptionsProceed) return;

    if (isStarting) {
      UI.dorkOptionsProceed.disabled = true;
      UI.dorkOptionsProceed.textContent = labelForUI("Starting...");
      return;
    }

    UI.dorkOptionsProceed.textContent = labelForUI("Confirm");
    validateDorkOptionsModal();
  }

  async function handleProceedDorkOptions() {
    if (isStartingDorkExecution) {
      console.warn("[handleProceedDorkOptions] Start already in progress.");
      return;
    }

    if (UI.dorkOptionsProceed.disabled) {
      if (
        UI.autoImportCheckbox?.checked &&
        UI.autoImportResultList?.value === "0"
      ) {
        highlightInvalidTab1Inputs(UI.autoImportResultList);
      }
      return;
    }

    const targetValue = UI.targetTab1?.value.trim();
    const listKey = UI.listTab1?.value;
    const mode = parseInt(UI.selectModTab1?.value || "0");
    const engineKey = UI.searchengineSelect?.value;
    const delay = parseInt(UI.delaySelect?.value || "0");
    const autoImport = UI.autoImportCheckbox?.checked || false;
    const resultListKey = UI.autoImportResultList?.value; // Still need the value

    // Basic Tab 1 validation still needed here
    if (!areTab1InputsValid(true)) {
      // This function already shows a modal and highlights
      return;
    }

    if (
      mode === 1 &&
      !targetValue.includes("$target") &&
      !targetValue.includes("$t")
    ) {
      showModal(
        "One Dork mode requires $target or $t in the Target/Dork input.",
        [],
        UI.dorkOptionsModal // Show error in the correct modal
      );
      highlightInvalidTab1Inputs(UI.targetTab1);
      return;
    }

    const listCount = parseInt(UI.nbrCounter?.textContent || "0");
    if (listCount <= 0) {
      showModal(
        "Cannot start: Selected Dork List is empty.",
        [],
        UI.dorkOptionsModal // Show error in the correct modal
      );
      highlightInvalidTab1Inputs(UI.listTab1);
      return;
    }
    if (listCount > CONSTANTS.TAB_LIMIT) {
      showModal(
        `Cannot start: Too many tabs requested (${listCount}/${CONSTANTS.TAB_LIMIT} max).`,
        [],
        UI.dorkOptionsModal // Show error in the correct modal
      );
      highlightInvalidTab1Inputs(UI.listTab1);
      return;
    }

    // The specific check for autoImport && resultListKey === "0" is implicitly handled
    // because the button would be disabled in that state.

    const executionOptions = {
      target: targetValue,
      listKey: listKey,
      mode: mode,
      engineKey: engineKey,
      delay: delay,
      autoImport: autoImport,
      // Send null only if autoImport is false OR if somehow listKey is "0" (though button should prevent this)
      resultListKey: autoImport && resultListKey !== "0" ? resultListKey : null,
    };

    try {
      setDorkExecutionStarting(true);
      console.log(
        "Sending executeDorksWithDelay to background:",
        executionOptions
      );
      chrome.runtime.sendMessage(
        { action: "executeDorksWithDelay", options: executionOptions },
        (response) => {
          setDorkExecutionStarting(false);
          if (chrome.runtime.lastError) {
            console.error(
              "Error sending message to background:",
              chrome.runtime.lastError.message
            );
            showModal(
              `Error starting execution: ${chrome.runtime.lastError.message}`,
              [],
              UI.dorkOptionsModal // Show error in the correct modal
            );
          } else if (response?.cancelled) {
            hideDorkOptionsModal();
          } else if (response && !response.success) {
            console.error("Background script reported error:", response.error);
            showModal(
              `Execution Error: ${
                response.error || "Unknown error from background script"
              }`,
              [],
              UI.dorkOptionsModal // Show error in the correct modal
            );
          } else if (response && response.success) {
            hideDorkOptionsModal(); // Close modal on success
            showSuccessAnimation("Started!"); // Show success in main tab
            console.log(
              "Message sent, background acknowledged:",
              response.message
            );
          } else {
            console.warn(
              "Received unexpected response from background script:",
              response
            );
            showModal(
              "Received unexpected response from background process.",
              [],
              UI.dorkOptionsModal // Show error in the correct modal
            );
          }
        }
      );
    } catch (error) {
      setDorkExecutionStarting(false);
      console.error("Exception sending message:", error);
      showModal(`Error: ${error.message}`, [], UI.dorkOptionsModal); // Show error in the correct modal
    }
  }
  function areTab1InputsValid(highlight = true) {
    let isValid = true;
    const elementsToHighlight = [];
    const targetValue = UI.targetTab1?.value.trim();
    const engineValue = UI.searchengineSelect?.value;
    const listValue = UI.listTab1?.value;
    if (!targetValue) {
      isValid = false;
      if (UI.targetTab1) elementsToHighlight.push(UI.targetTab1);
    }
    if (engineValue === "0") {
      isValid = false;
      if (UI.searchengineSelect)
        elementsToHighlight.push(UI.searchengineSelect);
    }
    if (listValue === "0") {
      isValid = false;
      if (UI.listTab1) elementsToHighlight.push(UI.listTab1);
    }
    if (!isValid && highlight) {
      showModal("Please fill Target, select Engine and Dork List.");
      highlightInvalidTab1Inputs(elementsToHighlight);
    } else if (highlight) {
      hideErrorTab1();
    }
    return isValid;
  }

  function getSelectedOptionLabel(selectElement) {
    if (!selectElement || selectElement.value === "0") return "";
    const selectedOption = selectElement.options[selectElement.selectedIndex];
    return selectedOption?.textContent?.trim() || "";
  }

  function formatMissingItems(items) {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
  }

  function updateRunStatus({ count = 0, inputsValid = false, limitExceeded = false } = {}) {
    if (!UI.runStatusDot || !UI.runStatusState || !UI.runStatusDetail) return;

    const targetValue = UI.targetTab1?.value.trim();
    const engineValue = UI.searchengineSelect?.value;
    const listValue = UI.listTab1?.value;
    const missing = [];

    if (!targetValue) missing.push("target");
    if (engineValue === "0") missing.push("engine");
    if (listValue === "0") missing.push("dork list");

    const isReady = inputsValid && count > 0 && !limitExceeded;
    UI.runStatusDot.classList.toggle("status-dot-ready", isReady);
    UI.runStatusDot.classList.toggle("status-dot-missing", !isReady && !missing.length);

    if (isReady) {
      const queryLabel = labelForUI(count === 1 ? "query" : "queries");
      const engineLabel = getSelectedOptionLabel(UI.searchengineSelect) || "Engine";
      UI.runStatusState.textContent = labelForUI("Ready");
      UI.runStatusDetail.textContent = `${count} ${queryLabel} · ${engineLabel}`;
      return;
    }

    UI.runStatusState.textContent = missing.length ? "" : labelForUI("Check");

    if (missing.length > 0) {
      UI.runStatusDetail.textContent = labelForUI(missing.length === 3
        ? "Choose a target, engine and list"
        : `Choose ${formatMissingItems(missing)}`);
    } else if (limitExceeded) {
      UI.runStatusDetail.textContent = french
        ? `${count}/${CONSTANTS.TAB_LIMIT} requêtes max.`
        : `${count}/${CONSTANTS.TAB_LIMIT} queries max`;
    } else if (count === 0) {
      UI.runStatusDetail.textContent = labelForUI("Dork list is empty");
    } else {
      UI.runStatusDetail.textContent = labelForUI("Check target, engine, and dork list");
    }
  }

  function highlightInvalidTab1Inputs(elements = null) {
    const elementsToCheck = Array.isArray(elements)
      ? elements
      : elements
      ? [elements]
      : [UI.targetTab1, UI.listTab1, UI.searchengineSelect];
    hideErrorTab1(elementsToCheck);
    elementsToCheck.forEach((el) => {
      if (el) {
        let isProblematic = false;
        if (el === UI.targetTab1 && !el.value.trim()) isProblematic = true;
        else if (
          (el === UI.listTab1 || el === UI.searchengineSelect) &&
          el.value === "0"
        )
          isProblematic = true;
        else if (
          el === UI.targetTab1 &&
          UI.selectModTab1?.value === "1" &&
          !el.value.includes("$target") &&
          !el.value.includes("$t")
        )
          isProblematic = true;
        else if (
          el === UI.listTab1 &&
          parseInt(UI.nbrCounter?.textContent || "0") <= 0
        )
          isProblematic = true;
        else if (
          el === UI.listTab1 &&
          parseInt(UI.nbrCounter?.textContent || "0") > CONSTANTS.TAB_LIMIT
        )
          isProblematic = true;
        if (isProblematic) {
          setFieldError(el, true);
          const clearBorder = () => hideErrorTab1(el);
          el.addEventListener("input", clearBorder, { once: true });
          el.addEventListener("change", clearBorder, { once: true });
          el.addEventListener("focus", clearBorder, { once: true });
        }
      }
    });
  }
  function hideErrorTab1(element = null) {
    const elementsToReset = element
      ? Array.isArray(element)
        ? element
        : [element]
      : [UI.targetTab1, UI.listTab1, UI.searchengineSelect];
    elementsToReset.forEach((el) => {
      if (el) {
        setFieldError(el, false);
      }
    });
    if (UI.autoImportResultList) setFieldError(UI.autoImportResultList, false);
  }
  async function createDorkList(listNameValue) {
    const listNameInputEl = UI.listNameInput;
    const resultOption = UI.isResultList;
    if (!listNameInputEl || !resultOption) {
      console.error("Missing UI elements for list creation.");
      showModal("UI Error: Cannot create list.");
      return;
    }
    const isResult = resultOption.checked;
    const prefix = isResult
      ? CONSTANTS.LIST_PREFIX_RESULT
      : CONSTANTS.LIST_PREFIX_DORK;
    const categoryType = isResult ? "Result" : "Dork";
    const listStorageKey = `${prefix}${listNameValue}`;
    try {
      await sendListRequest("createList", listStorageKey);
      showSuccessAnimation("List created");
      await loadAndPopulateLists();
      listNameInputEl.value = "";
      UI.isDorkList.checked = true;
      selectOptionByValue(UI.listTab2, listStorageKey);
      UI.library.finish(listStorageKey);
      if (!isResult && UI.listTab1) {
        selectOptionByValue(UI.listTab1, listStorageKey);
        UI.listTab1.dispatchEvent(new Event("change"));
      }
      if (UI.listTab2.value === listStorageKey) {
        UI.listTab2.dispatchEvent(new Event("change"));
      }
    } catch (error) {
      console.error("Error creating dork list:", error);
      if (error.code === "LIST_EXISTS") {
        showModal(french ? `La liste « ${listNameValue} » existe déjà dans cette catégorie.`
          : `List "${listNameValue}" already exists as a ${categoryType} list.`);
      } else {
        showModal(french ? "Création impossible. Vérifie l’espace disponible avant de réessayer."
          : "Could not create the list. Check available storage and try again.");
      }
    }
  }
  async function deleteDorkList(listStorageKey) {
    if (!listStorageKey || listStorageKey === "0") return;
    const useFrench = document.documentElement?.lang === "fr";
    let snapshot;
    try {
      snapshot = await sendListRequest("getListSnapshot", listStorageKey);
      if (!snapshot.exists) throw new Error("The selected list no longer exists.");
    } catch (error) {
      showModal(useFrench
        ? "Cette liste n’est plus disponible. Rouvre FastDork pour actualiser les listes."
        : "This list is unavailable. Reopen FastDork to refresh your lists.");
      return;
    }
    const { badge, name } = getListLabel(listStorageKey);
    const type = useFrench && badge === "Result" ? "Résultat" : badge;
    const messageText = useFrench
      ? 'Supprimer la liste « ' + name + ' »' + (type ? ' (' + type + ')' : '') + ' ? Tu pourras annuler la dernière suppression pendant cette session.'
      : 'Delete "' + (type ? type + ': ' : '') + name + '"? You can undo the last deletion during this session.';
    setupConfirmationModal(
      messageText,
      async () => {
        hideModal();
        try {
          await sendListRequest("deleteList", listStorageKey, {
            expectedRevision: snapshot.revision,
            expectedItems: snapshot.items,
          });
          if (!editorDrafts.get(listStorageKey)?.dirty) {
            editorDrafts.delete(listStorageKey);
            if (editorListKey === listStorageKey) editorListKey = null;
          }
          await loadAndPopulateLists(true);
          if (!editorListKey) await loadSelectedDorkListContent();
          await updateDorkCounter(UI.listTab1.value);
          UI.library.finish();
        } catch (error) {
          console.error(`Error deleting list ${listStorageKey}:`, error);
          showModal(error.code === "LIST_CONFLICT"
            ? "The list changed while the confirmation was open. Review it before deleting."
            : error.code === "LIST_DRAFT" ? "Save or discard this draft first. Check Settings → ⋯ → Drafts."
            : "Could not delete the list. Check available storage and try again.");
        }
      },
      "Delete list"
    );
  }
  function setupConfirmationModal(
    message,
    onConfirm,
    label = "Delete"
  ) {
    showModal(message, [
      { text: "Cancel", class: "standard", onClick: () => hideModal() },
      { text: label, class: "confirm", onClick: onConfirm },
    ]);
  }
  function updateEditorControls() {
    updateEditorListType();
    const hasLoadedSelection = Boolean(
      editorListKey && UI.listTab2?.value === editorListKey && !isEditorLoading
    );
    if (UI.payloadInput) {
      UI.payloadInput.readOnly = !hasLoadedSelection;
      const fr = document.documentElement.lang === "fr";
      UI.payloadInput.placeholder = hasLoadedSelection ? (fr ? "Un élément par ligne" : "One item per line")
        : isEditorLoading ? (fr ? "Chargement…" : "Loading list…")
          : (fr ? "Choisis une liste" : "Choose a list above");
    }
    const saveButton = document.getElementById("save");
    if (saveButton) saveButton.disabled = !hasLoadedSelection || isEditorSaving;
    UI.library?.syncEditor(hasLoadedSelection && !isEditorSaving ? editorListKey : null);
    updateEditorDraftStatus();
  }

  function updateEditorListType() {
    const badge = UI.editorListType;
    if (!badge || !UI.listTab2) return;
    const key = UI.listTab2.value;
    const selected = key && key !== "0" ? getListLabel(key) : null;
    badge.hidden = !selected?.badge;
    badge.textContent = selected?.badge || "";
    badge.dataset.type = selected?.category.toLowerCase() || "";
    const fr = document.documentElement.lang === "fr";
    UI.listTab2.title = selected?.title || "";
    UI.payloadInput?.setAttribute("aria-label", selected
      ? (fr ? "Contenu de " : "Contents of ") + selected.name
      : (fr ? "Contenu de la liste" : "List contents"));
  }

  function updateEditorDraftStatus() {
    const dirty = Boolean(editorListKey && UI.listTab2?.value === editorListKey &&
      editorDrafts.get(editorListKey)?.dirty);
    if (dirty && UI.editorImportStatus?.textContent) UI.editorImportStatus.textContent = "";
    if (UI.editorDraftStatus) {
      UI.editorDraftStatus.hidden = !dirty;
      const label = dirty ? (document.documentElement.lang === "fr" ? "Modifié" : "Unsaved") : "";
      if (UI.editorDraftStatus.textContent !== label) UI.editorDraftStatus.textContent = label;
    }
    if (UI.discardDraft) {
      UI.discardDraft.hidden = !dirty;
      UI.discardDraft.disabled = isEditorLoading || isEditorSaving;
    }
    const hasTime = Boolean(UI.payloadUpdatedAt?.textContent);
    if (UI.payloadUpdatedAt) UI.payloadUpdatedAt.hidden = dirty || !hasTime ||
      isEditorLoading || !editorListKey || UI.listTab2?.value !== editorListKey;
    UI.editorTools?.sync();
  }

  function rememberEditorDraft() {
    if (!editorListKey || isEditorLoading || !UI.payloadInput) return;
    const draft = editorDrafts.get(editorListKey);
    if (!draft || draft.value === UI.payloadInput.value) return;
    UI.editorTools?.record(draft);
    editorRevision += 1;
    draft.value = UI.payloadInput.value;
    // The old text is no longer a safe baseline once a write has been sent.
    draft.dirty = draft.writePending || draft.value !== draft.savedValue;
    updateEditorDraftStatus();
    editorDrafts.onChange?.(editorListKey);
  }

  function markDraftConflict(listKey, draft) {
    if (editorDrafts.get(listKey) !== draft) return;
    // Keep the original snapshot for optimistic locking, but never treat its
    // text as saved after the list was changed or removed in another view.
    draft.savedValue = null;
    if (!draft.dirty) {
      draft.dirty = true;
      editorDrafts.onChange?.(listKey);
    }
  }

  function resetEditorDrafts() {
    editorLoadId += 1;
    editorRevision += 1;
    editorListKey = null;
    isEditorLoading = false;
    editorDrafts.clear();
    if (UI.payloadInput) UI.payloadInput.value = "";
    updateEditorControls();
  }

  async function loadSelectedDorkListContent({ replaceDraft = false } = {}) {
    console.log(`[loadSelectedDorkListContent] Called.`);
    if (!UI.listTab2 || !UI.payloadInput) {
      console.warn(
        "[loadSelectedDorkListContent] Missing UI elements (listTab2 or payloadInput)."
      );
      return false;
    }
    rememberEditorDraft();
    const effectiveListKey = UI.listTab2.value;
    const loadId = ++editorLoadId;
    editorRevision += 1;
    isEditorLoading = true;
    setPayloadUpdatedAtText("");
    updateEditorControls();
    const isCurrentLoad = () =>
      editorLoadId === loadId && UI.listTab2.value === effectiveListKey;
    if (effectiveListKey === "0") {
      console.log(
        "[loadSelectedDorkListContent] Effective key is '0', clearing input."
      );
      editorListKey = null;
      UI.payloadInput.value = "";
      isEditorLoading = false;
      updateEditorControls();
      updatePayloadLineCount();
      await updatePayloadUpdatedAt(effectiveListKey);
      return false;
    }
    try {
      const snapshot = await sendListRequest("getListSnapshot", effectiveListKey);
      if (!isCurrentLoad()) return false;
      if (!snapshot.exists || !Array.isArray(snapshot.items)) {
        throw new Error("The selected list no longer exists.");
      }
      const content = snapshot.items.filter(Boolean).join("\n");
      let draft = editorDrafts.get(effectiveListKey);
      // Reopening a popup can recover a draft whose save was already committed.
      // In an active editor the pending write still owns its draft until it replies.
      if (replaceDraft || (!draft?.writePending && (!draft?.dirty || draft.value === content))) {
        const hadChanges = draft?.dirty;
        draft = { value: content, savedValue: content, snapshot, dirty: false };
        editorDrafts.set(effectiveListKey, draft);
        if (replaceDraft || hadChanges) editorDrafts.onChange?.(effectiveListKey);
      } else if (!draft.writePending &&
          (draft.snapshot.revision !== snapshot.revision || draft.savedValue !== content)) {
        markDraftConflict(effectiveListKey, draft);
      }
      editorListKey = effectiveListKey;
      UI.payloadInput.value = draft.value;
      isEditorLoading = false;
      updateEditorControls();
      updatePayloadLineCount();
      await updatePayloadUpdatedAt(effectiveListKey);
      return isCurrentLoad();
    } catch (error) {
      if (!isCurrentLoad()) return false;
      console.error("[loadSelectedDorkListContent] Could not load the selected list.");
      const draft = editorDrafts.get(effectiveListKey);
      if (draft?.dirty) markDraftConflict(effectiveListKey, draft);
      editorListKey = draft?.dirty ? effectiveListKey : null;
      UI.payloadInput.value = draft?.value || "";
      isEditorLoading = false;
      updateEditorControls();
      updatePayloadLineCount();
      await updatePayloadUpdatedAt(effectiveListKey);
      if (!isCurrentLoad()) return false;
      showModal(document.documentElement?.lang === "fr"
        ? "Liste indisponible. Rouvre FastDork pour actualiser les listes." +
          (draft?.dirty ? " Ton brouillon est conservé. Tu peux toujours le modifier et le copier." : "")
        : "This list is unavailable. Reopen FastDork to refresh your lists." +
          (draft?.dirty ? " Your draft has been kept. You can still edit and copy it." : ""));
      return false;
    }
  }
  function updatePayloadLineCount() {
    if (!UI.payloadInput || !UI.nbrTab2 || !UI.payloadLineLabel) return;
    // Count physical and non-blank lines together without allocating arrays
    // of every line twice per keystroke.
    const value = UI.payloadInput.value;
    let physical = 1, nonempty = 0, atStart = true;
    for (let i = 0; i < value.length; i++) {
      if (value.charCodeAt(i) === 10) {
        physical++;
        atStart = true;
      } else if (atStart && !/\s/.test(value[i])) {
        nonempty++;
        atStart = false;
      }
    }
    UI.nbrTab2.textContent = nonempty;
    UI.payloadLineLabel.textContent = (document.documentElement.lang === "fr" ? "Ligne" : "Line") +
      (nonempty === 1 ? "" : "s");
    const numbers = UI.payloadLineNumbers;
    if (!numbers) return;
    const total = String(Math.max(7, physical));
    if (numbers.dataset.lineCount !== total) {
      numbers.dataset.lineCount = total;
      numbers.closest(".editor-card").style.setProperty("--line-digits", Math.max(3, total.length));
    }
    syncPayloadLineNumbersScroll();
  }

  function syncPayloadLineNumbersScroll() {
    const input = UI.payloadInput;
    const numbers = UI.payloadLineNumbers;
    if (!input || !numbers) return;
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
    if (!lineHeight) return;
    const top = input.scrollTop;
    const start = Math.floor(top / lineHeight);
    const end = Math.min(Number(numbers.dataset.lineCount || 7),
      start + Math.max(7, Math.ceil(input.clientHeight / lineHeight) + 1));
    const range = start + "-" + end;
    if (numbers.dataset.range !== range) {
      numbers.dataset.range = range;
      numbers.textContent = Array.from({length: end - start}, (_, i) => start + i + 1).join("\n");
    }
    numbers.style.transform = "translateY(" + (start * lineHeight - top) + "px)";
  }

  function scrollPayloadToBottom() {
    if (!UI.payloadInput) return;
    requestAnimationFrame(() => {
      UI.payloadInput.scrollTop = UI.payloadInput.scrollHeight;
      syncPayloadLineNumbersScroll();
    });
  }

  function clearPayloadInput() {
    UI.editorTools?.beforeChange("clear");
    if (UI.payloadInput) UI.payloadInput.value = "";
    rememberEditorDraft();
    updatePayloadLineCount();
  }
  function removeEmptyPayloadLines() {
    if (!UI.payloadInput || typeof UI.payloadInput.value !== "string") return;
    UI.payloadInput.value = UI.payloadInput.value
      .split("\n")
      .filter((line) => line.trim() !== "")
      .join("\n");
    rememberEditorDraft();
    updatePayloadLineCount();
  }
  function uniquePayloadLines(value) {
    return [...new Set(value.split("\n").filter((line) => line.trim() !== ""))];
  }
  function removeDuplicatePayloads() {
    if (!UI.payloadInput || typeof UI.payloadInput.value !== "string") return;
    UI.payloadInput.value = uniquePayloadLines(UI.payloadInput.value).join("\n");
    rememberEditorDraft();
    updatePayloadLineCount();
  }
  async function saveDorkListContent() {
    if (!UI.listTab2 || !UI.payloadInput) return false;
    const selectedOption = UI.listTab2.options[UI.listTab2.selectedIndex];
    const listStorageKey = selectedOption?.value;
    if (!listStorageKey || listStorageKey === "0") {
      showErrorAnimation("No list selected", "warning");
      if (UI.listTab2) setFieldError(UI.listTab2, true);
      return false;
    }
    if (isEditorLoading || isEditorSaving || editorListKey !== listStorageKey) {
      showErrorAnimation("Wait for the selected list to finish loading", "info");
      return false;
    }
    // Keep the original text intact until the storage write has succeeded.
    rememberEditorDraft();
    const draft = editorDrafts.get(listStorageKey);
    if (!draft) return false;
    const submittedValue = draft.value;
    const linesToSave = uniquePayloadLines(submittedValue);
    let wasUpdated = false;
    const updatedLines = linesToSave.map((line) => {
      if (listStorageKey.startsWith(CONSTANTS.LIST_PREFIX_DORK) && line.includes("*replace*")) {
        wasUpdated = true;
        return line.replace(/\*replace\*/g, "$target");
      }
      return line;
    });
    const saveValue = updatedLines.join("\n");
    const loadId = editorLoadId;
    const isDisplayedDraft = () =>
      editorDrafts.get(listStorageKey) === draft &&
      editorListKey === listStorageKey &&
      UI.listTab2.value === listStorageKey &&
      !isEditorLoading;
    const isCurrentEditor = () => editorLoadId === loadId && isDisplayedDraft();
    isEditorSaving = true;
    updateEditorControls();
    try {
      const current = await sendListRequest("getListSnapshot", listStorageKey);
      if (!isCurrentEditor()) return false;
      if (!current.exists) {
        markDraftConflict(listStorageKey, draft);
        showModal("This list was deleted. Your draft has been kept. Copy it to another list to save your changes.");
        return false;
      }
      if (current.revision !== draft.snapshot.revision) {
        throw Object.assign(new Error("The list changed."), { code: "LIST_CONFLICT" });
      }
      if (UI.payloadInput.value !== submittedValue) {
        showErrorAnimation("Text changed before saving. Save again.", "warning");
        return false;
      }
      draft.writePending = true;
      const committed = await sendListRequest("saveListSnapshot", listStorageKey, {
        items: saveValue ? updatedLines : [],
        expectedRevision: draft.snapshot.revision,
        expectedItems: draft.snapshot.items,
      });
      draft.writePending = false;
      // A → B → A may display the same draft under a new load id. Synchronize
      // that draft, while leaving any replacement created by a reset untouched.
      if (editorDrafts.get(listStorageKey) !== draft) return true;
      draft.snapshot = committed;
      draft.savedValue = saveValue;
      if (isDisplayedDraft()) draft.value = UI.payloadInput.value;
      if (draft.value === submittedValue) draft.value = saveValue;
      draft.dirty = draft.value !== draft.savedValue;
      editorDrafts.onChange?.(listStorageKey);
      if (isDisplayedDraft()) {
        if (UI.payloadInput.value !== draft.value) {
          UI.payloadInput.value = draft.value;
          updatePayloadLineCount();
        }
        setPayloadUpdatedAtText(formatListUpdatedAt(committed.updatedAt));
        if (wasUpdated && !draft.dirty) {
          showModal("List saved. The deprecated '*replace*' placeholder was updated to '$target'.");
        } else if (draft.dirty) {
          showErrorAnimation("Previous version saved. New edits are unsaved.", "warning");
        } else {
          showSuccessAnimation("List saved!");
        }
        setFieldError(UI.listTab2, false);
      }
      if (UI.listTab1?.value === listStorageKey) {
        await updateDorkCounter(listStorageKey);
      }
      return true;
    } catch (error) {
      if (error.code === "LIST_CONFLICT") {
        markDraftConflict(listStorageKey, draft);
        if (!isDisplayedDraft()) return false;
        const conflictRevision = editorRevision;
        showModal(
          "This list changed in another window. Your draft has been kept. Reloading will discard your edits.",
          [
            { text: "Keep draft", onClick: () => hideModal() },
            {
              text: "Reload saved list",
              class: "secondary",
              onClick: async () => {
                hideModal();
                if (!isDisplayedDraft() || editorRevision !== conflictRevision) return;
                await loadSelectedDorkListContent({ replaceDraft: true });
              },
            },
          ]
        );
        return false;
      }
      console.error(`Error saving dork list ${listStorageKey}:`, error);
      showModal(document.documentElement?.lang === "fr"
        ? "Enregistrement impossible. Copie tes modifications et vérifie l’espace disponible avant de réessayer."
        : "Could not save this list. Copy your edits and check available storage before trying again.");
      return false;
    } finally {
      draft.writePending = false;
      isEditorSaving = false;
      updateEditorControls();
    }
  }
  async function pasteFromClipboard() {
    if (!UI.payloadInput || isEditorLoading || !editorListKey) return;
    const listKey = editorListKey;
    const loadId = editorLoadId;
    const revision = editorRevision;
    try {
      const text = await navigator.clipboard.readText();
      if (
        editorListKey !== listKey || UI.listTab2?.value !== listKey ||
        editorLoadId !== loadId || editorRevision !== revision
      ) return;
      if (text) {
        const currentContent = UI.payloadInput.value;
        const separator = currentContent.trim().length > 0 ? "\n" : "";
        // Paste and cleanup form a single undoable edit.
        const pasted = text.replace(/\r\n?/g, "\n");
        UI.editorTools?.beforeChange("paste");
        UI.payloadInput.value = uniquePayloadLines(currentContent + separator + pasted).join("\n");
        rememberEditorDraft();
        updatePayloadLineCount();
      } else {
        showFeedbackAnimation({ text: "Clipboard is empty", type: "info" });
      }
    } catch (err) {
      console.error("Failed to read clipboard contents: ", err);
      showErrorAnimation("Could not paste");
      showModal("Could not paste from clipboard. Permission might be needed.");
    }
  }
  async function copyToClipBoard() {
    if (!UI.payloadInput) return;
    const text = UI.payloadInput.value;
    if (!text.trim()) {
      showFeedbackAnimation({ text: "Nothing to copy", type: "info" });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showSuccessAnimation("Copied to clipboard");
    } catch (err) {
      console.error("Failed to copy: ", err);
      showErrorAnimation("Could not copy");
      showModal("Could not copy to clipboard.");
    }
  }
  async function handleExtractJsEndpoints() {
    if (
      !UI.payloadInput || !UI.nbrTab2 || !editorListKey ||
      isEditorLoading || UI.listTab2?.value !== editorListKey
    ) return;
    const listKey = editorListKey;
    const loadId = editorLoadId;
    const revision = editorRevision;
    const currentContent = UI.payloadInput.value;
    const isCurrentEditor = () =>
      editorListKey === listKey && UI.listTab2?.value === listKey &&
      editorLoadId === loadId && editorRevision === revision &&
      UI.payloadInput.value === currentContent && !isEditorLoading;
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!activeTab || !activeTab.id || !activeTab.url?.startsWith("http")) {
        throw new Error("No active HTTP(S) tab found.");
      }
      try {
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          files: ["Script/content.js"],
        });
      } catch (e) {
        if (
          !e.message.includes("Duplicate script") &&
          !e.message.includes("Could not establish connection") &&
          !e.message.includes("Cannot access a chrome:") &&
          !e.message.includes("Cannot access contents of the page")
        ) {
          console.warn("Content script injection warning:", e.message);
        } else if (e.message.includes("Cannot access contents of the page")) {
          throw new Error(
            "Cannot access page content (e.g., Chrome Web Store, protected pages)."
          );
        }
      }
      const response = await chrome.tabs.sendMessage(activeTab.id, {
        action: "searchPatterns",
      });
      if (!isCurrentEditor()) return;
      if (response?.success && Array.isArray(response.patternsFound)) {
        const foundData = response.patternsFound.join("\n").trim();
        if (foundData) {
          const existingContent = UI.payloadInput.value.trim();
          const separator = existingContent ? "\n" : "";
          UI.payloadInput.value = existingContent + separator + foundData;
          removeDuplicatePayloads();
          removeEmptyPayloadLines();
          showSuccessAnimation("JS Paths Added!");
        } else {
          showSuccessAnimation("No JS paths found");
          updatePayloadLineCount();
        }
      } else {
        throw new Error(
          `JS Scan Failed: ${response?.error || "Unknown error or no data"}`
        );
      }
    } catch (error) {
      if (!isCurrentEditor()) return;
      console.error("Error getting JS patterns:", error);
      updatePayloadLineCount();
      showModal(`JS Scan Error: ${error.message}`);
    }
  }
  async function updateDorkCounter(listStorageKeyValue) {
    if (!UI.nbrCounter || !UI.goButton || !UI.limitButton) {
      console.error("Counter or Go/Limit button UI elements missing.");
      return;
    }
    if (UI.goButton.disabled) {
      UI.goButton.classList.remove("go-button-ready");
      UI.goButton.classList.add("go-button-inactive");
      UI.limitButton.style.display = "none";
      UI.goButton.style.display = "inline-flex";
      UI.nbrCounter.hidden = true;
      UI.runStatusDot.classList.remove("status-dot-ready", "status-dot-missing");
      UI.runStatusState.textContent = "";
      UI.runStatusDetail.textContent = UI.goButton.title;
      return;
    }
    let count = 0;
    let inputsValid = areTab1InputsValid(false);
    if (listStorageKeyValue && listStorageKeyValue !== "0") {
      try {
        const data = await getStorageData(listStorageKeyValue);
        if (data && Array.isArray(data[listStorageKeyValue])) {
          count = data[listStorageKeyValue].filter(Boolean).length;
        } else {
          count = 0;
        }
      } catch (error) {
        console.error(
          `Error getting list count for ${listStorageKeyValue}:`,
          error
        );
        count = 0;
      }
    } else {
      count = 0;
    }
    UI.nbrCounter.textContent = count;
    UI.nbrCounter.hidden = count === 0;
    document.getElementById("tabUnit").textContent = french && count === 0
      ? "les onglets" : labelForUI(count === 1 ? "tab" : "tabs");
    const limitExceeded = count > CONSTANTS.TAB_LIMIT;
    const isReady = inputsValid && count > 0 && !limitExceeded;
    updateRunStatus({ count, inputsValid, limitExceeded });
    if (limitExceeded) {
      UI.goButton.style.display = "none";
      UI.limitButton.style.display = "inline-block";
      UI.limitButton.textContent = french
        ? `Trop d’onglets (${count}/${CONSTANTS.TAB_LIMIT} max.)`
        : `TOO MANY TABS (${count}/${CONSTANTS.TAB_LIMIT} max)`;
      UI.goButton.classList.remove("go-button-ready");
      UI.goButton.classList.add("go-button-inactive");
    } else {
      UI.goButton.style.display = "inline-flex";
      UI.limitButton.style.display = "none";
      if (isReady) {
        UI.goButton.classList.add("go-button-ready");
        UI.goButton.classList.remove("go-button-inactive");
      } else {
        UI.goButton.classList.remove("go-button-ready");
        UI.goButton.classList.add("go-button-inactive");
      }
    }
  }
  async function saveCurrentOptions(toggle = false) {
    if (replacingData || (!toggle && !UI.saveCheckbox.checked)) return;
    try {
      await updateViewData({
        kind: "options",
        enabled: UI.saveCheckbox.checked,
        toggle,
        options: {
          Target: UI.targetTab1.value,
          ModeV: UI.selectModTab1.value,
          SearchEngine: UI.searchengineSelect.value,
        },
        selectedList: UI.listTab1.value,
      });
    } catch (error) {
      if (toggle) UI.saveCheckbox.checked = !UI.saveCheckbox.checked;
      showModal(french ? "Réglages non enregistrés. Rouvre FastDork et réessaie."
        : "Settings were not saved. Reopen FastDork and try again.");
    }
  }

  function applySavedOptions(data) {
    const keys = CONSTANTS.STORAGE_KEYS;
    const enabled = data[keys.SAVE_CHECKBOX_STATE] === true;
    const saved = enabled ? data[keys.SAVE_OPTION] : null;
    UI.saveCheckbox.checked = enabled;
    UI.targetTab1.value = saved?.Target || "";
    UI.selectModTab1.value = saved?.ModeV === "1" ? "1" : "0";
    UI.targetTab1.placeholder = UI.selectModTab1.value === "1"
      ? labelForUI("Dork with $target or $t placeholder") : "example.com";
    UI.searchengineSelect.value = "0";
    UI.listTab1.value = "0";
    updateListTitle(UI.listTab1);
    if (enabled) {
      selectOptionByValue(UI.searchengineSelect, saved?.SearchEngine);
      selectOptionByValue(UI.listTab1, data[keys.LIST_SAVE_TAB1]);
    }
  }

  function truncateText(text, limit) {
    if (text && text.length > limit) {
      return text.substring(0, limit) + "...";
    }
    return text || "";
  }
  function resetSettingsTabView() {
    if (UI.listSettingsContainer)
      UI.listSettingsContainer.style.display = "none";
    if (UI.siteSettingsContainer)
      UI.siteSettingsContainer.style.display = "none";
    if (UI.initialSettingsView) UI.initialSettingsView.style.display = "flex";
    hideModal();
    syncActiveTabHeight();
  }

  function setSidePanelToggleState(enabled) {
    if (!UI.sidePanelToggle) return;
    UI.sidePanelToggle.checked = Boolean(enabled);
    UI.sidePanelToggle.setAttribute("aria-checked", String(Boolean(enabled)));
  }

  async function setSidePanelActionBehavior(enabled) {
    if (!chrome.sidePanel?.setPanelBehavior) return;
    try {
      await chrome.sidePanel.setPanelBehavior({
        openPanelOnActionClick: Boolean(enabled),
      });
    } catch (error) {
      console.warn("Could not update side panel action behavior:", error);
    }
  }

  function markRecoveredDrafts() {
    const list = UI.listTab2;
    const available = new Set([...list.options].map(option => option.value));
    for (const [key, draft] of editorDrafts) {
      if (draft.dirty && !available.has(key)) {
        const option = new Option("", key);
        option.title = labelForUI("Deleted list") + " · " + getListLabel(key).name;
        setOptionLabel(option, option.title, true);
        option.dataset.deleted = "true";
        list.add(option);
      }
    }
    for (const option of list.options) {
      const dirty = editorDrafts.get(option.value)?.dirty;
      if (dirty && !option.dataset.draft) {
        option.dataset.draft = "true";
        if (!UI.editorListName) option.textContent += " · Draft";
      } else if (!dirty && option.dataset.draft) {
        delete option.dataset.draft;
        if (!UI.editorListName) option.textContent = option.textContent.replace(/ · Draft$/, "");
      }
    }
  }

  function restoreDraft(listKey, saved) {
    const snapshot = { items: saved.items, revision: saved.revision };
    editorDrafts.set(listKey, {
      value: saved.value, savedValue: saved.items.filter(Boolean).join("\n"), snapshot, dirty: true,
    });
  }

  async function setupSessionDrafts() {
    const warning = document.getElementById("draftWarning");
    const warn = () => {
      warning.textContent = labelForUI("Could not keep drafts for this session. Save or copy your edits before closing.");
      warning.hidden = false;
    };
    try {
      const tab = await chrome.tabs.getCurrent();
      const id = tab?.id ?? (await chrome.windows.getCurrent()).id;
      const type = tab ? "tab" : document.documentElement.classList.contains("fastdork-popup") ? "popup" : "panel";
      draftPrefix = "editorDraft-" + type + "-" + id + "-";
      const durable = (await chrome.storage.local?.get("keepDrafts"))?.keepDrafts === true;
      const stored = await (durable ? chrome.storage.local : chrome.storage.session).get(null);
      for (const [key, saved] of Object.entries(stored)) {
        if (!key.startsWith(draftPrefix) || saved?.resetRevision !== viewRevision ||
            typeof saved.value !== "string" || !Array.isArray(saved.items)) continue;
        restoreDraft(key.slice(draftPrefix.length), saved);
      }
      markRecoveredDrafts();
    } catch {
      warn();
    }
    editorDrafts.onChange = (listKey) => {
      const option = UI.listTab2.selectedOptions?.[0];
      if (!option || option.value !== listKey ||
          !!option.dataset.draft !== !!editorDrafts.get(listKey)?.dirty) markRecoveredDrafts();
      if (!draftPrefix) return;
      const draft = editorDrafts.get(listKey);
      updateViewData({
        kind: "draft", key: draftPrefix + listKey,
        draft: draft?.dirty ? {
          value: draft.value, revision: draft.snapshot.revision, items: draft.snapshot.items,
        } : null,
      }).catch(warn);
    };
  }

  function discardSelectedDraft() {
    const key = editorListKey;
    const revision = editorRevision;
    if (!editorDrafts.get(key)?.dirty || isEditorSaving || isEditorLoading) return;
    setupConfirmationModal("Discard the edits to this list and return to the saved version?", async () => {
      hideModal();
      if (editorRevision !== revision || key !== editorListKey) return;
      try {
        const snapshot = await sendListRequest("getListSnapshot", key);
        if (editorRevision !== revision || key !== editorListKey) return;
        if (snapshot.exists) {
          await loadSelectedDorkListContent({ replaceDraft: true });
        } else {
          editorDrafts.delete(key);
          editorDrafts.onChange?.(key);
          editorListKey = null;
          UI.listTab2.selectedOptions[0]?.remove();
          UI.listTab2.value = "0";
          await loadSelectedDorkListContent();
        }
      } catch {
        showModal("Could not check the saved version. Your draft has been kept.");
      }
    }, "Discard draft");
  }

  async function loadViewData() {
    // Read after any queued reset/restore cleanup. Do not fire change handlers
    // while repopulating controls from storage.
    const response = await chrome.runtime.sendMessage({ action: "getViewData" });
    if (!response?.success) throw new Error(response?.error || "Could not load preferences.");
    viewRevision = response.revision;
    const enabled = response.preferences.sidePanelEnabled === true;
    setSidePanelToggleState(enabled);
    await setSidePanelActionBehavior(enabled);
    await Promise.all([loadAndPopulateLists(), populateSearchEngineDropdown()]);
    applySavedOptions(response.preferences);
    await updateDorkCounter(UI.listTab1.value);
  }

  async function handleSidePanelToggleChange() {
    if (!UI.sidePanelToggle) return;
    const enabled = UI.sidePanelToggle.checked;
    setSidePanelToggleState(enabled);

    try {
      const { id: windowId } = await chrome.windows.getCurrent();
      await updateViewData({ kind: "panel", enabled, windowId });
      await setSidePanelActionBehavior(enabled);
      if (enabled) {
        // The worker opens the local editor if the browser cannot display a panel.
        await chrome.sidePanel?.open?.({ windowId }).catch(error => {
          console.warn("Side panel unavailable:", error.message);
        });
      } else {
        showSuccessAnimation("Side panel disabled");
      }
    } catch (error) {
      console.error("Could not update side panel setting:", error);
      await updateViewData({ kind: "panel", enabled: false }).catch(() => {});
      await setSidePanelActionBehavior(false);
      setSidePanelToggleState(false);
      showModal(error.message || "Could not open the side panel.");
    }
  }

  async function refreshReplacedData() {
    hideDorkOptionsModal();
    hideModal();
    resetEditorDrafts();
    applySavedOptions({});
    UI.listNameInput.value = "";
    UI.library?.finish();
    document.getElementById("drafts-dialog").close();
    UI.isDorkList.checked = true;
    UI.autoImportCheckbox.checked = false;
    UI.delaySelect.value = "500";
    UI.listTab2.value = "0";
    document.getElementById("draftWarning").hidden = true;
    document.getElementById("backupDataStatus").hidden = true;
    updatePayloadLineCount();
    setPayloadUpdatedAtText("");
    hideErrorTab1();
    await loadViewData();
    if (UI.siteSettingsContainer?.style.display === "block") {
      await loadAndDisplayUserSiteSelectors();
    }
    await initializeImportButtonLogic(false);
  }

  async function handleResetAllData() {
    setupConfirmationModal(
      "Reset FastDork? All lists and settings return to defaults. Unsaved drafts in every FastDork window will be lost.",
      async () => {
        if (replacingData) return;
        if (isEditorSaving) {
          showModal("Wait for the current list save to finish before resetting data.");
          return;
        }
        replacingData = true;
        let committed = false;
        try {
          const result = await chrome.runtime.sendMessage({
            action: "resetDefaultLists", expectedResetRevision: viewRevision,
          });
          if (!result?.success) throw new Error(result?.error || "Could not reset data.");
          committed = true;
          await refreshReplacedData();
          showModal("Reset complete! Default lists and settings restored.");
        } catch (error) {
          showModal(committed ? "Data reset. Reopen FastDork to refresh this view."
            : (french ? "Réinitialisation impossible. " : "Could not reset data. ") + error.message);
        } finally {
          replacingData = false;
        }
      },
      "Reset all data"
    );
  }

  async function loadSiteConfigs() {
    try {
      const data = await getStorageData([
        CONSTANTS.STORAGE_KEYS.USER_SELECTORS,
        CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS,
      ]);
      const userConfigs = data[CONSTANTS.STORAGE_KEYS.USER_SELECTORS] || {};
      const defaultConfigs =
        data[CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS] || {};
      return { ...defaultConfigs, ...userConfigs };
    } catch (error) {
      console.error("Error loading site configs:", error);
      showModal(french ? `Impossible de charger les réglages des sites. ${error.message}`
        : `Error loading site configurations: ${error.message}`);
      return {};
    }
  }

  function removeImportButtonClickListener() {
    if (importButtonClickListener && UI.importBtn) {
      UI.importBtn.removeEventListener("click", importButtonClickListener);
      importButtonClickListener = null;
    }
  }

  function removeAutoImportStopClickListener() {
    if (autoImportStopClickListener && UI.importBtn) {
      UI.importBtn.removeEventListener("click", autoImportStopClickListener);
      autoImportStopClickListener = null;
    }
  }

  function sendStopAutoImportRequest() {
    console.log("[Auto Import Stop] Sending stop request.");
    showFeedbackAnimation({ text: "Stopping Import...", type: "info" });
    chrome.runtime.sendMessage({ action: "stopAutoImport" }, (response) => {
      if (chrome.runtime.lastError) {
        console.error(
          "[Auto Import Stop] Error sending stopAutoImport:",
          chrome.runtime.lastError.message
        );
        return;
      }
      console.log("[Auto Import Stop] stopAutoImport response:", response);
    });
  }

  function ensureAutoImportStopClickListener() {
    if (!UI.importBtn) return;
    removeImportButtonClickListener();
    removeAutoImportStopClickListener();
    autoImportStopClickListener = sendStopAutoImportRequest;
    UI.importBtn.addEventListener("click", autoImportStopClickListener);
  }

  async function initializeImportButtonLogic(
    allowListSelectionChange = true,
    { switchToEditList = false } = {}
  ) {
    if (!UI.importBtn) return false;
    if (!isCurrentlyAutoImporting && !isImportPaused) {
      UI.importBtn.style.display = "none";
    }
    let activeTab;
    try {
      [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
    } catch (e) {
      console.error("Error querying active tab:", e);
      return false;
    }
    if (!activeTab || !activeTab.id || !activeTab.url?.startsWith("http")) {
      if (isCurrentlyAutoImporting || isImportPaused) {
        setManualImportButtonState(isCurrentlyAutoImporting, isImportPaused);
      }
      return false;
    }
    const currentUrl = activeTab.url;
    try {
      const allConfigs = await loadSiteConfigs();
      let matchingConfig = null;
      let matchingDomainKey = null;
      for (const domainKey in allConfigs) {
        if (Object.prototype.hasOwnProperty.call(allConfigs, domainKey)) {
          const config = allConfigs[domainKey];
          let isMatch = false;
          if (
            config.matchPatterns &&
            Array.isArray(config.matchPatterns) &&
            config.matchPatterns.length > 0
          ) {
            isMatch = config.matchPatterns.some(
              (pattern) => pattern && currentUrl.includes(pattern)
            );
          }
          if (isMatch) {
            matchingConfig = config;
            matchingDomainKey = domainKey;
            console.log(
              `Import Logic: Matched URL "${currentUrl}" with config "${domainKey}" (allowChange=${allowListSelectionChange})`
            );
            break;
          }
        }
      }
      if (matchingConfig && matchingDomainKey) {
        console.log(
          `[initializeImportButtonLogic] Calling setupImportButton for ${matchingDomainKey}`
        );
        await setupImportButton(
          matchingDomainKey,
          matchingConfig,
          allowListSelectionChange
        );
        if (switchToEditList) {
          showDorkList({ focusTextarea: false });
        }
        return true; // Match found
      } else {
        console.log(
          "[initializeImportButtonLogic] No matching config found for URL."
        );
        if (isCurrentlyAutoImporting || isImportPaused) {
          setManualImportButtonState(isCurrentlyAutoImporting, isImportPaused);
        } else {
          if (UI.importBtn) UI.importBtn.style.display = "none";
          removeImportButtonClickListener();
          removeAutoImportStopClickListener();
          console.log(
            "[initializeImportButtonLogic] Removed stale import listeners (no match)."
          );
        }
        return false;
      }
    } catch (error) {
      console.error("Error in initializeImportButtonLogic matching:", error);
      UI.importBtn.style.display = "none";
      return false;
    }
  }
  async function setupImportButton(
    domainKey,
    config,
    allowListSelectionChange = true
  ) {
    if (!UI.importBtn || !UI.listTab2) return false;
    console.log(
      `[setupImportButton] Setting up button for ${domainKey}. allowChange=${allowListSelectionChange}`
    );

    if (importButtonClickListener || autoImportStopClickListener) {
      console.log(
        "[setupImportButton] Removing previous import button listeners."
      );
      removeImportButtonClickListener();
      removeAutoImportStopClickListener();
    }

    let simpleName = domainKey;
    const domainParts = domainKey.split(".");
    if (domainParts.length >= 2)
      simpleName = domainParts[domainParts.length - 2];
    simpleName = simpleName.charAt(0).toUpperCase() + simpleName.slice(1);
    const buttonText = french ? `Importer de ${simpleName}` : `Import from ${simpleName}`;
    const truncatedText = truncateText(buttonText, 34);

    UI.importBtn.textContent = truncatedText;
    UI.importBtn.title = french ? `Importer les données de ${domainKey}` : `Import data using "${domainKey}" configuration`;
    UI.importBtn.dataset.contextKey = domainKey;

    if (allowListSelectionChange) {
      const preferredListKey = await getPreferredImportListKey(domainKey);
      if (preferredListKey) {
        const selected = await selectListAndRefreshTextarea(preferredListKey);
        if (selected) {
          console.log(
            `Selected import list for ${domainKey}: ${preferredListKey}`
          );
        }
      } else {
        clearPayloadInput();
        updatePayloadLineCount();
      }
    } else {
      console.log(
        `[setupImportButton] Keeping current list selection for ${domainKey}.`
      );
    }

    console.log(
      `[setupImportButton] Setting button display to inline-block for ${domainKey}`
    );
    UI.importBtn.style.display = "inline-block";
    console.log(
      `[setupImportButton] Button display is now: ${UI.importBtn.style.display}`
    );
    setManualImportButtonState(isCurrentlyAutoImporting, isImportPaused);
    if (isCurrentlyAutoImporting || isImportPaused) {
      return true;
    }

    importButtonClickListener = async () => {
      if (isCurrentlyAutoImporting) {
        sendStopAutoImportRequest();
        return;
      }

      const selectedListKey = UI.listTab2.value;
      if (selectedListKey === "0") {
        showModal(
          "Please select a list in Tab 2 (Edit List) to import the data into.",
          [{ text: "OK", onClick: hideModal }]
        );
        if (UI.listTab2) setFieldError(UI.listTab2, true);
        return;
      }
      if (UI.listTab2) setFieldError(UI.listTab2, false);

      await saveImportListPreference();

      try {
        const [activeTab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (!activeTab || !activeTab.id) {
          throw new Error("No active tab found for import.");
        }

        console.log(
          `Popup: Sending requestManualImport for tab ${activeTab.id} to list ${selectedListKey}`
        );

        chrome.runtime.sendMessage(
          {
            action: "requestManualImport",
            tabId: activeTab.id,
            resultListKey: selectedListKey,
          },
          (response) => {
            if (chrome.runtime.lastError) {
              console.error(
                "Error during manual import request:",
                chrome.runtime.lastError.message
              );
              showModal(
                `Import initiation failed: ${chrome.runtime.lastError.message}`
              );
            } else if (response && response.error) {
              console.error("Manual import error:", response.error);
              showModal(`Import failed: ${response.error}`);
            } else if (response && response.success) {
              console.log("Manual import request successful:", response);
            } else {
              console.warn(
                "Received unexpected response from manual import:",
                response
              );
              showModal("Import request sent, but status unknown.");
            }
          }
        );
      } catch (error) {
        console.error("Error setting up manual import:", error);
        showModal(`Error: ${error.message}`);
      }
    };

    UI.importBtn.addEventListener("click", importButtonClickListener);
    console.log("[setupImportButton] New click listener added.");

    return true;
  }
  function showDorkList({ focusTextarea = true } = {}) {
    console.log(`[FastDork.js] showDorkList() called.`);
    rememberEditorDraft();
    if (editorDrafts.get(editorListKey)?.dirty || isEditorLoading) return;

    if (!activateTab(1)) return;
    if (focusTextarea) {
      setTimeout(() => {
        UI.payloadInput?.focus();
      }, 50);
    }
  }
  async function loadAndDisplayUserSiteSelectors() {
    if (!UI.siteSettingsListContainer) {
      console.error("Site settings list container not found.");
      return;
    }
    setSiteSettingsListMessage("Loading...");
    try {
      const allConfigs = await loadSiteConfigs();
      const data = await getStorageData([
        CONSTANTS.STORAGE_KEYS.USER_SELECTORS,
        CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS,
      ]);
      const userConfigs = data[CONSTANTS.STORAGE_KEYS.USER_SELECTORS] || {};
      const defaultConfigs =
        data[CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS] || {};
      const allKeys = Object.keys(allConfigs);
      allKeys.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
      UI.siteSettingsListContainer.replaceChildren();
      if (allKeys.length === 0) {
        setSiteSettingsListMessage(
          'No default or custom configurations found. Click "Add New".'
        );
        return;
      }
      allKeys.forEach((domain) => {
        if (!allConfigs[domain]) return;
        const isUser = userConfigs.hasOwnProperty(domain);
        const isDefault = defaultConfigs.hasOwnProperty(domain);
        const config = allConfigs[domain];
        const listItem = document.createElement("li");
        listItem.className = "site-config-item";
        const nameSpan = document.createElement("span");
        nameSpan.className = "site-config-name";
        if (isUser) nameSpan.classList.add("is-user-config");
        if (!isUser && isDefault) nameSpan.classList.add("is-default-config");
        const truncatedDisplayDomain = truncateText(domain, 18);
        nameSpan.textContent = truncatedDisplayDomain;
        const badge = document.createElement("span");
        const status = isUser ? (isDefault ? "Overridden" : "Custom") : "Default";
        badge.className = "site-kind";
        badge.dataset.kind = status.toLowerCase();
        badge.textContent = document.documentElement.lang === "fr"
          ? { Custom: "Perso", Default: "Défaut", Overridden: "Modifié" }[status] : status;
        nameSpan.title = french
          ? `${domain} · ${badge.textContent} · ${config.useInEngineSelect ? "Moteur de recherche" : "Import ou autre"}`
          : `Domain: ${domain}\nStatus: ${status}\nType: ${config.useInEngineSelect ? "Search Engine" : "Importer/Other"}`;
        const buttonDiv = document.createElement("div");
        buttonDiv.className = "site-config-buttons";
        const editButton = document.createElement("button");
        editButton.textContent = labelForUI("Edit");
        editButton.className = "xs";
        editButton.title = french ? `Modifier les réglages de ${domain}` : `Edit configuration for ${domain}`;
        editButton.addEventListener("click", (e) => {
          e.stopPropagation();
          const configPageUrl = chrome.runtime.getURL(
            `siteconfig.html?edit=${encodeURIComponent(domain)}`
          );
          chrome.tabs.create({ url: configPageUrl, active: true });
        });
        buttonDiv.appendChild(editButton);
        if (isUser) {
          const deleteButton = document.createElement("button");
          deleteButton.textContent = labelForUI(isDefault ? "Reset" : "Delete");
          deleteButton.className = "xs danger-button";
          deleteButton.title = isDefault
            ? (french ? `Réinitialiser les réglages de ${domain}` : `Reset ${domain} to default settings`)
            : (french ? `Supprimer les réglages de ${domain}` : `Delete custom ${domain} configuration`);
          deleteButton.addEventListener("click", (e) => {
            e.stopPropagation();
            handleDeleteSiteSelector(domain);
          });
          buttonDiv.appendChild(deleteButton);
        }
        listItem.appendChild(nameSpan);
        listItem.appendChild(badge);
        listItem.appendChild(buttonDiv);
        UI.siteSettingsListContainer.appendChild(listItem);
      });
    } catch (error) {
      console.error("Error loading site selectors:", error);
      setSiteSettingsListMessage("Error loading configurations.");
      showModal("Could not load site configurations.");
    }
  }

  function setSiteSettingsListMessage(message) {
    if (!UI.siteSettingsListContainer) return;
    const listItem = document.createElement("li");
    listItem.textContent = labelForUI(message);
    UI.siteSettingsListContainer.replaceChildren(listItem);
  }
  async function handleDeleteSiteSelector(domainToDelete) {
    const useFrench = globalThis.document?.documentElement?.lang === "fr";
    hideModal();
    try {
      const data = await getStorageData([
        CONSTANTS.STORAGE_KEYS.USER_SELECTORS,
        CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS,
        "dataResetRevision",
      ]);
      const userConfigs = data[CONSTANTS.STORAGE_KEYS.USER_SELECTORS] || {};
      const defaultConfigs =
        data[CONSTANTS.STORAGE_KEYS.DEFAULT_SELECTORS] || {};
      const isUser = userConfigs.hasOwnProperty(domainToDelete);
      const isDefault = defaultConfigs.hasOwnProperty(domainToDelete);
      if (!isUser) {
        showModal(
          `Cannot delete/reset "${domainToDelete}" as it's not a custom or overridden configuration.`
        );
        return;
      }
      let confirmMessage = "";
      let action = isDefault ? "reset" : "delete";
      if (action === "reset") {
        confirmMessage = useFrench
          ? `Supprimer les réglages personnalisés de « ${domainToDelete} » et rétablir les valeurs par défaut ?`
          : `Are you sure you want to remove your custom settings for "${domainToDelete}" and reset it to the default configuration?`;
      } else {
        confirmMessage = useFrench
          ? `Supprimer définitivement les réglages personnalisés de « ${domainToDelete} » ?`
          : `Are you sure you want to permanently delete the custom configuration for "${domainToDelete}"? This cannot be undone.`;
      }
      setupConfirmationModal(
        confirmMessage,
        async () => {
          hideModal();
          try {
            const response = await chrome.runtime.sendMessage({
              action: "mutateSiteConfiguration",
              domain: domainToDelete,
              operation: "delete",
              expectedUserConfig: userConfigs[domainToDelete],
              expectedDefaultConfig: isDefault ? defaultConfigs[domainToDelete] : null,
              expectedResetRevision: data.dataResetRevision ?? null,
            });
            if (!response?.success) {
              if (response?.code === "SITE_CONFIG_CONFLICT") {
                await loadAndDisplayUserSiteSelectors();
                showModal(
                  "This site's settings changed in another view. Nothing was deleted. " +
                  "Review the current configuration before trying again."
                );
                return;
              }
              throw new Error(response?.error || "Could not update the configuration.");
            }
            showSuccessAnimation(
              action === "reset" ? "Config Reset!" : "Config Deleted!"
            );
            await loadAndDisplayUserSiteSelectors();
            await populateSearchEngineDropdown();
            initializeImportButtonLogic(false);
          } catch (error) {
            console.error(
              `Error ${action}ting config ${domainToDelete}:`,
              error
            );
            showModal(
              `Failed to ${action}: ${error.message || "Unknown error"}`
            );
          }
        },
        action === "reset" ? "Reset site" : "Delete site"
      );
    } catch (error) {
      console.error(
        `Error preparing delete/reset for ${domainToDelete}:`,
        error
      );
      showModal(`Could not prepare delete/reset action: ${error.message}`);
    }
  }

  async function applyImportStatus(message, source = "updateImportStatus") {
    if (Object.hasOwn(message, "abandonedImport") || message.isImporting) {
      const reason = message.abandonedImport?.reason;
      for (const notice of document.querySelectorAll(".import-interruption")) {
        const text = reason ? (french ? `Import interrompu. ${reason}` : `Import stopped. ${reason}`) : "";
        if (notice.textContent !== text) notice.textContent = text;
        notice.hidden = !reason;
      }
    }
    console.log(
      `[applyImportStatus:${source}] isImporting=${message.isImporting}, isPaused=${message.isPaused}, activeListKey=${message.activeListKey}`
    );
    const previouslyImporting = isCurrentlyAutoImporting;
    const previouslyPaused = isImportPaused;
    isCurrentlyAutoImporting = message.isImporting ?? false;
    isImportPaused = message.isPaused ?? false;
    if (!isCurrentlyAutoImporting) {
      isImportPaused = false;
    }

    setManualImportButtonState(isCurrentlyAutoImporting, isImportPaused);

    const isTab2Active = document
      .querySelector("#icetab-content > .tabcontent:nth-child(2)")
      ?.classList.contains("tab-active");

    if (
      (isCurrentlyAutoImporting || isImportPaused) &&
      message.activeListKey &&
      !isTab2Active
    ) {
      const selected = await selectListAndRefreshTextarea(message.activeListKey, {
        switchToEditList: true,
      });
      if (!selected) {
        console.warn(
          `[applyImportStatus:${source}] Active list not found: ${message.activeListKey}`
        );
      } else {
        console.log(
          `[applyImportStatus:${source}] Selected active list ${message.activeListKey} and switched to Tab 2.`
        );
      }
    }

    if (isImportPaused) {
      const captchaDetail = message.pausedTabId
        ? ` on tab ${message.pausedTabId}`
        : "";
      const reason = message.captchaReason
        ? `\nReason: ${message.captchaReason}`
        : "";
      showModal(
        `All remaining imports are waiting on CAPTCHA${captchaDetail}. Solve it in the highlighted tab, then FastDork will continue automatically.${reason}`,
        [],
        UI.settingsModal
      );
    }

    if (!isCurrentlyAutoImporting && previouslyImporting && !previouslyPaused) {
      console.log(
        `[applyImportStatus:${source}] Import inactive, refreshing manual import context.`
      );
      try {
        await initializeImportButtonLogic(true);
      } catch (e) {
        console.warn(
          `[applyImportStatus:${source}] Import button refresh failed:`,
          e
        );
      }
    }
  }

  async function refreshImportStateFromBackground(source = "popup") {
    try {
      const state = await chrome.runtime.sendMessage({
        action: "getImportState",
      });
      if (!state || state.error) {
        console.warn(
          `[refreshImportStateFromBackground:${source}] Invalid response:`,
          state
        );
        return;
      }
      await applyImportStatus(
        {
          action: "updateImportStatus",
          isImporting: state.isImporting,
          isPaused: state.isPaused,
          pausedTabId: state.pausedTabId,
          captchaReason: state.captchaReason,
          activeListKey: state.activeListKey,
          abandonedImport: state.abandonedImport,
        },
        source
      );
    } catch (error) {
      console.warn(
        `[refreshImportStateFromBackground:${source}] Failed:`,
        error?.message || error
      );
    }
  }

  function showImportStatus(text) {
    const inEditor = UI.editorImportStatus.closest(".tab-active");
    showSuccessAnimation(text, inEditor ? "#editor-import-status" : ".sucessCheck");
  }

  function showImportCount(count, duplicateCount) {
    if (count > 0) {
      showImportStatus(french ? `${count} ${count === 1 ? "ajout" : "ajouts"}` : `${count} imported`);
    } else {
      showImportStatus(duplicateCount > 0 ? "Already in list" : "0 imported");
    }
  }

  async function consumeLastImportActivity(source = "popup") {
    try {
      const response = await chrome.runtime.sendMessage({
        action: "consumeLastImportActivity",
      });
      if (!response?.success) {
        console.warn(
          `[consumeLastImportActivity:${source}] Invalid response:`,
          response
        );
        return false;
      }
      const activity = response.activity;
      const count = Number(activity?.count) || 0;
      const duplicateCount = Number(activity?.duplicateCount) || 0;
      const listKey = activity?.listKey;
      if (!activity || (count <= 0 && duplicateCount <= 0) || !listKey) {
        return false;
      }

      console.log(
        `[consumeLastImportActivity:${source}] Replaying import activity for ${listKey}: +${count}, duplicate=${duplicateCount}.`
      );
      const selected = await selectListAndRefreshTextarea(listKey, {
        switchToEditList: true,
        scrollToBottom: true,
      });
      if (!selected) {
        showDorkList({ focusTextarea: false });
      }
      showImportCount(count, duplicateCount);
      return true;
    } catch (error) {
      console.warn(
        `[consumeLastImportActivity:${source}] Failed:`,
        error?.message || error
      );
      return false;
    }
  }

  function setupExtensionMessageListener(panelWindowId) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      // Other open views receive backup messages too. Never log their contents.
      let isAsync = false;

      if (message.action === "isPanelVisible") {
        if (sender.id === chrome.runtime.id && panelWindowId === message.windowId &&
            window.innerWidth > 0 && window.innerHeight > 0 && !document.hidden) {
          sendResponse(true);
        }
        return false;
      }
      if (message.action === "updateImportStatus") {
        applyImportStatus(message, "message").catch((error) => {
          console.warn("[Msg Listener updateImportStatus] Failed:", error);
        });
        return false;
      }
      else if (message.type === "IMPORT_PAUSED") {
        console.log(
          `[Msg Listener IMPORT_PAUSED] Received for tab ${message.tabId}.`
        );
        isImportPaused = true;
        isCurrentlyAutoImporting = true;
        setManualImportButtonState(true, true);
        const reason = message.reason ? `\nReason: ${message.reason}` : "";
        showModal(
          `All remaining imports are waiting on CAPTCHA on tab ${message.tabId}. Solve it in the focused tab, then FastDork will continue automatically.${reason}`,
          [],
          UI.settingsModal
        );
        return false;
      }
      else if (message.type === "IMPORT_RESUMING") {
        console.log("[Msg Listener IMPORT_RESUMING] Received.");
        isImportPaused = false;
        isCurrentlyAutoImporting = true;
        setManualImportButtonState(true, false);
        hideModal(UI.settingsModal);
        showFeedbackAnimation({ text: "Resuming Import...", type: "info" });
        return false;
      }
      else if (message.type === "IMPORT_STOPPED") {
        console.log(`[Msg Listener IMPORT_STOPPED] Received.`);
        isImportPaused = false;
        isCurrentlyAutoImporting = false;
        setManualImportButtonState(false, false);
        hideModal(UI.settingsModal);
        (async () => {
          await initializeImportButtonLogic(true);
        })();
        isAsync = true;
        return isAsync;
      }
      else if (message.action === "extractionFailed") {
        console.warn(
          `[Msg Listener extractionFailed] Received error for tab ${message.tabId}, page ${message.page}: ${message.error}`
        );
        return false;
      }
      else if (message.action === "showImportError") {
        console.error(
          `[Msg Listener showImportError] Received: ${message.error} (List: ${message.listKey})`
        );
        showModal(`Import Error: ${message.error}`, [], UI.settingsModal);
        return false;
      }
      else if (message.action === "manualImportSaved") {
        const listKey = message.listKey;
        const count = Number(message.count) || 0;
        const duplicateCount = Number(message.duplicateCount) || 0;
        (async () => {
          if (listKey) {
            await selectListAndRefreshTextarea(listKey, {
              switchToEditList: true,
              scrollToBottom: true,
            });
          }
          if (count > 0 || duplicateCount > 0) {
            showImportCount(count, duplicateCount);
            await chrome.storage.session.remove(LAST_IMPORT_ACTIVITY_KEY);
          } else {
            const replayedImportActivity = await consumeLastImportActivity("manual-import-saved");
            if (!replayedImportActivity) {
              showImportStatus("0 imported");
            }
          }
          await chrome.storage.session.remove([
            MANUAL_IMPORT_JUST_FINISHED_KEY,
            LAST_MANUAL_IMPORT_LIST_KEY,
          ]);
        })();
        return false;
      } else if (message.action === "importPageSaved") {
        const listKey = message.listKey;
        const count = Number(message.count) || 0;
        const duplicateCount = Number(message.duplicateCount) || 0;
        (async () => {
          if (listKey) {
            await selectListAndRefreshTextarea(listKey, {
              switchToEditList: true,
              scrollToBottom: true,
            });
          }
          if (count > 0 || duplicateCount > 0) {
            showImportCount(count, duplicateCount);
            await chrome.storage.session.remove(LAST_IMPORT_ACTIVITY_KEY);
          }
        })();
        return false;
      } else if (message.action === "showImportSuccess") {
        const listKey = message.listKey;
        isImportPaused = false;
        isCurrentlyAutoImporting = false;
        setManualImportButtonState(false, false);
        hideModal(UI.settingsModal);
        (async () => {
          if (listKey) {
            await selectListAndRefreshTextarea(listKey, {
              switchToEditList: true,
              scrollToBottom: true,
            });
          } else {
            showDorkList();
          }
          const replayedImportActivity = await consumeLastImportActivity(
            "show-import-success"
          );
          if (!replayedImportActivity) {
            showImportStatus("Auto-import complete");
          }
          await initializeImportButtonLogic(true);
          await chrome.storage.session.remove([
            IMPORT_JUST_FINISHED_KEY,
            LAST_AUTO_IMPORT_LIST_KEY,
          ]);
        })();
        return false;
      } else if (message.action === "backupListsAdded") {
        if (sender.id !== chrome.runtime.id || sender.tab || replacingData) return false;
        loadAndPopulateLists(true)
          .catch(() => showModal("Lists added. Reopen FastDork to refresh this view."));
        return false;
      } else if (message.action === "localDataReplaced") {
        if (sender.id !== chrome.runtime.id || sender.tab || replacingData || message.revision === viewRevision) return false;
        replacingData = true;
        refreshReplacedData()
          .catch(() => showModal("Data changed. Reopen FastDork to refresh this view."))
          .finally(() => { replacingData = false; });
        return false;
      } else if (message.action === "configChanged") {
        (async () => {
          await populateSearchEngineDropdown();
          await updateDorkCounter(UI.listTab1.value);
          if (UI.siteSettingsContainer?.style.display === "block") await loadAndDisplayUserSiteSelectors();
          await initializeImportButtonLogic(false);
        })();
        return false;
      }
      else if (message.action === "extractedPageData") {
        return false;
      }
      else {
        console.warn(
          "Popup received unhandled message action/type:",
          message.action || message.type
        );
        return false;
      }
    });
    console.log("Extension message listener added.");
  }
  function updateDisplayedVersion() {
    if (!UI.settingsVersion) return;
    try {
      UI.settingsVersion.textContent =
        chrome.runtime.getManifest?.()?.version || UI.settingsVersion.textContent;
    } catch (error) {
      console.warn("Could not read extension manifest version:", error);
    }
  }
  async function initialize() {
    if (initializeHasRun) {
      return;
    }
    initializeHasRun = true;
    console.log("--- FastDork Initializing START ---");
    updateDisplayedVersion();
    const editorTab = await chrome.tabs.getCurrent();
    if (editorTab) {
      // The service worker only accepts execution from the popup and panel.
      UI.goButton.disabled = true;
      UI.goButton.title = labelForUI("Use the extension popup or side panel to open tabs.");
    }
    setupTabStructure();
    await loadViewData();
    await setupSessionDrafts();
    setupDraftManager({
      revision: () => viewRevision, prefix: () => draftPrefix, update: updateViewData,
      listLabel: getListLabel,
      busy: key => isEditorLoading || isEditorSaving || editorDrafts.get(key)?.dirty,
      async resume(key, saved) {
        // The same list can already be visible here with its saved text.
        // Detach that text before the load routine snapshots the editor.
        rememberEditorDraft();
        if (!editorDrafts.get(key)?.dirty) {
          if (editorListKey === key) editorListKey = null;
          restoreDraft(key, saved);
        }
        markRecoveredDrafts();
        document.getElementById("fastdork-tab-1").click();
        if (selectOptionByValue(UI.listTab2, key)) await loadSelectedDorkListContent();
      },
    });
    setupEventListeners();
    const isPanel = !editorTab && !document.documentElement.classList.contains("fastdork-popup");
    setupExtensionMessageListener(isPanel ? (await chrome.windows.getCurrent()).id : null);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.sidePanelEnabled) {
        setSidePanelToggleState(changes.sidePanelEnabled.newValue === true);
      }
      if (area === "local" && changes.saveTargetCheckboxState &&
          changes.saveTargetCheckboxState.newValue !== true) UI.saveCheckbox.checked = false;
    });
    // A standalone tab is a local editor, independent from the popup and panel.
    if (editorTab) {
      document.title = labelForUI("FastDork · List editor");
      showDorkList({ focusTextarea: false });
      return;
    }
    console.log("[Initialize] Core UI loaded and listeners set.");
    let initialSwitchDone = false;
    let processedFinishedState = false;
    isCurrentlyAutoImporting = false; // Reset flags on popup open initially
    isImportPaused = false;

    // --- 1. Check Auto-Import Finished State ---
    console.log("[Initialize] Checking AUTO-IMPORT FINISHED state...");
    try {
      const sessionData = await chrome.storage.session.get([
        IMPORT_JUST_FINISHED_KEY,
        LAST_AUTO_IMPORT_LIST_KEY,
      ]);
      const importJustFinished = sessionData[IMPORT_JUST_FINISHED_KEY] === true;
      const lastAutoImportListKey = sessionData[LAST_AUTO_IMPORT_LIST_KEY];
      if (importJustFinished) {
        processedFinishedState = true;
        initialSwitchDone = true;
        setManualImportButtonState(false, false);
          if (
            lastAutoImportListKey &&
            UI.listTab2 &&
            selectOptionByValue(UI.listTab2, lastAutoImportListKey)
          ) {
            await loadSelectedDorkListContent();
            scrollPayloadToBottom();
          }
        showDorkList();
        const replayedImportActivity = await consumeLastImportActivity(
          "auto-complete"
        );
        if (!replayedImportActivity) {
          showImportStatus("Auto-import complete");
        }
        await chrome.storage.session.remove([
          IMPORT_JUST_FINISHED_KEY,
          LAST_AUTO_IMPORT_LIST_KEY,
        ]);
      }
    } catch (e) {
      console.warn("[Initialize] Could not process auto-import finished state:", e);
    }

    // --- 2. Check Manual Import Finished State ---
    if (!initialSwitchDone && !processedFinishedState) {
      console.log("[Initialize] Checking MANUAL IMPORT FINISHED state...");
      try {
        const sessionDataManual = await chrome.storage.session.get([
          MANUAL_IMPORT_JUST_FINISHED_KEY,
          LAST_MANUAL_IMPORT_LIST_KEY,
        ]);
        const manualImportJustFinished =
          sessionDataManual[MANUAL_IMPORT_JUST_FINISHED_KEY] === true;
        const lastManualImportListKey =
          sessionDataManual[LAST_MANUAL_IMPORT_LIST_KEY];
        if (manualImportJustFinished) {
          processedFinishedState = true;
          initialSwitchDone = true;
          setManualImportButtonState(false, false);
          if (
            lastManualImportListKey &&
            UI.listTab2 &&
            selectOptionByValue(UI.listTab2, lastManualImportListKey)
          ) {
            await loadSelectedDorkListContent();
            scrollPayloadToBottom();
          }
          showDorkList();
          const replayedImportActivity = await consumeLastImportActivity("manual-complete");
          if (!replayedImportActivity) {
            showImportStatus("0 imported");
          }
          await chrome.storage.session.remove([
            MANUAL_IMPORT_JUST_FINISHED_KEY,
            LAST_MANUAL_IMPORT_LIST_KEY,
          ]);
        }
      } catch (e) {
        console.warn("[Initialize] Could not process manual import finished state:", e);
      }
    }

    // --- 3. Check Manual Import CONTEXT ---
    if (!initialSwitchDone && !processedFinishedState) {
      console.log("[Initialize] Checking MANUAL import CONTEXT state...");
      try {
        initialSwitchDone = await initializeImportButtonLogic(true, {
          switchToEditList: true,
        });
      } catch (e) {
        console.warn("[Initialize] Could not initialize manual import context:", e);
      }
    }

    // --- 4. Set initial button state & Update Tab 1 Counter ---
    if (!initialSwitchDone) {
      // Apply initial state if no switch happened (will be updated by popupOpened message later)
      setManualImportButtonState(false, false); // Assume inactive initially
      await updateDorkCounter(UI.listTab1?.value);
    } else {
      // State was set by finished handlers or will be set by popupOpened message
      await updateDorkCounter(UI.listTab1?.value);
    }

    console.log("[Initialize] Sending final popupOpened message.");
    try {
      await chrome.runtime.sendMessage({
        action: "popupOpened",
        preserveCompletionIcon: processedFinishedState,
      });
      await refreshImportStateFromBackground("popup-open");
      if (!processedFinishedState) {
        await consumeLastImportActivity("popup-open");
      }
    } catch (e) {
      console.warn("[Initialize] Failed to send popupOpened:", e);
      await refreshImportStateFromBackground("popup-open-fallback");
      if (!processedFinishedState) {
        await consumeLastImportActivity("popup-open-fallback");
      }
    }

    console.log("--- FastDork Initializing END ---");
  }

  function setupEventListeners() {
    console.log("[setupEventListeners] Setting up standard UI listeners...");
    UI.goButton?.addEventListener("click", handleGoButtonClick);
    UI.saveCheckbox.addEventListener("change", () => saveCurrentOptions(true));
    document.getElementById("restoreDataButton").addEventListener("click", () =>
      chrome.tabs.create({ url: chrome.runtime.getURL("restore.html") }));
    UI.discardDraft.addEventListener("click", discardSelectedDraft);
    UI.selectModTab1?.addEventListener("change", async () => {
      hideErrorTab1();
      await updateDorkCounter(UI.listTab1?.value);
      if (UI.targetTab1) {
        UI.targetTab1.placeholder =
          UI.selectModTab1.value === "1"
            ? labelForUI("Dork with $target or $t placeholder")
            : "example.com";
      }
      if (UI.saveCheckbox?.checked) await saveCurrentOptions();
    });
    UI.searchengineSelect?.addEventListener("change", async () => {
      hideErrorTab1();
      await updateDorkCounter(UI.listTab1?.value);
      if (UI.saveCheckbox?.checked) await saveCurrentOptions();
    });
    UI.listTab1?.addEventListener("change", async function () {
      updateListTitle(this);
      hideErrorTab1();
      await updateDorkCounter(this.value);
      if (UI.saveCheckbox?.checked) await saveCurrentOptions();
    });
    UI.targetTab1?.addEventListener("input", async () => {
      hideErrorTab1(UI.targetTab1);
      await updateDorkCounter(UI.listTab1?.value);
    });
    UI.targetTab1?.addEventListener("blur", async () => {
      if (UI.saveCheckbox?.checked) await saveCurrentOptions();
    });
    document
      .getElementById("save")
      ?.addEventListener("click", saveDorkListContent);
    document
      .getElementById("clear")
      ?.addEventListener("click", clearPayloadInput);
    document
      .getElementById("paste")
      ?.addEventListener("click", pasteFromClipboard);
    document
      .getElementById("clipboard")
      ?.addEventListener("click", copyToClipBoard);
    document
      .getElementById("links")
      ?.addEventListener("click", handleExtractJsEndpoints);
    UI.listTab2?.addEventListener("change", () => {
      UI.editorImportStatus.textContent = "";
      console.log("[listTab2 change listener] Fired.");
      hideErrorTab1();
      hideModal();
      loadSelectedDorkListContent();
    });
    function onEditorInput() {
      const status = document.querySelector("#fastdork-panel-1 .sucessCheck");
      if (status.dataset.kind === "success" && status.textContent) status.textContent = "";
      rememberEditorDraft();
      updatePayloadLineCount();
    }
    UI.editorTools = globalThis.FastDorkEditor.bind(UI, {
      currentDraft: () => !isEditorLoading && UI.listTab2.value === editorListKey
        ? editorDrafts.get(editorListKey) : null,
      onEdit: onEditorInput, syncScroll: syncPayloadLineNumbersScroll,
    });
    UI.payloadInput?.addEventListener("input", onEditorInput);
    UI.payloadInput?.addEventListener("scroll", syncPayloadLineNumbersScroll);
    new ResizeObserver(syncPayloadLineNumbersScroll).observe(UI.payloadInput);
    UI.payloadInput?.addEventListener("focusout", event => {
      if (!event.relatedTarget?.closest?.(".editor-tools, .editor-toolbar, .editor-top-row")) removeEmptyPayloadLines();
    });
    updatePayloadLineCount();
    updatePayloadUpdatedAt();
    UI.settingsGithubLink?.addEventListener("click", () =>
      chrome.tabs.create({ url: "https://github.com/SKVNDR/FastDork" })
    );
    UI.settingsExploitDbLink?.addEventListener("click", () =>
      chrome.tabs.create({
        url: "https://www.exploit-db.com/google-hacking-database",
      })
    );
    UI.settingsResetButton?.addEventListener("click", handleResetAllData);
    UI.sidePanelToggle?.addEventListener("change", handleSidePanelToggleChange);
    UI.btnGoToListSettings?.addEventListener("click", () => {
      if (UI.initialSettingsView) UI.initialSettingsView.style.display = "none";
      if (UI.siteSettingsContainer)
        UI.siteSettingsContainer.style.display = "none";
      if (UI.listSettingsContainer)
        UI.listSettingsContainer.style.display = "block";
      hideModal();
      syncActiveTabHeight();
      UI.library.open();
      UI.listSettingsContainer.querySelector(".back-settings").focus();
    });
    UI.btnGoToSiteSettings?.addEventListener("click", async () => {
      if (UI.initialSettingsView) UI.initialSettingsView.style.display = "none";
      if (UI.listSettingsContainer)
        UI.listSettingsContainer.style.display = "none";
      if (UI.siteSettingsContainer)
        UI.siteSettingsContainer.style.display = "block";
      hideModal();
      UI.siteSettingsContainer.querySelector(".back-settings").focus();
      await loadAndDisplayUserSiteSelectors();
      syncActiveTabHeight();
    });
    UI.library = createLibraryView({
      async select(key) {
        if (selectOptionByValue(UI.listTab2, key)) await loadSelectedDorkListContent();
      },
      create: createDorkList, remove: deleteDorkList, request: sendListRequest,
      report: showModal, notify: showSuccessAnimation,
      hasDraft: key => editorDrafts.get(key)?.dirty,
      refresh: () => loadAndPopulateLists(true),
      async renamed(oldKey, newKey) {
        const active = editorListKey === oldKey && !editorDrafts.get(oldKey)?.dirty;
        const remembered = [UI.listTab1, UI.autoImportResultList].filter(field => field?.value === oldKey);
        if (active) {
          editorListKey = null;
          editorDrafts.delete(oldKey);
        }
        await loadAndPopulateLists(true);
        for (const field of remembered) selectOptionByValue(field, newKey);
        if (active && selectOptionByValue(UI.listTab2, newKey)) await loadSelectedDorkListContent();
      },
    });
    UI.library.render(UI.libraryRows || []);
    updateEditorControls();
    setupAppearance(() => isEditorLoading || isEditorSaving || [...editorDrafts.values()].some(draft => draft.dirty) ||
      (UI.targetTab1.value.trim() && !UI.saveCheckbox.checked));
    for (const back of document.querySelectorAll(".back-settings")) {
      back.addEventListener("click", () => {
        const opener = UI.listSettingsContainer.contains(back)
          ? UI.btnGoToListSettings : UI.btnGoToSiteSettings;
        resetSettingsTabView();
        opener?.focus();
      });
    }
    UI.btnAddSiteConfig?.addEventListener("click", () => {
      const configPageUrl = chrome.runtime.getURL("siteconfig.html");
      chrome.tabs.create({ url: configPageUrl, active: true });
    });
    UI.dorkOptionsProceed?.addEventListener("click", handleProceedDorkOptions);
    UI.dorkOptionsCancel?.addEventListener("click", hideDorkOptionsModal);
    document.getElementById("closeTabSettings")?.addEventListener("click", hideDorkOptionsModal);
    UI.autoImportCheckbox?.addEventListener(
      "change",
      validateDorkOptionsModal
    );
    UI.autoImportResultList?.addEventListener("change", () => {
      updateListTitle(UI.autoImportResultList);
      validateDorkOptionsModal();
    });
    console.log("[setupEventListeners] Standard UI listeners setup complete.");

    UI.resumeImportBtn?.addEventListener("click", () => {
      if (isImportPaused) {
        console.log(
          "Resume Import button clicked. Sending message to background."
        );
        hideModal(UI.settingsModal);

        chrome.runtime.sendMessage({ type: "RESUME_IMPORT" }, (response) => {
          if (chrome.runtime.lastError) {
            const errorMsg = chrome.runtime.lastError.message;
            console.error("Error sending RESUME_IMPORT:", errorMsg);
            if (
              errorMsg.includes("Could not establish connection") ||
              errorMsg.includes("Receiving end does not exist")
            ) {
              console.warn(
                "Could not send resume message (background likely closed or reloaded). State might be inconsistent."
              );
              isImportPaused = false;
              isCurrentlyAutoImporting = false;
              setManualImportButtonState(false, false);
            } else {
              showModal(`Error resuming: ${errorMsg}`);
              setManualImportButtonState(
                isCurrentlyAutoImporting,
                isImportPaused
              );
            }
          }
          else {
            console.log("RESUME_IMPORT message sent.");
          }
        });
      } else {
        console.warn("Resume button clicked, but not in a paused state.");
      }
    });
  }

  function setManualImportButtonState(isImportActive, isPaused = false) {
    if (!UI.importBtn || !UI.resumeImportBtn) return;

    console.log(
      `[setManualImportButtonState] Setting state: Active=${isImportActive}, Paused=${isPaused}`
    );

    if (isPaused) {
      removeImportButtonClickListener();
      removeAutoImportStopClickListener();
      UI.importBtn.style.display = "none";
      UI.resumeImportBtn.style.display = "inline-block";
      UI.resumeImportBtn.textContent = labelForUI("Resume Import");
      UI.resumeImportBtn.disabled = false;
      UI.resumeImportBtn.title =
        "CAPTCHA detected. Solve it in the relevant tab, then click here to resume.";
      isCurrentlyAutoImporting = true;
      isImportPaused = true;
    } else if (isImportActive) {
      UI.importBtn.style.display = "inline-block";
      UI.resumeImportBtn.style.display = "none";
      UI.importBtn.textContent = labelForUI("Stop Auto Import");
      UI.importBtn.classList.add("import-button-disabled");
      UI.importBtn.title = labelForUI("Auto-import is running. Click to stop.");
      ensureAutoImportStopClickListener();
      isCurrentlyAutoImporting = true;
      isImportPaused = false;
    } else {
      removeAutoImportStopClickListener();
      UI.resumeImportBtn.style.display = "none";
      isCurrentlyAutoImporting = false;
      isImportPaused = false;
      const contextKey = UI.importBtn.dataset.contextKey;
      if (contextKey) {
        let originalText = "Import";
        let originalTitle = "Import data from current page";
        let simpleName = contextKey;
        const domainParts = contextKey.split(".");
        if (domainParts.length >= 2)
          simpleName = domainParts[domainParts.length - 2];
        simpleName = simpleName.charAt(0).toUpperCase() + simpleName.slice(1);
        originalText = french ? `Importer de ${simpleName}` : `Import from ${simpleName}`;
        originalTitle = french ? `Importer les données de ${contextKey}` : `Import data using "${contextKey}" configuration`;

        UI.importBtn.textContent = truncateText(originalText, 34);
        UI.importBtn.title = originalTitle;
        UI.importBtn.style.display = "inline-block";
        UI.importBtn.classList.remove("import-button-disabled");
      } else {
        UI.importBtn.style.display = "none";
        UI.importBtn.textContent = labelForUI("Import");
        UI.importBtn.title = "";
        UI.importBtn.classList.remove("import-button-disabled");
      }
    }
  }
  try {
    await initialize();
    globalThis.showFastDorkReleaseNotice?.();
  } catch (error) {
    showModal(french ? "Ouverture impossible. Ferme puis rouvre l’extension."
      : "Could not open FastDork. Close and reopen the extension to retry.");
  }
  console.log("--- FastDork.js: DOMContentLoaded END ---");

  async function saveImportListPreference() {
    if (!UI.importBtn || !UI.listTab2) return;

    const domainKey = UI.importBtn.dataset.contextKey;
    const selectedListKey = UI.listTab2.value;

    if (!domainKey) {
      console.warn(
        "[saveImportListPreference] Could not find domainKey on button."
      );
      return;
    }

    if (selectedListKey && selectedListKey !== "0") {
      const storageLookupKey = `tab2Save-${domainKey}`;
      try {
        await updateViewData({ kind: "selection", key: storageLookupKey, list: selectedListKey });
        console.log(
          `[saveImportListPreference] Saved list preference for ${domainKey}: ${selectedListKey}`
        );
      } catch (error) {
        console.error(
          `[saveImportListPreference] Error saving list preference for ${domainKey}:`,
          error
        );
      }
    } else {
      console.log(
        `[saveImportListPreference] No valid list selected, preference not saved for ${domainKey}.`
      );
    }
  }

  function validateDorkOptionsModal() {
    if (
      !UI.autoImportCheckbox ||
      !UI.autoImportResultList ||
      !UI.dorkOptionsProceed
    ) {
      return;
    }

    const isAutoImportChecked = UI.autoImportCheckbox.checked;
    const isListSelected = UI.autoImportResultList.value !== "0";
    let proceedEnabled = true;
    let listInvalid = false;

    if (isAutoImportChecked && !isListSelected) {
      proceedEnabled = false;
      listInvalid = true;
    }

    UI.dorkOptionsProceed.disabled = !proceedEnabled;
    setFieldError(UI.autoImportResultList, listInvalid);

    if (proceedEnabled) {
      UI.dorkOptionsProceed.classList.remove("disabled-button");
    } else {
      UI.dorkOptionsProceed.classList.add("disabled-button");
    }
  }
}); // --- End Single Top-Level DOMContentLoaded Listener ---
