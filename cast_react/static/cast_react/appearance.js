// Apply the saved appearance before the first paint. Loaded as a blocking file, not
// inline, so that it works under a strict Content Security Policy. Keep the lookup
// in sync with colorScheme.ts.
try {
  const scheme = localStorage.getItem("cast-color-scheme") ?? localStorage.getItem("cast-react-color-scheme");
  if (scheme === "light" || scheme === "dark") document.documentElement.dataset.colorScheme = scheme;
} catch {}
