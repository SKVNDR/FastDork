// Display choices are local to this browser profile and outside its JSON backups.
(() => {
  const key = "fastdork.preview.theme";
  const root = document.documentElement;
  const system = window.matchMedia?.("(prefers-color-scheme: dark)");
  let mode = "light";
  const radios = () => document.querySelectorAll('input[name="theme"]');
  function paint() {
    root.dataset.theme = mode === "dark" || (mode === "system" && system?.matches) ? "dark" : "light";
    for (const radio of radios()) radio.checked = radio.value === mode;
  }
  function readTheme() {
    let saved;
    try { saved = localStorage.getItem(key); } catch { /* local-only fallback */ }
    mode = ["dark", "system"].includes(saved) ? saved : "light";
    paint();
  }
  readTheme();
  system?.addEventListener("change", paint);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) readTheme();
  });
  document.addEventListener("DOMContentLoaded", () => {
    paint();
    for (const radio of radios()) radio.addEventListener("change", () => {
      if (!radio.checked) return;
      mode = radio.value;
      paint();
      try {
        if (mode === "light") localStorage.removeItem(key);
        else localStorage.setItem(key, mode);
      } catch { /* The current view still supports local changes. */ }
    });
  }, {once:true});
})();

function setupAppearance(needsPreserving) {
  const get = id => document.getElementById(id);
  const french = document.documentElement.lang === "fr";
  const picker = get("language");
  const done = get("appearance-done");
  const status = get("language-status");
  const menu = get("appearance-menu");
  const key = "fastdork.preview.lang";
  if (french) {
    get("appearance-title").textContent = get("appearance-button").textContent = "Apparence";
    get("language-label").textContent = "Langue";
    get("theme-light").nextElementSibling.textContent = "Clair";
    get("theme-switch").nextElementSibling.textContent = "Sombre";
    get("theme-system").nextElementSibling.textContent = "Système";
  }
  function update() {
    const changed = picker.value !== document.documentElement.lang;
    const pending = changed && needsPreserving();
    status.hidden = !pending;
    status.textContent = pending
      ? (french ? "La langue changera à la prochaine ouverture pour garder tes saisies." : "The language will change next time you open FastDork to keep your edits.") : "";
    done.textContent = changed ? (french ? "Appliquer" : "Apply") : (french ? "Fermer" : "Done");
  }
  menu.addEventListener("beforetoggle", event => {
    if (event.newState !== "open") return;
    picker.value = document.documentElement.lang;
    update();
  });
  menu.addEventListener("toggle", () => {
    if (menu.matches(":popover-open")) menu.querySelector("input:checked")?.focus({preventScroll:true});
  });
  picker.addEventListener("change", update);
  done.addEventListener("click", () => {
    if (picker.value !== document.documentElement.lang) {
      try { localStorage.setItem(key,picker.value); }
      catch {
        status.textContent = french ? "Impossible d’enregistrer la langue." : "Could not save your language.";
        status.hidden = false;
        return;
      }
      if (!needsPreserving()) return location.reload();
    }
    menu.hidePopover();
    get("settingsMoreButton").focus({preventScroll:true});
  });
}
