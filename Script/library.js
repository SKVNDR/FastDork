// Library actions use saved lists. A text download uses the visible editor draft.
function createLibraryView({ create, remove, request, report, notify, hasDraft, refresh, renamed, select }) {
  const byId = id => document.getElementById(id);
  const french = document.documentElement.lang === "fr";
  const label = (en, fr) => french ? fr : en;
  const rows = byId("library-rows");
  const home = byId("library-view");
  const menu = byId("library-menu");
  const form = byId("library-form");
  const source = byId("library-source");
  const field = byId("listname");
  const submit = byId("createlist");
  const add = byId("new-list");
  const back = byId("library-back");
  const rename = byId("rename-list");
  const duplicate = byId("duplicate-list");
  const download = byId("download-list");
  const favorite = byId("favorite-list");
  const editor = byId("editor-actions");
  const editorForm = byId("editor-list-form");
  const formParent = form.parentNode;
  let records = new Map();
  const actions = {
    create: [label("New list", "Nouvelle liste"), label("Create", "Créer")],
    renameList: [label("Rename list", "Renommer la liste"), label("Rename", "Renommer")],
    duplicateList: [label("Duplicate list", "Dupliquer la liste"), label("Duplicate", "Dupliquer")],
  };
  let target, current, generation = 0;
  add.textContent = label("New", "Nouvelle");
  back.setAttribute("aria-label", label("Back to lists", "Retour aux listes"));
  rename.textContent = actions.renameList[1];
  duplicate.textContent = actions.duplicateList[1];
  download.textContent = label("Download as .txt", "Télécharger en .txt");
  byId("deletelist").textContent = label("Delete", "Supprimer");
  byId("library-title").textContent = label("Manage Lists", "Mes listes");

  function describeError(error) {
    return ({
      INVALID_LIST: label("Use 1–50 characters. Letters, digits, spaces, hyphens and underscores are allowed.",
        "Utilise 1 à 50 caractères. Lettres, chiffres, espaces, tirets et tirets bas sont acceptés."),
      LEGACY_LIST_NAME: label("Names of uncategorized lists cannot start with D- or R-.",
        "Le nom d’une liste sans catégorie ne peut pas commencer par D- ou R-."),
      LIST_DRAFT: label("Save or discard this draft first. Check Settings → ⋯ → Drafts.", "Enregistre ou abandonne le brouillon dans Réglages → ⋯ → Brouillons."),
      LIST_BUSY: label("This list is currently in use.", "Cette liste est en cours d’utilisation."),
      LIST_EXISTS: label("This name is already in use.", "Ce nom est déjà utilisé."),
      LIST_CONFLICT: label("This list changed. Reopen it before trying again.", "Cette liste a changé. Rouvre-la avant de réessayer."),
      LIST_LIMIT: label("This list exceeds the backup limits.", "Cette liste dépasse les limites de sauvegarde."),
      UNDO_EXPIRED: label("This deletion is no longer available.", "Cette suppression ne peut plus être annulée."),
    })[error.code] || label("Could not update the list.", "Impossible de modifier la liste.");
  }

  function finish(key) {
    generation++;
    current = null;
    form.hidden = true;
    home.hidden = false;
    field.value = "";
    if (menu.matches(":popover-open")) menu.hidePopover();
    if (!editorForm.hidden) {
      formParent.append(form);
      editorForm.hidden = true;
      if (editor.getClientRects().length) editor.focus({preventScroll:true});
      return;
    }
    if (!home.getClientRects().length) return;
    const row = Array.from(rows.children).find(li => li.dataset.key === key);
    (row?.querySelector("button") || add).focus({preventScroll: true});
    row?.scrollIntoView({block: "nearest"});
  }

  async function edit(action, record, direct = false) {
    const id = ++generation;
    let snapshot;
    if (record) {
      if (action === "renameList" && hasDraft(record.listKey)) return report(describeError({code:"LIST_DRAFT"}));
      try {
        snapshot = await request("getListSnapshot", record.listKey);
        if (!snapshot.exists) throw {code:"LIST_CONFLICT"};
      } catch (error) {
        if (id === generation) report(describeError(error));
        return;
      }
    }
    if (id !== generation || !(direct ? editor : home).getClientRects().length) return;
    if (direct) {
      if (byId("list-tab2").value !== record.listKey) return;
      editorForm.append(form);
      editorForm.hidden = false;
    }
    current = {action, record, snapshot, direct};
    home.hidden = true;
    form.hidden = false;
    byId("library-action-title").textContent = actions[action][0];
    submit.textContent = actions[action][1];
    form.querySelector(".list-type-row").hidden = Boolean(record);
    source.hidden = !record;
    source.textContent = record ? record.title +
      (action === "duplicateList" ? label(" · Saved version", " · Version enregistrée") : "") : "";
    source.title = source.textContent;
    byId("isDorkList").checked = true;
    field.value = action === "renameList" ? record.name : "";
    field.focus();
    field.select();
  }

  add.addEventListener("click", () => edit("create"));
  back.addEventListener("click", () => finish(current?.record?.listKey));
  form.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.defaultPrevented && !back.disabled &&
        !form.querySelector(":popover-open")) {
      event.preventDefault();
      finish(current?.record?.listKey);
    }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled || !current) return;
    const {action, record, snapshot, direct} = current;
    if (action === "renameList" && field.value === record.name) return finish(record.listKey);
    const newName = fdListNames.normalize(field.value);
    if (!fdListNames.valid(newName)) return report(describeError({code:"INVALID_LIST"}));
    if (action === "renameList" && newName === record.name) return finish(record.listKey);
    submit.disabled = back.disabled = true;
    field.readOnly = true;
    try {
      if (action === "create") return await create(newName);
      const prefix = record.listKey.slice(0, record.listKey.length - record.name.length);
      if (hasDraft(prefix + newName) || (action === "renameList" && hasDraft(record.listKey))) {
        return report(describeError({code:"LIST_DRAFT"}));
      }
      const result = await request(action, record.listKey, {
        newName, expectedItems: snapshot.items, expectedRevision: snapshot.revision,
      });
      if (action === "renameList") await renamed(record.listKey, result.listKey);
      else {
        await refresh();
        if (direct) await select(result.listKey);
      }
      finish(result.listKey);
      notify(action === "renameList" ? label("List renamed", "Liste renommée") : label("List duplicated", "Liste dupliquée"));
    } catch (error) {
      report(describeError(error));
    } finally {
      submit.disabled = back.disabled = false;
      field.readOnly = false;
    }
  });

  function editorText() {
    if (target?.button !== editor || editor.disabled || byId("list-tab2").value !== target.record.listKey) return "";
    return byId("payload-input").value;
  }

  function showActions(record, button) {
    target = {record, button};
    download.hidden = button !== editor;
    download.disabled = !editorText().trim();
    favorite.textContent = record.pinned ? label("Unpin", "Désépingler") : label("Pin to favorites", "Ajouter aux favoris");
    favorite.classList.toggle("pinned", record.pinned);
    menu.setAttribute("aria-label", button.getAttribute("aria-label"));
    menu.showPopover({source:button});
    button.setAttribute("aria-expanded", "true");
    const box = button.getBoundingClientRect();
    const top = box.bottom + 3;
    menu.style.top = Math.max(5, top + menu.offsetHeight <= innerHeight - 5
      ? top : box.top - menu.offsetHeight - 3) + "px";
    menu.style.left = Math.max(6, box.right - menu.offsetWidth) + "px";
    favorite.focus({preventScroll:true});
  }
  menu.addEventListener("beforetoggle", event => {
    if (event.newState === "closed") target?.button.setAttribute("aria-expanded", "false");
  });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      menu.hidePopover();
      target?.button.focus();
    }
  });
  editor.addEventListener("click", () => {
    const record = records.get(byId("list-tab2").value);
    if (record) showActions(record, editor);
  });
  download.addEventListener("click", () => {
    if (!menu.matches(":popover-open")) return;
    const text = editorText();
    if (!text.trim()) {
      download.disabled = true;
      return;
    }
    const {name} = target.record;
    menu.hidePopover();
    editor.focus({preventScroll:true});
    try {
      downloadFastDorkText(name, text);
    } catch {
      report(label("Could not start the download. Please try again.", "Téléchargement impossible. Réessaie."));
    }
  });
  favorite.addEventListener("click", async () => {
    if (!target) return;
    const {record, button} = target;
    menu.hidePopover();
    try {
      await request("setFavorite", record.listKey, { pinned: !record.pinned });
      await refresh();
      if (button === editor) editor.focus();
      else finish(record.listKey);
    } catch (error) {
      report(describeError(error));
    }
  });
  for (const [button, action] of [[rename,"renameList"], [duplicate,"duplicateList"], [byId("deletelist"),"deleteList"]]) {
    button.addEventListener("click", () => {
      if (!target) return;
      menu.hidePopover();
      target.button.focus({preventScroll:true});
      if (action === "deleteList" && hasDraft(target.record.listKey)) {
        return report(describeError({code:"LIST_DRAFT"}));
      }
      if (action === "deleteList") remove(target.record.listKey);
      else edit(action, target.record, target.button === editor);
    });
  }

  const undoBar = byId("list-undo");
  const undo = byId("undo-delete");
  const dismiss = byId("dismiss-delete");
  let deletion;
  function showUndo(record) {
    deletion = record && { listKey: record.listKey, token: record.token };
    undoBar.hidden = !deletion;
    if (deletion) {
      const notice = document.querySelector(".tab-active .sucessCheck");
      if (notice) notice.textContent = "";
      const name = fdListNames.describe(record.listKey, french).title;
      const noticeText = undoBar.querySelector("span");
      noticeText.textContent = noticeText.title = label("Deleted · ", "Supprimée · ") + name;
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.deletedList) showUndo(changes.deletedList.newValue);
  });
  chrome.storage.session.get("deletedList").then(data => showUndo(data.deletedList)).catch(() => {});
  for (const button of [undo, dismiss]) {
    button.addEventListener("click", async () => {
      if (!deletion) return;
      const {listKey, token} = deletion;
      undo.disabled = dismiss.disabled = true;
      try {
        await request(button === undo ? "undoDelete" : "forgetDelete", listKey, {token});
        if (button === undo) {
          await refresh();
          if (editor.closest(".tab-active") && byId("list-tab2").value === "0") await select(listKey);
          else if (home.closest(".tab-active") && home.getClientRects().length) finish(listKey);
          notify(label("List restored", "Liste restaurée"));
        }
      } catch (error) {
        report(describeError(error));
      } finally {
        undo.disabled = dismiss.disabled = false;
      }
    });
  }

  function render(entries) {
    records = new Map(entries.map(entry => [entry.listKey, entry]));
    if (menu.matches(":popover-open")) menu.hidePopover();
    const fragment = document.createDocumentFragment();
    for (const record of entries) {
      const row = document.createElement("li");
      row.dataset.key = record.listKey;
      const name = document.createElement("bdi");
      name.textContent = name.title = record.name;
      if (record.pinned) name.className = "is-favorite";
      const tag = document.createElement("span");
      if (record.badge) {
        tag.className = "library-kind " + record.category.toLowerCase() + "-type";
        tag.textContent = record.badge;
      }
      const size = document.createElement("span");
      size.className = "library-size";
      const unit = record.lines === 1 ? label("line","ligne") : label("lines","lignes");
      size.textContent = record.lines + " " + unit;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "⋯";
      button.title = record.title;
      button.setAttribute("aria-label", label("Actions for ", "Actions pour ") + button.title);
      button.setAttribute("aria-controls", menu.id);
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", () => showActions(record, button));
      row.append(name, tag, size, button);
      fragment.append(row);
    }
    rows.replaceChildren(fragment);
    if (!entries.length) {
      const empty = document.createElement("li");
      empty.className = "library-empty";
      empty.textContent = label("No lists yet. Choose New to create one.", "Aucune liste. Utilise Nouvelle pour en créer une.");
      rows.append(empty);
    }
  }

  return { render, finish,
    syncEditor(key) {
      const record = records.get(key);
      editor.disabled = !record;
      editor.classList.toggle("pinned", !!record?.pinned);
      editor.title = editor.ariaLabel = (record?.pinned ? "★ " : "") + label("List actions", "Actions de la liste");
    },
    open() { finish(); rows.scrollTop = 0; refresh(); } };
}
