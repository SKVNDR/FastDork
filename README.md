<p align="center">
  <img src="img/icon.png" width="72" height="72" alt="">
</p>

<h1 align="center">FastDork v1.0.0</h1>

<p align="center">Save search lists, preview tabs and collect results in your browser.</p>

<p align="center">
  <a href="manifest.json"><img src="https://img.shields.io/badge/version-v1.0.0-orange?style=for-the-badge" height="28" alt="Version v1.0.0"></a>
  &nbsp;
  <a href="LICENCE"><img src="https://img.shields.io/badge/license-MIT-blue?style=for-the-badge" height="28" alt="MIT license"></a>
  &nbsp;
  <a href="https://github.com/SKVNDR/FastDork/stargazers"><img src="https://img.shields.io/github/stars/SKVNDR/FastDork?style=for-the-badge&amp;logo=github&amp;color=gold" height="28" alt="GitHub stars"></a>
  &nbsp;
  <a href="https://github.com/SKVNDR/FastDork/issues"><img src="https://img.shields.io/github/issues/SKVNDR/FastDork?style=for-the-badge&amp;logo=github&amp;color=red" height="28" alt="Open GitHub issues"></a>
</p>

<p align="center">
  <a href="#install-or-update">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#edit-lists">Edit lists</a> ·
  <a href="#add-a-site">Add a site</a> ·
  <a href="#import-demos">Imports</a> ·
  <a href="#back-up-and-restore">Backups</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="LICENCE">MIT license</a>
</p>

<p align="center">
  <img src="docs/example-auto-import.gif" width="476" alt="With auto-import enabled, the Exam list grows to 100 sample results, then FastDork displays Auto-import complete.">
  <br>
  <sub><a href="#import-demos"><strong>Auto-import</strong></a> · Results from open tabs appear in the Exam list.</sub>
</p>

<details>
<summary><strong>What's new in v1.0.0</strong></summary>

The updated interface is now the main version of FastDork. The popup, side panel and standalone editor share the same lists in one installation.

- The **FastDork** tab has a wider **Open tabs** button and a **Keep choices** switch. The chevrons point down in narrow panels and stay still when reduced motion is enabled.
- **Edit List** groups lists by type, marks unsaved drafts and adds undo, redo, text sizes and an expanded editor.
- **Settings** includes English and French, light and dark themes, and a system theme that follows your device.
- **Data** separates list transfers from full backups. You can review changes before importing a file.

</details>

## Install or update

FastDork is a Manifest V3 extension. The [manifest](manifest.json) lists the version and browser permissions.

1. On GitHub, select **Code → Download ZIP**. Extract the archive where you want to keep FastDork.
2. Open `brave://extensions` in Brave or `chrome://extensions` in Chrome.
3. Enable **Developer mode** and select **Load unpacked**.
4. Choose the extracted folder that directly contains [manifest.json](manifest.json) and [FastDork.html](FastDork.html). Pin FastDork for quick access.

**Updating an existing installation?** Save drafts and [export a backup](#back-up-and-restore) first. Keep the extension in the same folder and use **Reload** on its extension card after updating the files. Check **Settings** for **v1.0.0**.

<details>
<summary>Moving from FastDork Preview or seeing two icons?</summary>

**Seeing two FastDork icons?** Open each one and check the version in **Settings**. This release shows **v1.0.0** and FastDork Preview shows **v0.28**. You can also check the full names on your browser’s Extensions page. Each installation has its own lists, settings and status badge.

**Moving from Preview?** Save your edits in Preview, export **Lists only** and import the file in FastDork. Check the names marked as skipped before removing the old installation. If a name is already in use, rename the source list and export it again to keep both copies.

</details>

## Quick start

1. In **FastDork**, choose **One Domain** to use a list of queries with one domain, or **One Dork** to use one query template with a list of entries.
2. Fill in **Target**, choose a **Search Engine** and select a **Dork List**. The orange button shows how many tabs would open. The limit is **20 tabs**.
3. Select **Open tabs** to review the count, target and **Tab and page delay**. Choose **Cancel** or press **Esc** to leave without opening tabs. **Confirm** opens them.

To keep results in a list, review the [import options](#import-demos) before confirming.

<details>
<summary>Home screen and display settings</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
    <img src="docs/home-light.png" width="476" alt="FastDork home with Google and the built-in Exts list selected. The button reads Open 6 tabs.">
  </picture>
</p>

| Control | What it does |
| --- | --- |
| **Keep choices** | Remembers the mode, target, engine and list for your next visit. The ⓘ button explains what is saved. |
| **Settings → Keep FastDork Open** | Opens the side panel when available. If the panel cannot be shown, FastDork opens or focuses the editor in a tab. |
| **Settings → ⋯ → Appearance** | Changes the theme and language. To protect an unsaved entry, a language change may take effect the next time you open FastDork. |

**Français** · Dans **Settings → ⋯ → Appearance**, choisis **Français** puis **Apply**. Tu retrouveras ce menu sous **Réglages → ⋯ → Apparence**.

</details>

## Edit lists

<p align="center">
  <img src="docs/editor.png" width="476" alt="Edit List shows all six entries in Exts at 16 px, with the Saved status and editing controls.">
</p>

1. In **Settings → Manage Lists**, choose **New**. Pick **Dork** for queries or targets and **Result** for saved or imported results.
2. Enter a name using 1–15 letters (A–Z, a–z), digits or hyphens, then select **Create**. Two lists can share a name if their types differ.
3. Open **Edit List**, choose the list and enter one item per line. The type badge and line count identify the current list.
4. Choose **Save list** to save your edits and remove duplicates. Return to **Manage Lists** and use **⋯** beside a saved list to rename, duplicate or delete it. Duplicating a list copies the saved text.

**Reserved prefixes** · Names cannot start with `List-D-`, `List-R-`, `tab2Save-`, `saveOption`, `userSite`, `defaultSite` or `DATA_RESULT` (case-sensitive). When renaming or duplicating an older list without a category, also avoid `D-` and `R-`.

**Paste** appends text and removes blank lines and duplicates. **Clear** empties the draft. You can undo both actions. **Copy** copies everything in the editor, including unsaved edits.

<details>
<summary>Recover a draft and use keyboard shortcuts</summary>

**Unsaved** marks edits that still need saving. Reopen the same view in the same browser window and select the list marked **Draft** to recover a session draft. The popup and side panel keep separate drafts. Save or copy your edits before closing the window, restarting the browser or reloading the extension.

If another view has changed the saved list, **Keep draft** preserves your edits. Copy them before choosing **Reload saved list**. **Discard** asks for confirmation.

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Undo | ⌘ Z | Ctrl Z |
| Redo | ⌘ Shift Z | Ctrl Shift Z |
| Save list | ⌘ S | Ctrl S |
| Expand or collapse | ⌘ Shift Enter | Ctrl Shift Enter |
| Leave expanded view | Esc | Esc |

The editor offers 12, 14 and 16 px text. Undo history belongs to the current draft and ends when the view closes. When the top tabs have focus, use **←** and **→** to switch tabs or **Home** and **End** to jump to the first or last tab.

</details>

## Add a site

Open **Settings → Manage Sites**. If the domain is already listed, choose **Edit** beside its name. For a new site, choose **Add New**. The form opens in a separate tab.

1. In **Domain**, enter the hostname alone, such as `example.com`. Leave out the protocol, port and path. You cannot change this field after saving.
2. To include the site in the **Search Engine** menu, enable **Use as a search engine** and enter its **Base URL**. **URL parameters** are optional. Leave the switch off for an import-only site.
3. **Link selectors** is required. It takes CSS selectors for the items on your page. In **Data type**, choose **Link URL** to save addresses or **Visible text** to save the displayed words.
4. Choose **Save Configuration**. After the confirmation, the tab closes. Reopen **Manage Sites** to review the saved entry.

Saving a site does not grant browser access to it. Check the [extension permissions](manifest.json) before relying on page imports.

<details>
<summary>See Manage Sites and the Add New form</summary>

<p align="center">
  <img src="docs/manage-sites.png" width="476" alt="Manage Sites shows Add New in the upper right, with Edit and Delete next to custom entries.">
</p>

<p align="center">
  <img src="docs/add-site.png" width="680" alt="Add New Site Configuration form with Domain, Use as a search engine, Link selectors, Data type and Save Configuration.">
</p>

</details>

<details>
<summary>Edit, reset or delete a site</summary>

**Edit** opens the saved settings. The domain stays locked. Turning off **Use as a search engine** keeps the saved URL and parameters. Expand **Advanced** to review page matching, pagination and when to pause for a human check.

- **Default** marks an original configuration.
- **Overridden** means a default has been customized. **Reset** restores the original settings.
- **Custom** marks a separate entry. **Delete** removes it after confirmation.

If another tab saved changes first, copy any edits you want to keep before choosing **Reload saved configuration**.

<p align="center">
  <img src="docs/google-site-settings.png" width="680" alt="Saved Google settings with the domain, search engine options, data type and Advanced section collapsed.">
</p>

</details>

## Import demos

**Auto-import** saves results to a **Result** list. In **Tab settings**, turn on **Auto-import results** and choose the destination under **Save imports to**. If the menu is empty, [create a Result list](#edit-lists) first.

<p align="center">
  <img src="docs/tab-settings.png" width="476" alt="Tab settings before confirmation, with Auto-import results enabled and Exam selected under Save imports to.">
</p>

After you select **Confirm**, open **Edit List** and select the destination to follow the line count. Choose **Stop Auto Import** to end the import.

How many results appear at once depends on the number of tabs open for the import and how many results each page shows. On supported sites, the count can keep growing as additional pages load.

The toolbar icon is orange when idle. Blue **RUN** means an import is active. Green **OK** means it finished. Red **!** means it was blocked or interrupted. Open FastDork to read the message.

**Manual import** adds entries from the active page. In **Edit List**, select the destination and choose **Import from …** beside the list picker. To load a JSON file instead, use [Settings → Data → Import](#back-up-and-restore).

<details>
<summary>Watch a manual import</summary>

Two sample links appear below the existing entry in **Exam**. The header briefly shows **2 imported** beside the line count, then returns to **Saved**.

<p align="center">
  <img src="docs/example-manual-import.gif" width="476" alt="The cursor switches from Exts to Exam in Edit List. A manual import adds two sample links. Selecting Copy shows a centered confirmation.">
</p>

</details>

Both animations use offline examples recorded in Brave. The addresses under `example.test` are placeholders.

## Back up and restore

Open **Settings → Data → Export**. Both downloads are **unencrypted JSON files**. Save any drafts you want to keep first. Theme, language, editor text size and unsaved drafts are excluded.

| Export | Contents | Import behavior |
| --- | --- | --- |
| **Lists only** (default) | Saved list names and entries, including results | Adds new lists. Existing lists, drafts and settings stay in place. |
| **Full backup** | Saved lists, preferences, site configurations and saved selections when **Keep choices** is on | Can add lists only or replace the current data with **Full restore**. |

In **Settings → Data → Import**, choose or drop a file and expand **Review list changes**. Each file starts in **Lists only** mode. A name already used in the same category, including one reserved by a recoverable draft, is skipped.

> **Before a full restore**, select **Download a copy** and check the message that appears. FastDork can download a full backup even if it fails validation. **If you see a validation warning, stop.** Fix the reported problem and make a new backup that passes validation before replacing your data.

Only restore a backup you trust. Review the destinations and settings in the file. Both confirmations are required because a full restore replaces lists and settings, stops active imports and discards drafts across open windows.

Changing the file or import mode clears the confirmations. If local data changes during review, select the file again. **Settings → ⋯ → Reset All Data** clears custom data and drafts and restores defaults.

<details>
<summary>Import limits</summary>

A file can contain up to 32 MiB, 250 lists, 50,000 lines per list, 100,000 lines in total and 100 sites. List names can contain up to 128 characters and entries up to 8,192 characters. In **Lists only** mode, the combined collection must also fit the list and line limits. Browser storage limits still apply.

</details>

## FAQ

**Why is the Import button missing?** It appears in **Edit List** when the active page matches a supported site configuration. During an automatic import, the same area shows the controls for that import.

**Why is my list missing from a menu?** The home screen shows **Dork** lists. **Save imports to** shows **Result** lists. Open **Edit List** to see both categories.

**Why is my saved site missing from Search Engine?** In [Manage Sites](#add-a-site), choose **Edit** and check **Use as a search engine** and **Base URL**. A site saved for imports alone stays out of that menu.

**Do my lists sync between browsers or profiles?** Each installation keeps its own data. Use [Lists only](#back-up-and-restore) to transfer saved lists without replacing settings.

## Privacy and permissions

FastDork stores saved lists and preferences in browser extension storage. Opening a search sends the query to the selected service. Use only sites and data you are authorized to access.

Review list names and contents before sharing an export. A valid JSON file can still contain sensitive information or unwanted settings. Check the site permissions in the [manifest](manifest.json) and review any custom destinations in **Settings → Manage Sites**.

## License

FastDork is released under the [MIT License](LICENCE). TomNomNom’s webpaste inspired the page import feature.
