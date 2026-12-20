// The installed version and its notes are available offline. External links
// are opened only when the user explicitly follows them.
(() => {
  const about = document.getElementById("about-button");
  const french = document.documentElement.lang === "fr";
  const label = (en, fr) => french ? fr : en;
  const version = chrome.runtime.getManifest().version;
  const whatsNew = label("What’s new", "Nouveautés");
  const repository = "https://github.com/SKVNDR/FastDork";

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  function closeButton(description, action) {
    const button = element("button", "×");
    button.type = "button";
    button.title = description;
    button.setAttribute("aria-label", description);
    button.addEventListener("click", action);
    return button;
  }

  function link(text, path) {
    const anchor = element("a", text);
    anchor.href = repository + path;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    return anchor;
  }

  function buildDialog() {
    const dialog = element("dialog");
    dialog.id = "about-dialog";
    dialog.setAttribute("aria-labelledby", "about-title");
    const header = element("header");
    const logo = element("img");
    logo.src = "img/icon.png";
    logo.alt = "";
    logo.width = logo.height = 26;
    const title = element("h2", "FastDork");
    title.id = "about-title";
    header.append(logo, title, element("span", "v" + version),
      closeButton(label("Close", "Fermer"), () => dialog.close()));

    const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘F" : "Ctrl+F";
    const notes = element("ul");
    for (const note of [
      label("Find text in a list with ", "Cherche du texte dans une liste avec ") + shortcut + ".",
      label("Pin, rename, duplicate or download lists in Edit List.", "Épingle, renomme, duplique ou télécharge tes listes."),
      label("Recover drafts and undo a list deletion.", "Récupère tes brouillons et annule une suppression."),
      label("Compare lists before restoring a backup.", "Compare tes listes avant de restaurer une sauvegarde."),
    ]) notes.append(element("li", note));

    const footer = element("footer");
    footer.append(element("span", "SKVNDR · MIT"), link("GitHub", ""),
      link(label("Release history", "Historique des versions"), "/releases"));
    dialog.append(header, element("h3", whatsNew), notes, footer);
    document.body.append(dialog);
    return dialog;
  }

  function openAbout() {
    const dialog = document.getElementById("about-dialog") || buildDialog();
    dialog.showModal();
  }

  about.textContent = label("About FastDork", "À propos de FastDork");
  about.addEventListener("click", openAbout);

  // The worker sets this marker only on a version change. A side panel,
  // editor tab or popup opened straight into the editor must not consume it.
  globalThis.showFastDorkReleaseNotice = async () => {
    if (!document.documentElement.classList.contains("fastdork-popup")) return;
    const home = document.getElementById("fastdork-panel-0");
    try {
      const { pendingReleaseNotes } = await chrome.storage.local.get("pendingReleaseNotes");
      if (pendingReleaseNotes !== version || !home.classList.contains("tab-active")) return;
      const notice = element("div");
      notice.id = "release-notice";
      const action = element("button", whatsNew + " · v" + version);
      action.type = "button";
      action.setAttribute("aria-haspopup", "dialog");
      action.addEventListener("click", openAbout);
      notice.append(action, closeButton(label("Dismiss update", "Masquer les nouveautés"), () => {
        notice.remove();
        document.getElementById("select-mod").focus({ preventScroll: true });
      }));
      home.querySelector(".section-label").after(notice);
      await chrome.storage.local.remove("pendingReleaseNotes");
    } catch {
      // Storage is optional for the notice. Settings always has the notes.
    }
  };
})();
