import { afterEach, describe, expect, test, vi } from "vitest";
import { clearJsonCache, fetchJson } from "@/api";
import { Pagination } from "@/components/Pagination";
import { loadTexts, pageLocale, t } from "@/texts";
import { cleanup, render } from "./helpers";

function handOver(texts: Record<string, string> | string): void {
  document.getElementById("cast-react-texts")?.remove();
  const script = document.createElement("script");
  script.id = "cast-react-texts";
  script.type = "application/json";
  script.textContent = typeof texts === "string" ? texts : JSON.stringify(texts);
  document.head.append(script);
  loadTexts();
}

afterEach(async () => {
  await cleanup();
  document.getElementById("cast-react-texts")?.remove();
  document.documentElement.removeAttribute("lang");
  loadTexts();
});

describe("texts of the app", () => {
  test("are English without translations, also when the JSON is unusable", () => {
    expect(t("Skip to content")).toBe("Skip to content");
    expect(t("Page %(page)s", { page: 2 })).toBe("Page 2");
    handOver("{broken");
    expect(t("Skip to content")).toBe("Skip to content");
    handOver("null");
    expect(t("Skip to content")).toBe("Skip to content");
  });

  test("a value that looks like a placeholder or a replacement pattern stays as it is", () => {
    expect(t("Go to %(title)s", { title: "$& %(title)s" })).toBe("Go to $& %(title)s");
  });

  test("dates follow the language of the page", () => {
    document.documentElement.lang = "de";
    expect(pageLocale()).toBe("de");
    document.documentElement.removeAttribute("lang");
    expect(pageLocale()).toBe(navigator.language);
  });

  test("components show the translations and keep English for the rest", async () => {
    handOver({ Next: "Weiter", Pages: "Seiten", "Page %(page)s": "Seite %(page)s" });
    const container = await render(
      <Pagination current={2} total={3} hrefFor={(page) => `?page=${page}`} prefetchFor={() => []} />,
    );
    expect(container.querySelector("nav")?.getAttribute("aria-label")).toBe("Seiten");
    expect(container.querySelector('[href="?page=1"][aria-label]')?.getAttribute("aria-label")).toBe("Seite 1");
    expect(container.textContent).toContain("Weiter");
    expect(container.textContent).toContain("Previous");
  });

  test("a failed request is explained in the language of the page, not by the browser", async () => {
    handOver({
      "The server could not be reached.": "Der Server ist nicht erreichbar.",
      "The server's answer could not be read.": "Die Antwort des Servers ist nicht lesbar.",
    });
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetch.mockResolvedValueOnce(new Response("<html>"));
    vi.stubGlobal("fetch", fetch);
    await expect(fetchJson("/api/")).rejects.toThrow("Der Server ist nicht erreichbar.");
    clearJsonCache();
    await expect(fetchJson("/api/")).rejects.toThrow("Die Antwort des Servers ist nicht lesbar.");
    vi.unstubAllGlobals();
  });
});
