// The manager only handles saved text lists. It never interprets their contents.
function createLibraryView({ create, remove, request, validate, report, notify, hasDraft, refresh, renamed }) {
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
  byId("deletelist").textContent = label("Delete", "Supprimer");
  byId("library-title").textContent = label("Manage Lists", "Mes listes");

  function describeError(error) {
    return ({
      INVALID_LIST: label("Use 1–15 letters, digits or hyphens.", "Utilise 1 à 15 lettres, chiffres ou tirets."),
      LIST_DRAFT: label("Save or discard this draft before renaming.", "Enregistre ou abandonne le brouillon avant de renommer la liste."),
      LIST_BUSY: label("This list is currently in use.", "Cette liste est en cours d’utilisation."),
      LIST_EXISTS: label("This name is already in use.", "Ce nom est déjà utilisé."),
      LIST_CONFLICT: label("This list changed. Reopen it before trying again.", "Cette liste a changé. Rouvre-la avant de réessayer."),
      LIST_LIMIT: label("This copy exceeds the backup limits.", "Cette copie dépasse les limites de sauvegarde."),
    })[error.code] || label("Could not update the list.", "Impossible de modifier la liste.");
  }

  function finish(key) {
    generation++;
    current = null;
    form.hidden = true;
    home.hidden = false;
    field.value = "";
    if (menu.matches(":popover-open")) menu.hidePopover();
    if (!home.getClientRects().length) return;
    const row = Array.from(rows.children).find(li => li.dataset.key === key);
    (row?.querySelector("button") || add).focus({preventScroll: true});
    row?.scrollIntoView({block: "nearest"});
  }

  async function edit(action, record) {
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
    if (id !== generation || !home.getClientRects().length) return;
    current = {action, record, snapshot};
    home.hidden = true;
    form.hidden = false;
    byId("library-action-title").textContent = actions[action][0];
    submit.textContent = actions[action][1];
    form.querySelector(".list-type-row").hidden = Boolean(record);
    source.hidden = !record;
    source.textContent = record ? record.category + " · " + record.name +
      (action === "duplicateList" ? label(" · Saved version", " · Version enregistrée") : "") : "";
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
    const {action, record, snapshot} = current;
    const newName = field.value.trim();
    if (!validate(newName)) return report(describeError({code:"INVALID_LIST"}));
    if (action === "renameList" && newName === record.name) return finish(record.listKey);
    submit.disabled = back.disabled = true;
    field.readOnly = true;
    try {
      if (action === "create") return await create();
      const prefix = record.listKey.slice(0, record.listKey.length - record.name.length);
      if (hasDraft(prefix + newName) || (action === "renameList" && hasDraft(record.listKey))) {
        return report(describeError({code:"LIST_DRAFT"}));
      }
      const result = await request(action, record.listKey, {
        newName, expectedItems: snapshot.items, expectedRevision: snapshot.revision,
      });
      if (action === "renameList") await renamed(record.listKey, result.listKey);
      else await refresh();
      finish(result.listKey);
      notify(action === "renameList" ? label("List renamed", "Liste renommée") : label("List duplicated", "Liste dupliquée"));
    } catch (error) {
      report(describeError(error));
    } finally {
      submit.disabled = back.disabled = false;
      field.readOnly = false;
    }
  });

  function showActions(record, button) {
    target = {record, button};
    menu.setAttribute("aria-label", button.getAttribute("aria-label"));
    menu.showPopover({source:button});
    button.setAttribute("aria-expanded", "true");
    const box = button.getBoundingClientRect();
    const top = box.bottom + 3;
    menu.style.top = Math.max(5, top + menu.offsetHeight <= innerHeight - 5
      ? top : box.top - menu.offsetHeight - 3) + "px";
    menu.style.left = Math.max(6, box.right - menu.offsetWidth) + "px";
    rename.focus({preventScroll:true});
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
  for (const [button, action] of [[rename,"renameList"], [duplicate,"duplicateList"], [byId("deletelist"),"deleteList"]]) {
    button.addEventListener("click", () => {
      if (!target) return;
      menu.hidePopover();
      target.button.focus({preventScroll:true});
      if (action === "deleteList") remove(target.record.listKey);
      else edit(action, target.record);
    });
  }

  function render(entries) {
    if (menu.matches(":popover-open")) menu.hidePopover();
    const fragment = document.createDocumentFragment();
    for (const record of entries) {
      const row = document.createElement("li");
      row.dataset.key = record.listKey;
      const name = document.createElement("bdi");
      name.textContent = name.title = record.name;
      const tag = document.createElement("span");
      tag.className = "library-kind " + record.category.toLowerCase() + "-type";
      tag.textContent = record.category;
      const size = document.createElement("span");
      size.className = "library-size";
      const unit = record.lines === 1 ? label("line","ligne") : label("lines","lignes");
      size.textContent = record.lines + " " + unit;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "⋯";
      button.title = record.category + " · " + record.name;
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

  return { render, finish, open() { finish(); rows.scrollTop = 0; refresh(); } };
}
