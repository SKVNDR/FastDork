// The history belongs to a draft object, never to its name or the saved list.
// Replacing or discarding that draft also releases its history.
globalThis.FastDorkEditor = (() => {
  const language = () => document.documentElement.lang === "fr" ? "fr" : "en";
  const label = (en, fr) => language() === "fr" ? fr : en;

  function history() {
    const drafts = new WeakMap();
    let group;
    const push = (stack, entry) => {
      stack.push(entry);
      // Bound the text retained between edits. Keep at least one undo for Clear.
      let length = 0;
      for (let i = stack.length - 1; i >= 0; i--) {
        length += stack[i].value.length;
        if (i !== stack.length - 1 && (length > 1048576 || stack.length - i > 50)) {
          stack.splice(0, i + 1);
          break;
        }
      }
    };
    return {
      can(draft, action) {
        return Boolean(drafts.get(draft)?.[action].length);
      },
      record(draft, cursor, inputType, end, now) {
        const state = drafts.get(draft) || { undo: [], redo: [] };
        drafts.set(draft, state);
        state.redo.length = 0;
        // A run of typing is one edit. Changing selection, pasting and clearing
        // all start fresh entries, even if they occur within the same second.
        const typing = ["insertText", "deleteContentBackward", "deleteContentForward", "insertCompositionText"].includes(inputType);
        if (!typing || group?.state !== state || group.type !== inputType ||
            now - group.time > 600 || group.end !== cursor.start || cursor.start !== cursor.end) {
          push(state.undo, { value: draft.value, ...cursor });
        }
        group = typing ? { state, end, type: inputType, time: now } : null;
      },
      endGroup() { group = null; },
      take(draft, action, cursor) {
        const state = drafts.get(draft);
        const entry = state?.[action].pop();
        if (!entry) return;
        group = null;
        push(state[action === "undo" ? "redo" : "undo"], { value: draft.value, ...cursor });
        return entry;
      },
    };
  }

  function savedAt(value, now = Date.now()) {
    const date = new Date(value);
    const minutes = Math.floor((now - date.getTime()) / 60000);
    const saved = label("Saved", "Enregistré");
    if (!value || !Number.isFinite(minutes)) return saved;
    if (minutes >= 0 && minutes < 1) return saved + label(" just now", " à l’instant");
    let when;
    if (minutes < 0 || minutes >= 7 * 1440) {
      when = date.toLocaleDateString(language(), { day: "numeric", month: "short", year: "numeric" });
    } else {
      const [size, unit] = minutes >= 1440 ? [1440, "day"] : minutes >= 60 ? [60, "hour"] : [1, "minute"];
      when = new Intl.RelativeTimeFormat(language(), { style: "short" }).format(-Math.floor(minutes / size), unit);
    }
    return saved + " · " + when;
  }

  // Keep the index small even for very common single characters. The expression
  // is a literal, and its offsets refer to the original UTF-16 textarea value.
  function indexMatches(text, term, origin) {
    if (!term) return { count: 0 };
    const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(literal, "giu");
    const blocks = [];
    const stride = 256;
    let count = 0, first = -1;
    while (pattern.test(text)) {
      const start = pattern.lastIndex - term.length;
      if (first < 0 && start >= origin) first = count;
      if (count % stride === 0) blocks.push(start);
      count++;
    }
    return {
      count, first: Math.max(0, first),
      at(index) {
        pattern.lastIndex = blocks[Math.floor(index / stride)];
        for (let i = 0; i <= index % stride; i++) pattern.test(text);
        return pattern.lastIndex - term.length;
      },
    };
  }

  function bindFind(panel, input, currentDraft, shortcut, syncScroll) {
    const get = name => document.getElementById("editor-" + name);
    const find = get("find"), bar = get("find-bar"), query = get("query");
    const counter = get("matches"), prev = get("prev"), next = get("next"), close = get("close");
    const highlight = get("highlight"), prefix = get("prefix"), hit = get("hit");
    const title = label("Find in list", "Rechercher dans la liste");
    shortcut(find, title, "F");
    query.maxLength = 8192;
    query.placeholder = title;
    query.setAttribute("aria-label", title);
    bar.setAttribute("aria-label", title);
    for (const [button, hint, key] of [
      [prev, label("Previous match", "Occurrence précédente"), "Shift+Enter"],
      [next, label("Next match", "Occurrence suivante"), "Enter"],
      [close, label("Close search", "Fermer la recherche"), "Escape"],
    ]) {
      button.setAttribute("aria-label", hint);
      button.setAttribute("aria-keyshortcuts", key);
      button.title = hint + " (" + (language() === "fr" ? key.replace("Enter", "Entrée")
        .replace("Shift", "Maj").replace("Escape", "Échap") : key) + ")";
    }
    let session, matches, index, line, timer;

    // A textarea hides its selection while the query has focus. Mirror only
    // the prefix of the current line and the match, using inert text nodes.
    function align() {
      if (highlight.hidden) return;
      highlight.style.setProperty("--hit-x", -input.scrollLeft + "px");
      highlight.style.setProperty("--hit-y", "calc(" + line + "lh - " + input.scrollTop + "px)");
    }
    input.addEventListener("scroll", align);
    function show() {
      const total = matches.count;
      counter.textContent = query.value ? (total ? index + 1 : 0) + " / " + total : "";
      counter.classList.toggle("no-matches", Boolean(query.value) && !total);
      prev.disabled = next.disabled = total < 2;
      highlight.hidden = !total;
      if (!total) {
        input.setSelectionRange(session.start, session.end);
        input.scrollTop = session.top;
        input.scrollLeft = session.left;
      } else {
        const start = matches.at(index);
        const end = start + query.value.length;
        line = session.lines.findLastIndex(offset => offset <= start);
        prefix.textContent = session.text.slice(session.lines[line], start);
        hit.textContent = session.text.slice(start, end);
        input.setSelectionRange(start, end);
        const height = parseFloat(getComputedStyle(input).lineHeight);
        input.scrollTop = line * height - Math.floor(input.clientHeight / height / 2) * height;
        input.scrollLeft = prefix.offsetWidth - Math.max(0, (highlight.clientWidth - hit.offsetWidth) / 2);
        align();
      }
      syncScroll();
    }
    function search() {
      timer = null;
      matches = indexMatches(session.text, query.value, session.start);
      index = matches.first;
      show();
    }
    function step(direction) {
      if (timer) {
        clearTimeout(timer);
        search();
      }
      if (!matches.count) return;
      index = (index + direction + matches.count) % matches.count;
      show();
    }
    function open() {
      if (find.disabled) return;
      if (!session) {
        const text = input.value, start = input.selectionStart, end = input.selectionEnd;
        const lines = [0];
        for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lines.push(i + 1);
        session = { draft: currentDraft(), text, start, end, lines, top: input.scrollTop, left: input.scrollLeft };
        const selection = text.slice(start, end);
        query.value = selection.length <= query.maxLength && !selection.includes("\n") ? selection : "";
        bar.hidden = false;
        find.setAttribute("aria-expanded", "true");
        search();
      }
      query.focus();
      query.select();
    }
    function dismiss() {
      if (!session) return;
      clearTimeout(timer);
      session = matches = timer = null;
      bar.hidden = highlight.hidden = true;
      query.value = counter.textContent = prefix.textContent = hit.textContent = "";
      find.setAttribute("aria-expanded", "false");
    }
    find.addEventListener("click", open);
    prev.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    close.addEventListener("click", () => { dismiss(); input.focus({ preventScroll: true }); });
    bar.addEventListener("focusout", event => {
      if (event.relatedTarget && !bar.contains(event.relatedTarget)) dismiss();
    });
    query.addEventListener("input", () => {
      if (!session) return;
      clearTimeout(timer);
      if (session.text.length < 200000) return search();
      highlight.hidden = true;
      counter.textContent = "…";
      timer = setTimeout(search, 80);
    });
    window.addEventListener("keydown", event => {
      if (!event.defaultPrevented && !event.isComposing && (event.ctrlKey || event.metaKey) &&
          !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f" &&
          !find.disabled && panel.classList.contains("tab-active") && !panel.closest("[inert]") &&
          !panel.querySelector("select:open") && !document.querySelector(":popover-open, dialog[open], #editor-list-form:not([hidden])")) {
        event.preventDefault();
        open();
      }
    });
    return {
      sync(draft) {
        find.disabled = !draft || input.readOnly;
        if (session && (draft !== session.draft || session.text !== input.value)) dismiss();
      },
      handleKey(event) {
        if (!session) return false;
        if (event.key === "Escape") {
          event.preventDefault();
          close.click();
          return true;
        }
        if (event.target !== query) return false;
        if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          step(event.shiftKey ? -1 : 1);
        }
        // Keep native undo/redo scoped to the query field.
        return (!event.ctrlKey && !event.metaKey) || ["z", "y"].includes(event.key.toLowerCase());
      },
    };
  }

  function bind(ui, { currentDraft, onEdit, syncScroll }) {
    const byId = id => document.getElementById(id);
    const panel = byId("fastdork-panel-1");
    const input = ui.payloadInput;
    const undo = byId("editor-undo");
    const redo = byId("editor-redo");
    const size = byId("editor-font-size");
    const expand = ui.expandPayloadIcon;
    const edits = history();
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    let replaying = false;
    let pending;
    let savedTime;

    function shortcut(button, description, key) {
      const combo = mac ? "⌘" + key.replace("Shift+", "⇧").replace("Enter", "↩")
        : "Ctrl+" + key.replace("Shift", label("Shift", "Maj")).replace("Enter", label("Enter", "Entrée"));
      button.title = description + " (" + combo + ")";
      button.setAttribute("aria-label", description);
      button.setAttribute("aria-keyshortcuts", "Control+" + key + " Meta+" + key);
    }
    panel.querySelector(".editor-tools").setAttribute("aria-label", label("Editor tools", "Outils d’édition"));
    shortcut(undo, label("Undo", "Annuler la modification"), "Z");
    shortcut(redo, label("Redo", "Rétablir"), "Shift+Z");
    shortcut(byId("save"), label("Save list and remove duplicates", "Enregistrer la liste et retirer les doublons"), "S");
    size.title = label("Editor text size", "Taille du texte de l’éditeur");
    size.setAttribute("aria-label", size.title);
    const search = bindFind(panel, input, currentDraft, shortcut, syncScroll);
    search.sync(currentDraft());

    const position = () => ({
      start: input.selectionStart, end: input.selectionEnd,
      top: input.scrollTop, left: input.scrollLeft,
    });
    function sync() {
      const draft = currentDraft();
      search.sync(draft);
      if (pending?.draft !== draft) pending = null;
      undo.disabled = !edits.can(draft, "undo");
      redo.disabled = !edits.can(draft, "redo");
      if (!draft || !draft.dirty) edits.endGroup();
    }
    function record(draft) {
      if (replaying) return;
      const before = pending?.draft === draft ? pending : null;
      pending = null;
      edits.record(draft, before?.cursor || position(), before?.type, input.selectionEnd, performance.now());
    }
    function restore(action) {
      const draft = currentDraft();
      if (!draft || input.readOnly) return;
      pending = null;
      const entry = edits.take(draft, action, position());
      if (!entry) return;
      input.value = entry.value;
      input.focus({ preventScroll: true });
      input.setSelectionRange(entry.start, entry.end);
      input.scrollTop = entry.top;
      input.scrollLeft = entry.left;
      replaying = true;
      try { onEdit(); } finally { replaying = false; }
      sync();
    }
    function beforeChange(type) {
      pending = { draft: currentDraft(), cursor: position(), type };
    }
    input.addEventListener("beforeinput", event => {
      if (["historyUndo", "historyRedo"].includes(event.inputType)) {
        event.preventDefault();
        restore(event.inputType === "historyUndo" ? "undo" : "redo");
        return;
      }
      beforeChange(event.inputType);
    });
    input.addEventListener("blur", () => { pending = null; edits.endGroup(); });
    undo.addEventListener("click", () => restore("undo"));
    redo.addEventListener("click", () => restore("redo"));

    const fontKey = "fastdork.preview.editorFont";
    function setFont(value) {
      size.value = ["12", "14", "16"].includes(value) ? value : "12";
      panel.style.setProperty("--editor-size", size.value + "px");
      syncScroll();
    }
    try { setFont(localStorage.getItem(fontKey)); } catch { setFont("12"); }
    size.addEventListener("change", () => {
      setFont(size.value);
      try { localStorage.setItem(fontKey, size.value); } catch { /* This view remains usable. */ }
    });
    window.addEventListener("storage", event => {
      if (event.key === fontKey || event.key === null) setFont(event.newValue);
    });

    function setExpanded(active) {
      panel.classList.toggle("editor-expanded", active);
      expand.setAttribute("aria-pressed", String(active));
      shortcut(expand, active ? label("Collapse editor", "Réduire l’éditeur") :
        label("Expand editor", "Agrandir l’éditeur"), "Shift+Enter");
      syncScroll();
    }
    setExpanded(false);
    expand.addEventListener("click", () => setExpanded(!panel.classList.contains("editor-expanded")));
    panel.addEventListener("keydown", event => {
      if (event.target?.closest?.("#editor-list-form")) return;
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      if (search.handleKey(event)) return;
      if (event.key === "Escape" && panel.classList.contains("editor-expanded") &&
          !panel.querySelector("select:open")) {
        event.preventDefault();
        setExpanded(false);
        return;
      }
      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "z" || (key === "y" && !event.shiftKey)) {
        event.preventDefault();
        restore(event.shiftKey || key === "y" ? "redo" : "undo");
      } else if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) byId("save").click();
      } else if (key === "enter" && event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) expand.click();
      }
    });

    function displayTime(value) {
      savedTime = value;
      const date = new Date(value);
      ui.payloadUpdatedAt.title = value && Number.isFinite(date.getTime()) ? date.toLocaleString(language()) : "";
      return savedAt(value);
    }
    setInterval(() => {
      if (!savedTime || ui.payloadUpdatedAt.hidden) return;
      const text = savedAt(savedTime);
      if (ui.payloadUpdatedAt.textContent !== text) ui.payloadUpdatedAt.textContent = text;
    }, 30000);
    return { beforeChange, record, sync, displayTime };
  }
  return { bind, history, savedAt };
})();
