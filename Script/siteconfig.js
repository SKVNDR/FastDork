// Public build: keep warnings/errors visible, silence development logs.
(() => {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
})();

// Script/site_config.js

document.addEventListener("DOMContentLoaded", async () => {
  const label = globalThis.fdLabel ?? (value => value);
  const french = document.documentElement?.lang === "fr";
  // --- Constants ---
  const STORAGE_KEYS = {
    USER_SELECTORS: "userSiteSelectors",
    DEFAULT_SELECTORS: "defaultSiteSelectors",
    RESET_REVISION: "dataResetRevision",
  };

  // --- UI Element References ---
  const form = document.getElementById("siteConfigForm");
  const hiddenDomainInput = document.getElementById("siteConfigHiddenDomain");
  const domainInput = document.getElementById("siteDomainInput");
  const useInSearchEngineCheckbox = document.getElementById(
    "siteUseInSearchEngine"
  );
  const searchEngineFieldsDiv = document.getElementById("searchEngineFields");
  const baseUrlInput = document.getElementById("siteBaseUrlInput");
  const defaultParamsInput = document.getElementById("siteDefaultParamsInput");
  const linkSelectorInput = document.getElementById("siteLinkSelectorInput");
  const nextPageSelectorInput = document.getElementById(
    "siteNextPageSelectorInput"
  );
  const dataTypeInput = document.getElementById("siteDataTypeInput");
  const matchPatternsInput = document.getElementById("siteMatchPatterns");
  const matchPatternsFieldsDiv = document.getElementById("matchPatternsFields");
  const captchaUrlPatternsInput = document.getElementById(
    "siteCaptchaUrlPatterns"
  );
  const captchaTextPatternsInput = document.getElementById(
    "siteCaptchaTextPatterns"
  );
  const captchaSelectorsInput = document.getElementById("siteCaptchaSelectors");
  const modalTitle = document.getElementById("modalTitle");
  const saveButton = document.getElementById("btnSaveSiteConfig");
  const closeButton = document.getElementById("btnCloseConfigTab");
  const deleteButton = document.getElementById("btnDeleteSiteConfigModal");
  const reloadButton = document.getElementById("btnReloadSiteConfig");
  const errorElement = document.querySelector(".modal-error");

  // --- Initial Setup ---
  const urlParams = new URLSearchParams(window.location.search);
  let domainToEdit = urlParams.get("edit");
  let isEditing = !!domainToEdit;
  let loadedUserConfig = null;
  let loadedDefaultConfig = null;
  let loadedConfig = {};
  let loadedResetRevision = null;
  let configReady = false;
  let configBusy = false;
  let disabledControls = [];
  let conflictDomain = null;

  // --- Helper Functions ---

  function showConfigMessage(message, status) {
    message = label(message);
    if (errorElement) {
      errorElement.textContent = message;
      errorElement.dataset.status = status;
      errorElement.style.display = "block";
      window.scrollTo(0, 0); // Scroll to top to make error visible
    } else {
      alert(message);
    }
  }

  function showConfigError(message) {
    showConfigMessage(message, "error");
  }

  function hideConfigError() {
    if (errorElement) {
      errorElement.style.display = "none";
      errorElement.textContent = "";
    }
  }

  function isValidSelector(selector) {
    if (!selector || typeof selector !== "string") return false;
    try {
      document.createDocumentFragment().querySelector(selector);
      return true;
    } catch (e) {
      return false;
    }
  }

  // Keep the existing fallback order while preserving commas inside native CSS
  // functions, attribute values, escaped identifiers, and comments.
  function parseSelectorList(value) {
    const selectors = [];
    let start = 0;
    let depth = 0;
    let quote = null;
    let comment = false;
    for (let i = 0; i < value.length; i++) {
      const char = value[i];
      if (comment) {
        if (char === "*" && value[i + 1] === "/") {
          comment = false;
          i++;
        }
      } else if (char === "\\") {
        i++;
      } else if (quote) {
        if (char === quote) quote = null;
      } else if (char === "/" && value[i + 1] === "*") {
        comment = true;
        i++;
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === "(" || char === "[") {
        depth++;
      } else if (char === ")" || char === "]") {
        depth--;
      } else if (char === "," && depth === 0) {
        selectors.push(value.slice(start, i).trim());
        start = i + 1;
      }
    }
    selectors.push(value.slice(start).trim());
    return selectors.filter(Boolean);
  }

  function getOwnConfig(configs, domain) {
    return Object.prototype.hasOwnProperty.call(configs, domain)
      ? structuredClone(configs[domain])
      : null;
  }

  function setConfigBusy(busy) {
    const wasBusy = configBusy;
    configBusy = busy;
    if (busy && !wasBusy) {
      disabledControls = Array.from(
        form.querySelectorAll("input, select, textarea")
      ).map((control) => [control, control.disabled]);
      disabledControls.forEach(([control]) => { control.disabled = true; });
    } else if (!busy) {
      disabledControls.forEach(([control, disabled]) => {
        control.disabled = disabled;
      });
      disabledControls = [];
      updateFieldVisibility(useInSearchEngineCheckbox.checked);
    }
    saveButton.disabled = busy || !configReady;
    deleteButton.disabled = busy || !configReady;
    if (reloadButton) reloadButton.disabled = busy;
  }

  async function mutateConfiguration(domain, operation, config) {
    const response = await chrome.runtime.sendMessage({
      action: "mutateSiteConfiguration",
      domain,
      operation,
      expectedUserConfig: loadedUserConfig,
      expectedDefaultConfig: loadedDefaultConfig,
      expectedResetRevision: loadedResetRevision,
      ...(operation === "save" ? { config } : {}),
    });
    if (!response?.success) {
      if (response?.code === "SITE_CONFIG_CONFLICT") {
        conflictDomain = domain;
        if (reloadButton) reloadButton.hidden = false;
        throw new Error(french
          ? "Les réglages ont changé ailleurs. Tes modifications sont conservées. Recharge la version enregistrée avant de réessayer."
          : "This site's settings changed in another view. Your edits are kept. " +
          "Reload the saved configuration before trying again."
        );
      }
      throw new Error(response?.error || "Could not update the configuration.");
    }
    return response;
  }

  function parseLineList(value) {
    return String(value || "")
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  function formatLineList(value) {
    return Array.isArray(value) ? value.filter(Boolean).join("\n") : "";
  }

  function getListWithDefault(config, defaultConfig, key) {
    // An empty array records a deliberate edit. Only missing values inherit.
    if (Array.isArray(config?.[key])) return config[key];
    return Array.isArray(defaultConfig?.[key]) ? defaultConfig[key] : [];
  }

  function parseBaseUrl(value) {
    if (!/^https?:\/\/[^/]/i.test(value) || /[\\\s]/.test(value)) return null;
    try {
      const url = new URL(value);
      if (!url.hostname || url.username || url.password) return null;
      return url;
    } catch {
      return null;
    }
  }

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

  /** Updates visibility of conditional fields based on 'Use as Search Engine' checkbox */
  function updateFieldVisibility(isChecked) {
    if (searchEngineFieldsDiv) {
      searchEngineFieldsDiv.style.display = isChecked ? "block" : "none";
    }
    if (matchPatternsFieldsDiv) {
      matchPatternsFieldsDiv.style.display = isChecked ? "none" : "block";
    }
    // A hidden invalid input must never prevent a visible form from submitting.
    baseUrlInput.disabled = configBusy || !isChecked;
    baseUrlInput.required = isChecked;
    defaultParamsInput.disabled = configBusy || !isChecked;
    matchPatternsInput.disabled = configBusy || isChecked;
  }

  // --- Load Data For Editing ---
  async function loadConfigForEditing() {
    if (!isEditing || !domainToEdit) {
      return false;
    }
    modalTitle.textContent = french ? `Modifier le site · ${domainToEdit}` : `Edit Configuration: ${domainToEdit}`;
    domainInput.value = domainToEdit;
    domainInput.disabled = true; // Prevent changing domain during edit
    hiddenDomainInput.value = domainToEdit; // Store original domain
    deleteButton.style.display = "inline-block"; // Show delete/reset button
    configReady = false;
    setConfigBusy(true);

    try {
      const data = await getStorageData([
        STORAGE_KEYS.USER_SELECTORS,
        STORAGE_KEYS.DEFAULT_SELECTORS,
        STORAGE_KEYS.RESET_REVISION,
      ]);

      const userConfigs = data[STORAGE_KEYS.USER_SELECTORS] || {};
      const defaultConfigs = data[STORAGE_KEYS.DEFAULT_SELECTORS] || {};

      const userConfig = getOwnConfig(userConfigs, domainToEdit);
      const defaultConfigData = getOwnConfig(defaultConfigs, domainToEdit);
      const config = userConfig ?? defaultConfigData;

      if (config) {
        loadedUserConfig = userConfig;
        loadedDefaultConfig = defaultConfigData;
        loadedConfig = structuredClone(config);
        loadedResetRevision = data[STORAGE_KEYS.RESET_REVISION] ?? null;
        conflictDomain = null;
        if (reloadButton) reloadButton.hidden = true;
        // Populate form fields
        baseUrlInput.value = config.baseUrl || "";
        linkSelectorInput.value = Array.isArray(config.linkSelectors)
          ? config.linkSelectors.join(", ")
          : config.linkSelector || "";
        const nextPageValue = Array.isArray(config.nextPageSelectors)
          ? config.nextPageSelectors.join(", ")
          : config.nextPageSelector || "";
        nextPageSelectorInput.value = nextPageValue;
        dataTypeInput.value = config.dataType || "href";
        defaultParamsInput.value = config.defaultParams || "";
        if (captchaUrlPatternsInput) {
          captchaUrlPatternsInput.value = formatLineList(
            getListWithDefault(config, defaultConfigData, "captchaUrlPatterns")
          );
        }
        if (captchaTextPatternsInput) {
          captchaTextPatternsInput.value = formatLineList(
            getListWithDefault(config, defaultConfigData, "captchaTextPatterns")
          );
        }
        if (captchaSelectorsInput) {
          captchaSelectorsInput.value = formatLineList(
            getListWithDefault(config, defaultConfigData, "captchaSelectors")
          );
        }

        if (matchPatternsInput) {
          matchPatternsInput.value = formatLineList(
            getListWithDefault(config, defaultConfigData, "matchPatterns")
          );
        }

        useInSearchEngineCheckbox.checked = config.useInEngineSelect === true;
        updateFieldVisibility(useInSearchEngineCheckbox.checked);

        // Configure Delete/Reset button text and title based on config source
        if (!defaultConfigData) {
          deleteButton.textContent = label("Delete Custom");
          deleteButton.title = french ? `Supprimer les réglages personnalisés de ${domainToEdit}.` : `Delete the custom configuration for ${domainToEdit}.`;
        } else if (userConfig) {
          deleteButton.textContent = label("Reset to Default");
          deleteButton.title = french ? `Rétablir les réglages par défaut de ${domainToEdit}.` : `Remove custom overrides for ${domainToEdit} and revert to default settings.`;
        } else {
          // This case means we loaded default data because no user data exists
          deleteButton.textContent = label("Reset to Default");
          deleteButton.title = french ? `Rétablir les valeurs par défaut de ${domainToEdit}.` : `Reset fields to default values for ${domainToEdit}.`;
        }
        configReady = true;
        return true;
      } else {
        showConfigError(french ? `Aucun réglage trouvé pour ${domainToEdit}.` : `Configuration data not found for: ${domainToEdit}`);
      }
    } catch (e) {
      showConfigError(french ? `Impossible de charger les réglages. ${e.message}` : `Error loading configuration: ${e.message}`);
    } finally {
      setConfigBusy(false);
    }
    deleteButton.style.display = "none";
    conflictDomain = domainToEdit;
    if (reloadButton) reloadButton.hidden = false;
    return false;
  }

  // --- Save Configuration ---
  async function saveConfiguration() {
    if (configBusy || !configReady) return false;
    hideConfigError();
    if (!form.reportValidity()) return false;
    let isValid = true;
    const domain = domainInput.value
      .trim()
      .toLowerCase()
      .replace(/^www\./, ""); // Normalize domain
    const originalDomain = hiddenDomainInput.value
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
    const baseUrl = baseUrlInput.value.trim();
    const linkSelectorsRaw = linkSelectorInput.value.trim();
    const nextPageSelectorsRaw = nextPageSelectorInput.value.trim();
    const dataType = dataTypeInput.value || "href";
    const defaultParams = defaultParamsInput.value.trim();
    const useInEngineSelect = useInSearchEngineCheckbox.checked;
    const matchPatternsRaw = matchPatternsInput.value.trim();
    const captchaUrlPatternsRaw = captchaUrlPatternsInput?.value.trim() || "";
    const captchaTextPatternsRaw = captchaTextPatternsInput?.value.trim() || "";
    const captchaSelectorsRaw = captchaSelectorsInput?.value.trim() || "";

    // --- Input Validations ---
    if (!domain) {
      isValid = false;
      showConfigError("Domain cannot be empty.");
    } else if (
      domain.length > 253 ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)
    ) {
      isValid = false;
      showConfigError("Invalid domain format (e.g., example.com).");
    }
    const urlObject = useInEngineSelect ? parseBaseUrl(baseUrl) : null;
    if (useInEngineSelect && baseUrl && !urlObject) {
      isValid = false;
      showConfigError(
        "Enter a valid HTTP or HTTPS Base URL without credentials."
      );
    }
    if (useInEngineSelect && !baseUrl) {
      isValid = false;
      showConfigError(
        "Base URL is required if 'Use as Search Engine' is checked."
      );
    }
    if (!linkSelectorsRaw) {
      isValid = false;
      showConfigError("Link Selector(s) cannot be empty.");
    }

    const linkSelectorsArray = parseSelectorList(linkSelectorsRaw);
    if (linkSelectorsRaw && !isValidSelector(linkSelectorsRaw)) {
      isValid = false;
      showConfigError("One or more Link Selectors are invalid CSS.");
    }

    const nextPageSelectorsArray = parseSelectorList(nextPageSelectorsRaw);
    if (nextPageSelectorsRaw && !isValidSelector(nextPageSelectorsRaw)) {
      isValid = false;
      document.getElementById("siteAdvanced").open = true;
      showConfigError("One or more Next Page Selectors are invalid CSS.");
    }

    const captchaUrlPatternsArray = parseLineList(captchaUrlPatternsRaw);
    const captchaTextPatternsArray = parseLineList(captchaTextPatternsRaw);
    const captchaSelectorsArray = parseLineList(captchaSelectorsRaw);
    if (captchaSelectorsArray.some((s) => !isValidSelector(s))) {
      isValid = false;
      document.getElementById("siteAdvanced").open = true;
      showConfigError("One or more CAPTCHA Selectors are invalid CSS.");
    }

    if (!isValid) return false;

    if (isEditing && domain !== originalDomain) {
      // Should not happen due to disabled input, but double-check
      showConfigError(
        french ? `Le domaine ${originalDomain} ne peut pas être modifié.` : `Cannot change domain name during edit. Original: ${originalDomain}`
      );
      return false;
    }

    // Keep an explicitly cleared list intact on an unrelated edit.
    const matchPatternsArray = parseLineList(matchPatternsRaw);
    if (urlObject && (baseUrl !== loadedConfig.baseUrl || !Array.isArray(loadedConfig.matchPatterns))) {
      let path = urlObject.pathname;
      if (path !== "/" && path.endsWith("/")) path = path.slice(0, -1);
      const derivedPattern = urlObject.origin + path;
      const alreadyExists = matchPatternsArray.some(
        (existing) => existing.toLowerCase() === derivedPattern.toLowerCase()
      );
      if (!alreadyExists) matchPatternsArray.push(derivedPattern);
    }

    // Inactive URL controls leave the saved values untouched.
    const newConfig = {
      ...structuredClone(loadedConfig),
      linkSelectors: linkSelectorsArray,
      dataType,
      useInEngineSelect,
      matchPatterns: matchPatternsArray,
      nextPageSelectors: nextPageSelectorsArray,
      captchaUrlPatterns: captchaUrlPatternsArray,
      captchaTextPatterns: captchaTextPatternsArray,
      captchaSelectors: captchaSelectorsArray,
    };
    if (useInEngineSelect) {
      newConfig.baseUrl = baseUrl;
      if (defaultParams) newConfig.defaultParams = defaultParams;
      else delete newConfig.defaultParams;
    }

    // --- Save to Storage ---
    try {
      setConfigBusy(true);
      saveButton.textContent = label("Saving...");
      await mutateConfiguration(domain, "save", newConfig);
      alert(label("Configuration Saved!"));
      window.close();
      return true;
    } catch (error) {
      showConfigError(french ? `Échec de l’enregistrement. ${error.message}` : `Failed to save configuration: ${error.message}`);
      return false;
    } finally {
      setConfigBusy(false);
      saveButton.textContent = label("Save Configuration");
    }
  }

  // --- Delete/Reset Configuration ---
  async function deleteOrResetConfiguration() {
    if (configBusy || !configReady) return false;
    const domain = hiddenDomainInput.value.trim().toLowerCase().replace(/^www\./, "");
    if (!domain) {
      showConfigError("Cannot delete/reset: No domain specified.");
      return false;
    }
    const hasUserConfig = loadedUserConfig !== null;
    const hasDefaultConfig = loadedDefaultConfig !== null;
    if (!hasUserConfig && !hasDefaultConfig) {
      showConfigError(french ? `Aucun réglage enregistré pour « ${domain} ».` : `No saved configuration exists for "${domain}".`);
      return false;
    }
    let message = "Reload the saved configuration? Unsaved changes in this form will be discarded.";
    if (hasUserConfig && hasDefaultConfig) {
      message = french
        ? `Supprimer les réglages personnalisés de « ${domain} » et rétablir les valeurs par défaut ?`
        : `Remove your custom settings for "${domain}" and restore the default configuration?`;
    } else if (hasUserConfig) {
      message = french
        ? `Supprimer définitivement les réglages personnalisés de « ${domain} » ?`
        : `Permanently delete the custom configuration for "${domain}"? This cannot be undone.`;
    }
    if (!confirm(label(message))) return false;

    setConfigBusy(true);
    deleteButton.textContent = label("Processing...");
    try {
      if (hasUserConfig) await mutateConfiguration(domain, "delete");
      if (hasDefaultConfig) {
        if (!(await loadConfigForEditing())) return false;
        showConfigMessage(
          hasUserConfig ? "Default configuration restored." : "Saved configuration reloaded.",
          "success"
        );
      } else {
        configReady = false;
        alert(label("Custom configuration deleted!"));
        window.close();
      }
      return true;
    } catch (error) {
      showConfigError(french ? `Impossible de modifier les réglages. ${error.message}` : `Failed to update configuration: ${error.message}`);
      return false;
    } finally {
      setConfigBusy(false);
      deleteButton.textContent = label(loadedDefaultConfig !== null
        ? "Reset to Default"
        : "Delete Custom");
    }
  }

  async function reloadSavedConfiguration() {
    if (configBusy || !conflictDomain) return;
    if (!confirm(label("Reload the saved configuration? Your unsaved edits will be discarded."))) return;
    domainToEdit = conflictDomain;
    isEditing = true;
    hideConfigError();
    if (await loadConfigForEditing()) showConfigMessage("Saved configuration reloaded.", "success");
  }

  // --- Event Listeners ---
  closeButton?.addEventListener("click", () => window.close());
  deleteButton?.addEventListener("click", deleteOrResetConfiguration);
  reloadButton?.addEventListener("click", reloadSavedConfiguration);
  form?.addEventListener("submit", (event) => { event.preventDefault(); saveConfiguration(); });

  if (useInSearchEngineCheckbox) {
    useInSearchEngineCheckbox.addEventListener("change", (event) => {
      updateFieldVisibility(event.target.checked);
      // Hide error related to Base URL requirement if checkbox is unchecked
      if (
        !event.target.checked &&
        errorElement?.textContent.includes(label("Base URL is required if 'Use as Search Engine' is checked."))
      ) {
        hideConfigError();
      }
    });
  }

  // Add focus listeners to inputs to hide errors on interaction
  [
    domainInput,
    baseUrlInput,
    linkSelectorInput,
    nextPageSelectorInput,
    matchPatternsInput,
    captchaUrlPatternsInput,
    captchaTextPatternsInput,
    captchaSelectorsInput,
    defaultParamsInput,
  ].forEach((input) => {
    input?.addEventListener("focus", hideConfigError);
  });

  // --- Initialization Logic ---
  if (isEditing) {
    await loadConfigForEditing(); // Load existing data if editing
  } else {
    // Setup for adding a new configuration
    modalTitle.textContent = label("Add New Site Configuration");
    domainInput.disabled = false;
    deleteButton.style.display = "none"; // No delete/reset for new configs
    dataTypeInput.value = "href"; // Default data type
    if (useInSearchEngineCheckbox) useInSearchEngineCheckbox.checked = false;
    updateFieldVisibility(false); // Start with importer fields shown
    setConfigBusy(true);
    try {
      const data = await getStorageData(STORAGE_KEYS.RESET_REVISION);
      loadedResetRevision = data[STORAGE_KEYS.RESET_REVISION] ?? null;
      configReady = true;
    } catch (error) {
      showConfigError(french ? `Impossible de charger les réglages. ${error.message}` : `Could not load configuration state: ${error.message}`);
    } finally {
      setConfigBusy(false);
    }
  }
}); // End DOMContentLoaded
