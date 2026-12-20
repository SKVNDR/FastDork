// Shared by the form and the worker. Validate new names only. Restored names
// keep their original keys and, like all list labels, are displayed as text.
globalThis.fdListNames = Object.freeze({
  describe(key, french = false) {
    // Historical categories are part of the name and may distinguish two lists.
    const prefix = key.match(/^List-(?:[DR]-)?/)?.[0] || "";
    const category = prefix === "List-D-" ? "Dork" : prefix === "List-R-" ? "Result" : "List";
    const name = key.slice(prefix.length);
    const badge = category === name ? "" : category;
    const type = french && category === "Result" ? "Résultat" : category;
    return { category, name, badge, title: badge ? type + " · " + name : name };
  },
  normalize(value) {
    return value.trim().normalize("NFC");
  },
  valid(name) {
    // Count Unicode code points after normalization, without clipping pasted text.
    if (typeof name !== "string" || !name || name.length > 100 ||
        name !== this.normalize(name) || [...name].length > 50) return false;
    return !/\p{Default_Ignorable_Code_Point}/u.test(name) &&
      /^(?:\p{L}\p{M}*|[\p{Nd} _-])+$/u.test(name);
  },
});
