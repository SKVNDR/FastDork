// Each view has its own draft. Opening another view's copy is explicit and
// checked against the copy shown here before changing its owner.
function setupDraftManager({revision, prefix, update, listLabel, busy, resume}) {
  const byId = id => document.getElementById(id);
  const french = document.documentElement.lang === "fr";
  const label = (en, fr) => french ? fr : en;
  const dialog = byId("drafts-dialog");
  const keep = byId("keep-drafts");
  const rows = byId("draft-rows");
  const message = byId("drafts-message");
  const pattern = /^editorDraft-(panel|popup|tab)-\d+-(List-.+)$/;
  const views = { tab: label("Tab", "Onglet"), panel: label("Side panel", "Panneau"), popup: "Popup" };
  function explain(text) {
    message.hidden = !text;
    message.textContent = text;
  }
  async function render() {
    keep.disabled = true;
    rows.replaceChildren();
    try {
      const {keepDrafts} = await chrome.storage.local.get("keepDrafts");
      keep.checked = !!keepDrafts;
      const store = keep.checked ? chrome.storage.local : chrome.storage.session;
      const all = await store.get(null);
      const entries = Object.entries(all).filter(([key, data]) =>
        pattern.test(key) && data?.resetRevision === revision() && typeof data.value === "string")
        .sort((a,b) => (b[1].changedAt || 0) - (a[1].changedAt || 0));
      for (const [key, {token, changedAt}] of entries) {
        const [, view, listKey] = pattern.exec(key);
        const row = document.createElement("li");
        const detail = document.createElement("span");
        const title = document.createElement("bdi");
        title.textContent = listLabel(listKey).title;
        const origin = document.createElement("small");
        origin.textContent = views[view] + (changedAt ? " · " + new Date(changedAt).toLocaleString(french ? "fr" : "en", {
          month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
        }) : "");
        detail.append(title, origin);
        const action = document.createElement("button");
        action.type = "button";
        action.textContent = label("Resume", "Reprendre");
        action.addEventListener("click", async () => {
          const destination = prefix() + listKey;
          if (!prefix() || (key !== destination && busy(listKey))) {
            return explain(label("Save or discard this view’s draft first.", "Enregistre ou abandonne d’abord le brouillon de cette vue."));
          }
          action.disabled = true;
          try {
            const result = await update({kind:"resumeDraft", key, destination, token});
            if (!result?.saved) throw new Error();
            dialog.close();
            await resume(listKey, result.saved);
          } catch {
            await render();
            explain(label("This draft changed. Check the list and try again.", "Ce brouillon a changé. Vérifie la liste puis réessaie."));
          }
        });
        row.append(detail, action);
        rows.append(row);
      }
      explain(entries.length ? "" : label("No unsaved drafts.", "Aucun brouillon en attente."));
      keep.disabled = false;
    } catch {
      explain(label("Could not read drafts. Reopen FastDork.", "Lecture des brouillons impossible. Rouvre FastDork."));
    }
  }
  keep.addEventListener("change", async () => {
    keep.disabled = true;
    try {
      const result = await update({kind:"keepDrafts", enabled: keep.checked});
      if (!result?.success) throw new Error();
      await render();
    } catch {
      await render();
      explain(label("Could not move drafts. Check available storage.", "Déplacement impossible. Vérifie l’espace disponible."));
    }
  });
  byId("drafts-button").addEventListener("click", () => {
    if (byId("settingsMoreMenu").matches(":popover-open")) byId("settingsMoreMenu").hidePopover();
    dialog.showModal();
    render();
  });
  dialog.querySelector("header button").addEventListener("click", () => dialog.close());
}
