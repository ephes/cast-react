// The choice between day, night and "like my device": three radio buttons that
// Django renders in the menu.

import { COLOR_SCHEMES, storeColorScheme, subscribeColorScheme } from "./colorScheme";

const SELECTOR = 'input[type="radio"][name="cr-scheme"]';

export function initAppearance(): () => void {
  const choices = Array.from(document.querySelectorAll<HTMLInputElement>(SELECTOR));
  const listeners = new AbortController();
  for (const choice of choices) {
    choice.addEventListener(
      "change",
      () => {
        const scheme = COLOR_SCHEMES.find((name) => name === choice.value);
        if (scheme && choice.checked) {
          storeColorScheme(scheme);
        }
      },
      { signal: listeners.signal },
    );
  }
  const unsubscribe = subscribeColorScheme((scheme) => {
    for (const choice of choices) {
      choice.checked = choice.value === scheme;
    }
  });
  return () => {
    listeners.abort();
    unsubscribe();
  };
}
