<p align="center">
  <img src="img/icon.png" width="64" height="64" alt="">
</p>

<h1 align="center">FastDork</h1>

<p align="center"><strong>Run saved searches and collect results in one list</strong></p>

<p align="center">
  <a href="manifest.json"><img src="https://img.shields.io/badge/version-v1.1.0-orange?style=for-the-badge" height="28" alt="Version v1.1.0"></a>
  &nbsp;
  <a href="LICENCE"><img src="https://img.shields.io/badge/license-MIT-blue?style=for-the-badge" height="28" alt="MIT license"></a>
  &nbsp;
  <a href="https://github.com/SKVNDR/FastDork/stargazers"><img src="https://img.shields.io/github/stars/SKVNDR/FastDork?style=for-the-badge&amp;logo=github&amp;color=gold" height="28" alt="GitHub stars"></a>
  &nbsp;
  <a href="https://github.com/SKVNDR/FastDork/issues"><img src="https://img.shields.io/github/issues/SKVNDR/FastDork?style=for-the-badge&amp;logo=github&amp;color=red" height="28" alt="Open GitHub issues"></a>
</p>

<p align="center">
  <a href="#installation">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#automatic-and-manual-import">Imports</a> ·
  <a href="#managing-lists">Lists</a> ·
  <a href="#adding-a-site">Sites</a> ·
  <a href="#backup-and-restore">Backups</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#faq">FAQ</a>
</p>

FastDork is an extension for **Chromium-based browsers** such as Chrome and Brave. Save advanced searches (*dorks*) once and reuse them across domains for authorized pentesting, bug bounty programs or general web research. Each search opens in its own tab. Collect links manually from one page or automatically from multiple tabs.

<p align="center">
  <picture>
    <source media="(max-width: 520px)" srcset="docs/example-tab-colors-mobile.gif">
    <img src="docs/example-tab-colors.gif" width="752" alt="Six Google tabs each add 10 links to Result, bringing the count to 60. The .php tab advances to page 2 and adds 10 more for a total of 70. All six icons turn green and RUN changes to OK.">
  </picture>
  <br>
  <sub><strong>Six Google tabs, 70 links.</strong> In this example, each tab adds 10 links to <strong>Result</strong> (60 total). The <code>.php</code> tab adds 10 more on page 2.<br>
  Offline demo using <code>example.com</code>. <a href="#google-with-one-domain">Google setup</a> · <a href="#github-with-one-dork">GitHub example</a></sub>
</p>

## Key features

- **Reuse searches.** A **Dork List** holds the searches or targets you want to use again.
- **Collect links or text.** Save results from the current page or several tabs to a **Result List**.
- **[Extract JS paths](#extract-js-paths).** List paths referenced in a page’s HTML and JavaScript.
- **Review everything in one place.** Find a link, remove duplicates on save and download the list as a text file.
- **Keep your work.** Pin favorite lists, resume drafts and export a local backup.

## Installation

1. Download the FastDork ZIP from the [latest release](https://github.com/SKVNDR/FastDork/releases/latest) and extract it to a folder you want to keep.
2. Open your browser’s extensions page (`chrome://extensions` or `brave://extensions`).
3. Enable **Developer mode**, click **Load unpacked** and select the folder containing [manifest.json](manifest.json).
4. Pin FastDork to your toolbar for quick access.

**Updating?** Save your drafts and [export a backup](#backup-and-restore) first. Replace the extension files in the same folder, then click **Reload** on the extension card.

## Quick start

Open FastDork from the toolbar or side panel. **`$t` is short for `$target`.** Both mark the part of a search that FastDork replaces.

| Mode | Where to put the placeholder |
| --- | --- |
| **One Domain** | Enter a domain in **Target**. Use `$t` in each list entry, such as `site:$t "user guide"`. |
| **One Dork** | Put `"$t" language:shell` in **Target**. List one domain per line, such as `example.com`. |

1. Choose a mode, fill in **Target** and select a **Search Engine** and a **Dork List**. The orange button shows how many tabs will open, up to 20.
2. Click **Open tabs** to review the target, tab count and delay. To collect results, turn on **Auto-import results** and choose a **Result List** under **Save imports to**.
3. Click **Confirm** to start or press **Esc** to cancel. To see the saved links, open **Edit List** and select the destination list.

**Keep choices** remembers the mode, target, engine and list. To keep the extension visible alongside your tabs, turn on **Settings → Keep FastDork Open**.

## Examples

These examples save links to **Result**, the default list on new installations. You can use any of your existing result lists.

### Google with One Domain

This offline demo uses `example.com` for a fictional bug bounty program. The built-in **Exts** list opens one Google tab per file extension. The collected links cover the program’s scope, rules and reporting guidelines.

1. Choose **One Domain** and enter an in-scope domain. Select **Google** and **Exts**.
2. Click **Open 6 tabs**, enable **Auto-import results**, choose **Result** and click **Confirm**.
3. Open **Edit List → Result** to see links from all six tabs in one place.

<details>
<summary>Watch the Google setup</summary>

<p align="center">
  <img src="docs/example-google-exts.gif" width="476" alt="FastDork shows the six entries in Exts, previews six Google tabs and collects sample links in Result.">
  <br>
  <sub>Recorded offline with sample program links.</sub>
</p>

</details>

### GitHub with One Dork

Your team is moving its documentation. Which shell scripts still mention the old domains?

1. Open **Edit List → Domain**. The built-in list contains `example.com` and three fictional subdomains (`subdomain.example.com`, `dev.example.com` and `test.example.com`).
2. In **FastDork**, choose **One Dork** and enter `"$target" language:shell` in **Target**. Select **GitHub** and **Domain**.
3. Click **Open 4 tabs**, enable **Auto-import results**, choose **Result** under **Save imports to** and click **Confirm**.

Each tab runs the same search with a different domain in place of `$target` or `$t`.

<p align="center">
  <img src="docs/example-auto-import.gif" width="476" alt="FastDork uses the four entries in Domain to preview four GitHub tabs, then collects sample shell script links in Result.">
  <br>
  <sub>Offline simulation. The ten GitHub links shown are fictional.</sub>
</p>

<details>
<summary>See the GitHub setup</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
    <img src="docs/home-light.png" width="476" alt="One Dork with GitHub and the Domain list. The button reads Open 4 tabs.">
  </picture>
</p>

<p align="center">
  <img src="docs/domain-list.png" width="476" alt="Edit List shows example.com and three subdomains, one per line in Domain.">
</p>

<p align="center">
  <img src="docs/tab-settings.png" width="476" alt="Tab settings for four searches with Result selected under Save imports to.">
</p>

</details>

In **Edit List → Result**, use **Find in list** to locate `publish.sh` among the saved links.

<p align="center">
  <img src="docs/editor.png" width="476" alt="Find in list highlights publish.sh in a GitHub link saved in Result.">
</p>

## Automatic and manual import

**Auto-import** collects results as tabs and pages load. The number added at once depends on the open tabs and the results available on each page. Follow the line count in **Edit List** or click **Stop Auto Import** to finish early.

**Each tab has its own icon.** Orange means waiting, blue means importing and green means done. A red icon means that tab needs attention.

**The toolbar tracks the whole import.** It shows **RUN** while tabs are working and **OK** when the last one finishes. If you see a red **!**, open FastDork to check what interrupted the import.

**Manual import** saves results from the page you're viewing. In **Edit List**, select a destination and click **Import from …** beside the list picker.

<details>
<summary>Watch an offline example with two sample links</summary>

<p align="center">
  <img src="docs/example-manual-import.gif" width="476" alt="A manual import adds two links to Result. The user copies the updated list.">
</p>

</details>

### Extract JS paths

In **Edit List**, select a list and click **Extract JS paths**. FastDork looks for quoted paths that start with `/` in the active page’s HTML and JavaScript. It may also fetch linked scripts to read them.

For example, if `"/docs/getting-started"` appears three times, FastDork adds `/docs/getting-started` to the editor once. It removes exact duplicates but doesn’t check whether the paths exist. Review the entries, then click **Save list** to keep them.

## Managing lists

1. Open **Settings → Manage Lists → New**. Choose **Dork** for searches or targets and **Result** for collected links or text.
2. Choose a name for your list and click **Create**.
3. In **Edit List**, select the list, enter one item per line and click **Save list**. Saving removes blank lines and exact duplicates.

Use **⋯** beside the list picker to pin, rename, duplicate or delete a list. **Undo** restores the last deleted list while the prompt is visible.

**Edit List → ⋯ → Download as .txt** saves the current list as a UTF-8 text file, such as `Exts.txt` or `Result.txt`. It includes unsaved edits and leaves the saved list unchanged.

The **Paste** button appends text to the end of the list and removes blank lines and exact duplicates. One **Undo** reverses the whole paste. **Copy** includes unsaved edits.

To continue an unsaved edit in another window, open **Settings → ⋯ → Drafts** and select **Resume**. See [draft recovery](docs/data-guide.md#recover-drafts-and-deleted-lists) for details.

## Adding a site

Open **Settings → Manage Sites**. Choose **Add New** for a new site or **Edit** beside an existing one.

1. In **Domain**, enter the hostname alone, such as `example.com`. You cannot change it after saving.
2. To show the site in **Search Engine**, enable **Use as a search engine** and enter its **Base URL**. Leave the switch off for an import-only site.
3. Fill in **Link selectors** for the items on the page. Under **Data type**, choose **Link URL** or **Visible text**.
4. Click **Save Configuration**. The tab closes and the entry appears in **Manage Sites**.

Saving a site does not grant browser access to it. Check the [extension permissions](manifest.json) before importing from a page.

<details>
<summary>See Manage Sites and the Add New form</summary>

<p align="center">
  <img src="docs/manage-sites.png" width="476" alt="Manage Sites with the Add New button and saved site configurations.">
</p>

<p align="center">
  <img src="docs/add-site.png" width="680" alt="New site form with Domain, search engine options, Link selectors and Data type.">
</p>

</details>

<details>
<summary>Edit, reset or delete a site</summary>

Choose **Edit** to review a configuration. **Reset** restores the original settings of an overridden default site. **Delete** removes a custom site after confirmation.

<p align="center">
  <img src="docs/google-site-settings.png" width="680" alt="An existing configuration with the domain locked and Advanced settings collapsed.">
</p>

</details>

## Backup and restore

Save any drafts you want to keep, then open **Settings → Data → Export**. Both downloads are **unencrypted JSON files**.

| Export | What it contains | When to use it |
| --- | --- | --- |
| **Lists only** | Saved lists and their contents | Transfer lists without replacing existing ones. |
| **Full backup** | Saved lists, site configurations and preferences | Restore a setup or import just its lists. |

Open **Settings → Data → Import**, choose the file and review **Compare lists**. The default **Lists only** mode skips names already in use in the same category.

> **Full restore replaces your lists and settings and clears drafts.** Only use a trusted backup. Select **Download a copy** first. If you see a validation warning, stop and [check the backup](docs/data-guide.md#import-a-backup) before continuing.

See the [data guide](docs/data-guide.md) for import limits, backup exclusions and draft recovery.

## Keyboard shortcuts

Select a word before pressing **⌘ F** or **Ctrl F** to search for it in the current list. **Find in list** ignores letter case.

| In the editor | macOS | Windows / Linux |
| --- | --- | --- |
| Find in list | ⌘ F | Ctrl F |
| Next or previous match | Enter or Shift Enter | Enter or Shift Enter |
| Undo | ⌘ Z | Ctrl Z |
| Redo | ⌘ Shift Z or ⌘ Y | Ctrl Shift Z or Ctrl Y |
| Save list | ⌘ S | Ctrl S |
| Expand or collapse | ⌘ Shift Enter | Ctrl Shift Enter |
| Close search or leave expanded view | Esc | Esc |

## FAQ

**Can I repeat `$t` in a search?** Yes. Use the same lowercase spelling throughout each search. If you mix `$target` and `$t`, FastDork replaces only `$target`.

**Why is Open tabs disabled?** The standalone editor is for managing lists. Open FastDork from the toolbar or side panel to run searches.

**Why is the Import button missing?** It appears when the active page matches a supported site. During auto-import, that space shows the current import controls.

**Why is my list missing from a menu?** The home screen shows **Dork** lists. **Save imports to** shows **Result** lists. **Edit List** shows both.

**Do lists sync between browsers?** Each browser profile keeps its own lists. Use [Lists only](#backup-and-restore) to transfer them.

## Privacy and license

FastDork stores lists and preferences in your browser profile. Your chosen search engine receives the searches you run. Review exports before sharing them and only use sites and data you have permission to access.

FastDork is released under the [MIT License](LICENCE). TomNomNom’s webpaste inspired the page import feature.
