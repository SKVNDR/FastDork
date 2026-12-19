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

    const position = () => ({
      start: input.selectionStart, end: input.selectionEnd,
      top: input.scrollTop, left: input.scrollLeft,
    });
    function sync() {
      const draft = currentDraft();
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
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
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
