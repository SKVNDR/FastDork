(() => {
  const byId = id => document.getElementById(id);
  const file = byId("backupFile");
  const drop = byId("backupDrop");
  const caption = byId("fileCaption");
  const modes = byId("restoreModes");
  const fullMode = byId("fullMode");
  const status = byId("restoreStatus");
  const preview = byId("backupPreview");
  const configuration = byId("configurationReview");
  const confirm = byId("confirmRestore");
  const settings = byId("confirmSettings");
  const copy = byId("saveBeforeRestore");
  const copyStatus = byId("beforeRestoreStatus");
  const apply = byId("restoreBackup");
  const close = byId("closeRestore");
  const fr = document.documentElement.lang === "fr";
  const t = backupText;
  let selection = null;

  if (fr) {
    document.title = "Importer des données · FastDork";
    document.querySelectorAll("[data-fr]").forEach(el => { el.textContent = el.dataset.fr; });
  }
  const prompt = caption.textContent;
  const number = n => n.toLocaleString(fr ? "fr-FR" : "en-US");
  const count = (n, label) => number(n) + " " + label + (n === 1 ? "" : "s");

  function resetPreview() {
    selection = null;
    preview.hidden = true;
    byId("listReview").open = false;
    configuration.open = false;
    configuration.hidden = true;
    byId("backupConfig").textContent = "";
    byId("backupLists").replaceChildren();
    byId("backupSites").replaceChildren();
    byId("listTotals").textContent = "";
    byId("changeCounts").replaceChildren();
    copyStatus.textContent = "";
    apply.disabled = true;
    apply.textContent = fullMode.checked ? t("Restore backup", "Restaurer") : t("Import lists", "Importer les listes");
    confirm.checked = settings.checked = false;
    status.textContent = "";
    status.dataset.status = "error";
  }

  async function request(message) {
    const reply = await chrome.runtime.sendMessage(message);
    if (!reply?.success) throw new Error(reply?.error || t("Could not reach FastDork. Please try again.", "FastDork est indisponible. Réessaie."));
    return reply;
  }

  function addRow(container, title, detail, change) {
    const item = document.createElement("li");
    const name = document.createElement("bdi");
    name.textContent = title;
    const value = document.createElement("span");
    value.textContent = detail;
    if (change) item.dataset.change = change;
    item.append(name, value);
    container.appendChild(item);
  }

  function showListChanges(info, full) {
    const after = full ? info.lists : info.currentLists + info.added;
    byId("listTotals").textContent = t("Saved lists", "Listes enregistrées") + " · " +
      number(info.currentLists) + " → " + number(after);
    const labels = {
      add: t("Added", "Ajoutée"), skip: t("Skipped", "Ignorée"),
      replace: t("Changed", "Modifiée"), remove: t("Removed", "Retirée"),
      keep: t("Identical", "Identique"),
    };
    const totals = { remove: 0, replace: 0, add: 0, skip: 0, keep: 0 };
    const order = Object.keys(totals);
    const lines = n => n === null ? t("Unknown", "Inconnu") : count(n, t("line", "ligne"));
    const rows = document.createDocumentFragment();
    // Surface destructive changes before long runs of identical lists.
    const changes = [...info.listComparison].sort((a, b) => order.indexOf(a.change) - order.indexOf(b.change));
    for (const {key, change, draft, current, file, added, removed} of changes) {
      const row = document.createElement("tr");
      row.dataset.change = change;
      const title = document.createElement("th");
      title.scope = "row";
      const name = document.createElement("bdi");
      name.textContent = fdListNames.describe(key, fr).title;
      title.append(name);
      const before = document.createElement("td");
      before.textContent = draft ? t("Draft", "Brouillon") : change === "add" ? "—" : lines(current);
      const incoming = document.createElement("td");
      incoming.textContent = change === "remove" ? "—" : lines(file);
      const effect = document.createElement("td");
      const badge = document.createElement("span");
      badge.textContent = labels[change];
      effect.append(badge);
      if (added !== undefined) {
        const detail = document.createElement("small");
        detail.textContent = added || removed
          ? "+" + number(added) + " / −" + number(removed)
          : t("Order or formatting", "Ordre ou format");
        effect.append(detail);
      }
      row.append(title, before, incoming, effect);
      rows.append(row);
      totals[change]++;
    }
    byId("backupLists").replaceChildren(rows);
    byId("listReview").hidden = !info.listComparison.length;
    for (const [change, total] of Object.entries(totals)) {
      if (!total) continue;
      const chip = document.createElement("span");
      chip.dataset.change = change;
      chip.textContent = labels[change] + (fr && total > 1 ? "s" : "") + " · " + number(total);
      byId("changeCounts").append(chip);
    }
  }

  function impactText(info, full) {
    if (full) {
      const drafts = info.drafts ? t(
        " " + count(info.drafts, "draft") + " will be discarded across all windows.",
        " " + count(info.drafts, "brouillon") + (info.drafts === 1 ? " sera supprimé." : " seront supprimés.")
      ) : "";
      return t(
        "This replaces all saved lists and settings." + drafts + " Pins and deletion history will be cleared. Active imports will stop. This cannot be undone.",
        "Toutes les listes et tous les réglages seront remplacés." + drafts + " Les favoris et l’historique de suppression seront effacés. Les imports en cours seront arrêtés. Cette action est irréversible."
      );
    }
    const added = info.added
      ? t(count(info.added, "new list") + " to add.", info.added === 1 ? "1 nouvelle liste à ajouter." : number(info.added) + " nouvelles listes à ajouter.")
      : t("No new lists to add.", "Aucune nouvelle liste à ajouter.");
    const skipped = info.skipped ? t(
      " Skipping " + count(info.skipped, "name") + " already in use.",
      " " + count(info.skipped, "nom") + (info.skipped === 1 ? " déjà utilisé." : " déjà utilisés.")
    ) : "";
    return added + skipped;
  }

  function showPreview(info, full) {
    byId("backupDate").textContent = t("Saved ", "Fichier du ") + new Date(info.exportedAt).toLocaleString(fr ? "fr-FR" : "en-US");
    byId("backupSummary").textContent = t("File", "Fichier") + " · " + count(info.lists, t("list", "liste")) + " · " + count(info.totalLines, t("line", "ligne"));
    showListChanges(info, full);
    byId("siteReview").hidden = !info.sites;
    configuration.hidden = !full;
    byId("siteHeading").textContent = full
      ? t("Review site destinations", "Vérifie les destinations des sites")
      : t("Site settings excluded from import", "Réglages des sites exclus de l’import");
    for (const site of info.siteDetails) {
      const detail = site.origin || t("No destination", "Aucune destination");
      addRow(byId("backupSites"), site.domain, site.engine ? detail + t(" · Search engine", " · Moteur de recherche") : detail);
    }
    byId("beforeRestore").hidden = !full;
    const summary = byId("replaceSummary");
    summary.classList.toggle("destructive", full);
    summary.classList.toggle("unchanged", !full && !info.added);
    summary.textContent = impactText(info, full);
    byId("confirmText").textContent = full
      ? t("Replace my saved lists and discard unsaved drafts.", "Remplacer mes listes et supprimer mes brouillons non enregistrés.")
      : t("Add the new lists and keep my settings.", "Ajouter les nouvelles listes et conserver mes réglages.");
    confirm.closest("label").hidden = !full && !info.added;
    settings.closest("label").hidden = !full;
    preview.hidden = false;
  }

  function reportError(error) {
    const messages = {
      "Choose a valid FastDork JSON backup (format 1).": "Choisis une sauvegarde JSON FastDork valide (format 1).",
      "This file contains lists only. Choose Lists only to keep your settings.": "Ce fichier ne contient que des listes. Choisis « Listes uniquement » pour garder tes réglages.",
      "Duplicate key in backup.": "La sauvegarde contient une clé en double.",
      "Your data or the file changed. Select the file again to review the new preview.": "Tes données ou le fichier ont changé. Sélectionne à nouveau le fichier pour vérifier les changements.",
      "Backup data is nested too deeply.": "La structure du fichier comporte trop de niveaux.",
      "Too many entries in this backup.": "Le fichier contient trop d’éléments.",
      "Invalid export date in backup.": "La date d’export est invalide.",
      "The backup contains an empty or invalid list name.": "Une liste a un nom vide ou invalide.",
      "List names can have at most 128 characters.": "Un nom de liste dépasse 128 caractères.",
      "A backup can contain at most 250 lists.": "Le fichier dépasse la limite de 250 listes.",
      "A backup can contain at most 100 sites.": "Le fichier dépasse la limite de 100 sites.",
      "A list entry exceeds 8,192 characters.": "Une entrée dépasse 8 192 caractères.",
      "A list exceeds 50,000 lines.": "Une liste dépasse 50 000 lignes.",
      "This backup exceeds 100,000 lines.": "La sauvegarde dépasse 100 000 lignes.",
      "Invalid list date in backup.": "Une liste a une date invalide.",
      "Adding these lists would exceed the 250-list limit.": "L’ajout de ces listes dépasserait la limite de 250 listes.",
      "Adding these lists would exceed the 100,000-line limit.": "L’ajout dépasserait la limite de 100 000 lignes.",
      "Check your saved lists before importing.": "Vérifie tes listes enregistrées avant l’import.",
      "No new lists to import.": "Aucune nouvelle liste à importer.",
      "Review and confirm this import before continuing.": "Vérifie et confirme l’import avant de continuer.",
    };
    const reason = error.message || t("Could not read the backup.", "Impossible de lire la sauvegarde.");
    status.textContent = !fr ? reason : Object.hasOwn(messages, reason) ? messages[reason] : reason
      .replace(/^Check the saved settings for (.+)\.$/, "Vérifie les réglages enregistrés pour $1.")
      .replace(/^The destination for (.+) must use HTTPS on that domain or a subdomain\..*$/, "La destination de $1 doit utiliser HTTPS sur ce domaine ou un sous-domaine. Tu peux toujours importer les listes seules.");
  }

  async function reviewFile() {
    resetPreview();
    const chosen = file.files[0];
    caption.textContent = chosen?.name || prompt;
    if (!chosen || file.files.length !== 1) {
      modes.disabled = true;
      if (chosen) status.textContent = t("Choose a single JSON file.", "Choisis un seul fichier JSON.");
      return;
    }
    file.disabled = modes.disabled = true;
    const mode = fullMode.checked ? "full" : "lists";
    try {
      if (chosen.size > 32 * 1024 * 1024) throw new Error(t("Choose a backup no larger than 32 MiB.", "Choisis un fichier de 32 Mio maximum."));
      const text = await chosen.text();
      const info = await request({ action: "previewBackup", mode, text });
      if (mode === "full") validateBackupSelectors(JSON.parse(text).data);
      showPreview(info, mode === "full");
      if (mode === "full" || info.added) selection = { text, mode, previewId: info.previewId };
    } catch (error) {
      reportError(error);
    } finally {
      file.disabled = modes.disabled = false;
    }
  }

  function canApply() {
    return selection && !file.disabled && confirm.checked && file.files.length === 1 &&
      selection.mode === (fullMode.checked ? "full" : "lists") &&
      (selection.mode === "lists" || settings.checked);
  }

  byId("listsMode").checked = true;
  configuration.addEventListener("toggle", () => {
    const output = byId("backupConfig");
    output.textContent = "";
    if (!configuration.open || selection?.mode !== "full") return;
    const { data } = JSON.parse(selection.text);
    const settings = Object.entries(data).filter(([key]) =>
      !key.startsWith("List-") && !key.startsWith("listUpdatedAt-"));
    output.textContent = JSON.stringify(Object.fromEntries(settings), null, 2);
  });

  // Prevent a misplaced drop from navigating away or opening the selected file.
  document.addEventListener("dragover", event => {
    event.preventDefault();
    const accepted = !file.disabled && drop.contains(event.target) && event.dataTransfer.types.includes("Files");
    event.dataTransfer.dropEffect = accepted ? "copy" : "none";
    drop.classList.toggle("dragging", accepted);
  });
  document.addEventListener("dragleave", event => {
    if (!drop.contains(event.relatedTarget)) drop.classList.remove("dragging");
  });
  document.addEventListener("drop", event => {
    event.preventDefault();
    drop.classList.remove("dragging");
    if (file.disabled || !drop.contains(event.target)) return;
    const files = event.dataTransfer.files;
    if (files.length !== 1 || event.dataTransfer.items?.[0]?.webkitGetAsEntry?.()?.isDirectory) {
      file.value = "";
      byId("listsMode").checked = true;
      reviewFile();
      status.textContent = t("Drop one JSON file at a time.", "Dépose un seul fichier JSON à la fois.");
      return;
    }
    file.files = files;
    file.dispatchEvent(new Event("change", { bubbles: true }));
  });

  file.addEventListener("change", () => {
    byId("listsMode").checked = true;
    reviewFile();
  });
  modes.addEventListener("change", reviewFile);
  for (const checkbox of [confirm, settings]) {
    checkbox.addEventListener("change", () => { apply.disabled = !canApply(); });
  }
  copy.addEventListener("click", async () => {
    if (copy.disabled || selection?.mode !== "full") return;
    copy.disabled = file.disabled = modes.disabled = apply.disabled = true;
    copyStatus.textContent = "";
    try {
      await downloadFastDorkBackup({ full: true, status: copyStatus, beforeRestore: true });
    } finally {
      copy.disabled = file.disabled = modes.disabled = false;
      apply.disabled = !canApply();
    }
  });
  close.addEventListener("click", () => window.close());
  apply.addEventListener("click", async () => {
    if (apply.disabled || !canApply()) return;
    const pending = { ...selection, confirmed: confirm.checked, confirmSettings: settings.checked };
    resetPreview();
    file.disabled = modes.disabled = close.disabled = true;
    file.value = "";
    caption.textContent = prompt;
    try {
      const result = await request({ action: "restoreBackup", ...pending });
      status.dataset.status = "success";
      status.textContent = pending.mode === "full"
        ? t("Backup restored. Your lists and settings are ready in FastDork.", "Sauvegarde restaurée. Tes listes et réglages sont prêts.")
        : t("Added " + count(result.added, "new list") + ". Existing lists, settings and drafts are unchanged.",
          (result.added === 1 ? "1 liste ajoutée." : number(result.added) + " listes ajoutées.") + " Les listes existantes, réglages et brouillons sont inchangés.");
      close.textContent = t("Done", "Terminé");
      apply.hidden = true;
    } catch (error) {
      reportError(error);
      file.disabled = false;
    } finally {
      close.disabled = false;
    }
  });
})();
