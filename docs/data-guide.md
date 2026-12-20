# FastDork data guide

## Recover drafts and deleted lists

The popup, side panel and editor tabs keep separate drafts. Use **Settings → ⋯ → Drafts → Resume** to move one to your current view. If another window changed the list, choose **Keep draft** and copy your edits before selecting **Reload saved list**.

Drafts last for the browser session by default. Enable **Keep drafts after restart** to store them locally until you save or discard them. Turning it off moves existing drafts back to session storage.

Select **Undo** to recover the last deleted list and its pin. Deleting another list replaces this option. Dismissing the bar, reloading the extension or ending the session clears it.

## Import a backup

Save your edits first. Even a full backup excludes drafts, deleted lists, pins, draft preferences, theme, language and editor text size. Exports are unencrypted JSON files. Keep them private.

Open **Settings → Data → Import**, choose a file and expand **Compare lists**.

- **Lists only** skips names already used by a list or draft in the same category. To keep both copies, rename the source list and export it again.
- **Full restore** replaces saved lists and settings across all windows, stops active imports and clears drafts, pins and deletion history. Draft retention returns to the session default.

For a full restore, use only your own trusted backup. Review removals and site destinations, then select **Download a copy**.

> **Stop if you see a validation warning.** A copy can download even when it fails validation. Fix the problem and make a new copy before checking both confirmation boxes.

If local data changes during review, select the file again.

## Import limits

| Item | Maximum |
| --- | --- |
| File size | 32 MiB |
| Lists | 250 |
| Lines per list | 50,000 |
| Total lines | 100,000 |
| Imported list name | 128 characters |
| Individual entry | 8,192 characters |
| Site configurations | 100 |

With **Lists only**, the combined collection must also fit the list and line limits. Browser storage limits still apply.
