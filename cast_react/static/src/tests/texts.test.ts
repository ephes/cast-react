import { afterEach, describe, expect, test } from "vitest";
import { loadTexts, t } from "@/texts";

function handOver(texts: Record<string, string> | string): void {
  document.getElementById("cast-react-texts")?.remove();
  const script = document.createElement("script");
  script.id = "cast-react-texts";
  script.type = "application/json";
  script.textContent = typeof texts === "string" ? texts : JSON.stringify(texts);
  document.head.append(script);
  loadTexts();
}

afterEach(() => {
  document.getElementById("cast-react-texts")?.remove();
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

  test("translations replace the English texts and leave the rest", () => {
    handOver({ "Page %(page)s": "Seite %(page)s" });
    expect(t("Page %(page)s", { page: 3 })).toBe("Seite 3");
    expect(t("Transcript")).toBe("Transcript");
  });
});
