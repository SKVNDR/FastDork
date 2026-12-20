function backupText(en, fr) {
  return document.documentElement?.lang === "fr" ? fr : en;
}

function downloadFastDorkFile(file, filename) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  try {
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function downloadFastDorkText(name, text) {
  // Restored lists can have legacy names that are unsafe as filenames.
  const base = fdListNames.normalize(name);
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base);
  const stem = fdListNames.valid(base) && !reserved ? base : "FastDork";
  downloadFastDorkFile(new Blob([text], { type: "text/plain;charset=utf-8" }), stem + ".txt");
}

// Browser CSS parsing is shared by the export check and the restore preview.
function validateBackupSelectors(data) {
  const fragment = document.createDocumentFragment();
  for (const [domain, site] of Object.entries(data.userSiteSelectors || {})) {
    const links = site.linkSelectors ?? (site.linkSelector ? [site.linkSelector] : []);
    const next = site.nextPageSelectors ?? (site.nextPageSelector ? [site.nextPageSelector] : []);
    for (const selector of [...links, ...next, ...(site.captchaSelectors || [])]) {
      try { fragment.querySelector(selector); }
      catch { throw new Error(backupText("Check the CSS selectors for ", "Vérifie les sélecteurs CSS de ") + domain + "."); }
    }
  }
}

async function downloadFastDorkBackup({ full, status, beforeRestore = false }) {
  const preferenceKeys = new Set([
    "saveOption",
    "list-save-tab1",
    "saveTargetCheckboxState",
    "sidePanelEnabled",
    "userSiteSelectors",
  ]);
  const metadataPrefixes = ["listUpdatedAt-", "tab2Save-"];

  try {
    const storage = await chrome.storage.local.get(null);
    if (storage.pendingLocalDataReplacement) throw new Error("Data is being replaced.");
    if (full && storage.saveTargetCheckboxState !== true) {
      delete storage.saveOption;
      delete storage["list-save-tab1"];
    }
    const data = Object.fromEntries(
      Object.entries(storage).filter(([key]) =>
        key.startsWith("List-") ||
        (full && (preferenceKeys.has(key) || metadataPrefixes.some(prefix => key.startsWith(prefix))))
      )
    );
    const keys = Object.keys(data);
    if (!full && !keys.length) {
      status.dataset.status = "error";
      status.textContent = backupText("There are no saved lists to export.", "Aucune liste enregistrée à exporter.");
      return;
    }
    // A version 1 file containing only List- keys is reserved for list imports.
    if (full && keys.length && keys.every(key => key.startsWith("List-"))) {
      data.userSiteSelectors = {};
    }
    const exportedAt = new Date().toISOString();
    const backup = { format: "fastdork-backup", version: 1, exportedAt, data };
    const text = JSON.stringify(backup) + "\n";
    let warning = "";
    try {
      // Both pages use the same validation rules. The restore page is
      // authorized to request previews, the popup to validate exports.
      const action = beforeRestore ? "previewBackup" : "validateBackup";
      const result = await chrome.runtime.sendMessage({ action, text, mode: full ? "full" : "lists" });
      if (result?.success !== true) throw new Error(result?.error || backupText("Could not verify the file.", "Impossible de vérifier le fichier."));
      if (full) validateBackupSelectors(data);
    } catch (error) {
      if (!full) {
        status.dataset.status = "error";
        status.textContent = backupText("Lists were not exported. ", "Échec de l’export des listes. ") + error.message;
        return;
      }
      // Keep the user's personal copy when old settings need manual repair.
      warning = backupText(
        "The copy failed restore validation. Fix the settings and back up again before replacing your data. ",
        "Cette copie ne passe pas la validation. Corrige tes réglages puis réessaie avant de remplacer tes données. "
      ) + error.message;
    }
    const kind = beforeRestore ? "before-restore" : full ? "backup" : "lists";
    downloadFastDorkFile(new Blob([text], { type: "application/json" }),
      `fastdork-${kind}-${exportedAt.slice(0, 10)}.json`);
    status.dataset.status = warning ? "error" : "success";
    status.textContent = warning || (full
      ? backupText("Full backup started. Keep the file private.", "Téléchargement de la sauvegarde lancé. Garde ce fichier privé.")
      : backupText("Lists download started.", "Téléchargement des listes lancé."));
  } catch {
    status.dataset.status = "error";
    status.textContent = backupText("Could not export data. Please try again.", "Export impossible. Réessaie.");
  }
}

(() => {
  document.addEventListener("DOMContentLoaded", () => {
    const more = document.getElementById("settingsMoreMenu");
    // Close the popover before opening the reset dialog, so cancel returns
    // focus to its visible trigger instead of a hidden menu item.
    more?.addEventListener("click", event => {
      if (!event.target.closest('button:not([role="switch"])')) return;
      more.hidePopover();
      document.getElementById("settingsMoreButton").focus({ preventScroll: true });
    }, true);

    const button = document.getElementById("backupDataButton");
    const status = document.getElementById("backupDataStatus");
    const mode = document.getElementById("backupMode");
    const listsOnly = document.getElementById("backupListsOnly");
    const fullBackup = document.getElementById("backupFull");
    const menu = document.getElementById("exportMenu");
    const hint = document.getElementById("backupHint");
    if (!button || !status || !mode || !listsOnly || !fullBackup || !menu || !hint) return;

    const listHint = hint.textContent;
    function updateMode() {
      const full = fullBackup.checked;
      button.textContent = full ? backupText("Full backup", "Sauvegarde complète") : backupText("Export lists", "Exporter les listes");
      hint.textContent = full ? backupText("May include saved target and site settings.", "Peut inclure la cible enregistrée et les réglages des sites.") : listHint;
    }
    function resetMode() {
      listsOnly.checked = true;
      updateMode();
    }
    resetMode();
    menu.addEventListener("beforetoggle", event => {
      if (event.newState === "closed") resetMode();
    });
    mode.addEventListener("change", () => {
      updateMode();
      status.hidden = true;
    });

    button.addEventListener("click", async () => {
      const full = fullBackup.checked;
      button.disabled = mode.disabled = true;
      status.hidden = true;
      try {
        await downloadFastDorkBackup({ full, status });
      } finally {
        // A full backup always requires an explicit choice for the next download.
        resetMode();
        button.disabled = mode.disabled = false;
        if (menu.matches(":popover-open")) {
          menu.hidePopover();
          document.getElementById("exportMenuButton").focus({ preventScroll: true });
        }
        status.hidden = false;
        status.scrollIntoView?.({ block: "nearest" });
      }
    });
  });
})();
