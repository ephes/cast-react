import { initAppearance } from "@/appearance";
import { readColorScheme, storeColorScheme } from "@/colorScheme";
import appearanceScript from "../public/appearance.js?raw";

const sharedKey = "cast-color-scheme";
const legacyKey = "cast-react-color-scheme";
const otherLegacyKey = "cast-vue:color-scheme";
const rootElement = document.documentElement;
const applyBeforeStyles = new Function("document", appearanceScript);

let disconnect: (() => void) | undefined;

function mount(): Record<string, HTMLInputElement> {
  document.body.innerHTML = ["light", "dark", "system"]
    .map((value) => `<label><input type="radio" name="cr-scheme" value="${value}">${value}</label>`)
    .join("");
  disconnect = initAppearance();
  return Object.fromEntries(Array.from(document.querySelectorAll("input"), (input) => [input.value, input]));
}

const chosen = () => document.querySelector<HTMLInputElement>("input:checked")?.value;

function storageEvent(storageKey: string | null, storageArea = localStorage) {
  window.dispatchEvent(new StorageEvent("storage", { key: storageKey, storageArea }));
}

afterEach(() => {
  disconnect?.();
  disconnect = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  storeColorScheme("system");
  localStorage.clear();
  sessionStorage.clear();
});

describe("appearance choice", () => {
  it.each([["light", "light"], ["dark", "dark"], ["system", null]] as const)(
    "applies %s, keeps it for the next page and clears both legacy keys",
    (value, stored) => {
      localStorage.setItem(sharedKey, value === "light" ? "dark" : "light");
      localStorage.setItem(legacyKey, "dark");
      localStorage.setItem(otherLegacyKey, "dark");
      mount()[value].click();
      expect(rootElement.getAttribute("data-color-scheme")).toBe(stored);
      expect(localStorage.getItem(sharedKey)).toBe(stored);
      expect(localStorage.getItem(legacyKey)).toBeNull();
      expect(localStorage.getItem(otherLegacyKey)).toBeNull();
      const reloaded = document.implementation.createHTMLDocument();
      applyBeforeStyles(reloaded);
      expect(reloaded.documentElement.getAttribute("data-color-scheme")).toBe(stored);
    },
  );

  it("follows a choice made in another tab", () => {
    mount();
    expect(chosen()).toBe("system");
    sessionStorage.setItem(sharedKey, "light");
    storageEvent(sharedKey, sessionStorage);
    expect(chosen()).toBe("system");
    localStorage.setItem(sharedKey, "dark");
    storageEvent(sharedKey);
    expect(rootElement.dataset.colorScheme).toBe("dark");
    expect(chosen()).toBe("dark");
    localStorage.clear();
    storageEvent(null);
    expect(rootElement.hasAttribute("data-color-scheme")).toBe(false);
    expect(chosen()).toBe("system");
    localStorage.setItem(legacyKey, "light");
    storageEvent(legacyKey);
    expect(chosen()).toBe("light");
  });

  it("works for this page when storage throws", () => {
    const denied = () => {
      throw new Error("Storage blocked");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(denied);
    const { dark, system } = mount();
    expect(chosen()).toBe("system");
    dark.click();
    expect(rootElement.dataset.colorScheme).toBe("dark");
    system.click();
    expect(rootElement.hasAttribute("data-color-scheme")).toBe(false);
  });

  it("retains the page choice when only writing fails", () => {
    localStorage.setItem(sharedKey, "light");
    const failedWrite = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Storage full");
    });
    mount().dark.click();
    expect(localStorage.getItem(sharedKey)).toBe("light");
    expect(readColorScheme()).toBe("dark");
    failedWrite.mockRestore();
    localStorage.removeItem(sharedKey);
    storageEvent(sharedKey);
    expect(chosen()).toBe("system");
  });
});

describe("pre-paint appearance", () => {
  it.each([
    [null, null, undefined],
    [null, "dark", "dark"],
    ["light", "dark", "light"],
    ["invalid", "dark", undefined],
  ])("reads shared %s before legacy %s", (shared, legacy, expected) => {
    localStorage.setItem(otherLegacyKey, "dark");
    if (shared !== null) localStorage.setItem(sharedKey, shared);
    if (legacy !== null) localStorage.setItem(legacyKey, legacy);
    applyBeforeStyles(document);
    expect(rootElement.dataset.colorScheme).toBe(expected);
    expect(readColorScheme()).toBe(expected ?? "system");
  });

  it("ignores unavailable storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage blocked"); });
    expect(() => applyBeforeStyles(document)).not.toThrow();
    expect(rootElement.hasAttribute("data-color-scheme")).toBe(false);
  });
});
