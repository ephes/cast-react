// The app's own texts. English is built in and serves as the key; a page in
// another language hands over its translations as JSON (`cast_react_texts` in
// base.html). Every text used here is also listed in cast_react/texts.py.
let translations: Record<string, string> = {};

export function loadTexts(): void {
  translations = {};
  try {
    translations = JSON.parse(document.getElementById("cast-react-texts")?.textContent || "{}") ?? {};
  } catch {
    // Without usable translations the app stays English.
  }
}
loadTexts();

/** The page's language for dates and sorting, or the browser's when the page names none. */
export function pageLocale(): string {
  return document.documentElement.lang.split("@", 1)[0].trim().replaceAll("_", "-") || navigator.language;
}

// Fills Python-style placeholders such as `%(title)s`.
export function t(english: string, values: Record<string, string | number> = {}): string {
  return (translations[english] || english).replace(/%\((\w+)\)s/g, (placeholder, name) => String(values[name] ?? placeholder));
}
