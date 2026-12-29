import { act, useState } from "react";
import { Lightbox, imageFromLink, type LightboxImage } from "@/components/Lightbox";
import { cleanup, click, render } from "./helpers";

function link(html: string): HTMLAnchorElement {
  const container = document.createElement("div");
  container.innerHTML = html;
  return container.querySelector("a")!;
}

const picture = (name: string, caption = ""): LightboxImage => ({
  src: `/media/${name}.jpg`,
  srcset: "",
  avifSrcset: "",
  sizes: "",
  width: undefined,
  height: undefined,
  alt: `${name} alt`,
  caption,
});

const pictures = [picture("one", "First"), picture("two"), picture("three", "Third")];

// The page owns the index, as PostContent does.
function Gallery({ images, start = 0, onClose }: { images: LightboxImage[]; start?: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  return <Lightbox images={images} index={index} onChange={setIndex} onClose={onClose} />;
}

async function press(element: Element, key: string): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

const shown = (view: HTMLElement) => view.querySelector<HTMLImageElement>(".cr-viewer img")?.getAttribute("src");

afterEach(async () => {
  await cleanup();
});

describe("imageFromLink", () => {
  it("reads the picture from the gallery link and its data attributes", () => {
    const image = imageFromLink(
      link(`<a href="/media/full.jpg"
        data-modal-srcset="/media/a.jpg 800w, /media/b.jpg 1600w"
        data-modal-srcset-avif="/media/a.avif 800w"
        data-modal-sizes="100vw"
        data-modal-width="1600"
        data-modal-height="900"
        data-caption="Studio desk"><img src="/media/thumb.jpg" alt="A desk"></a>`),
    );
    expect(image).toEqual({
      src: "/media/full.jpg",
      srcset: "/media/a.jpg 800w, /media/b.jpg 1600w",
      avifSrcset: "/media/a.avif 800w",
      sizes: "100vw",
      width: 1600,
      height: 900,
      alt: "A desk",
      caption: "Studio desk",
    });
  });

  it("leaves out what the link does not say", () => {
    const image = imageFromLink(link('<a href="/media/full.jpg" data-modal-width="wide"><span>no image</span></a>'));
    expect(image).toEqual({
      src: "/media/full.jpg",
      srcset: "",
      avifSrcset: "",
      sizes: "",
      width: undefined,
      height: undefined,
      alt: "",
      caption: "",
    });
  });
});

describe("Lightbox", () => {
  it("shows the picture with its sources, caption and position", async () => {
    const first = {
      ...picture("one", "First"),
      srcset: "/media/one-800.jpg 800w",
      avifSrcset: "/media/one.avif",
      sizes: "90vw",
      width: 800,
      height: 600,
    };
    const images = [first, picture("two")];
    const view = await render(<Gallery images={images} onClose={() => undefined} />);
    const dialog = view.querySelector("dialog")!;
    expect(dialog.getAttribute("aria-label")).toBe("Picture 1 of 2");
    const img = view.querySelector<HTMLImageElement>(".cr-viewer img")!;
    expect(img.getAttribute("src")).toBe("/media/one.jpg");
    expect(img.getAttribute("srcset")).toBe("/media/one-800.jpg 800w");
    expect(img.getAttribute("sizes")).toBe("90vw");
    expect(img.getAttribute("width")).toBe("800");
    expect(img.getAttribute("alt")).toBe("one alt");
    const avif = view.querySelector("source")!;
    expect(avif.getAttribute("type")).toBe("image/avif");
    expect(avif.getAttribute("srcset")).toBe("/media/one.avif");
    expect(view.querySelector("figcaption")?.textContent).toBe("First");
    expect(view.querySelector(".cr-viewer-count")?.textContent).toBe("1 of 2");
  });

  it("moves with the arrow keys and wraps around at both ends", async () => {
    const view = await render(<Gallery images={pictures} onClose={() => undefined} />);
    const dialog = view.querySelector("dialog")!;
    await press(dialog, "ArrowLeft");
    expect(shown(view)).toBe("/media/three.jpg");
    expect(dialog.getAttribute("aria-label")).toBe("Picture 3 of 3");
    await press(dialog, "ArrowRight");
    expect(shown(view)).toBe("/media/one.jpg");
    await press(dialog, "ArrowRight");
    expect(shown(view)).toBe("/media/two.jpg");
    // Other keys do not move.
    await press(dialog, "ArrowUp");
    expect(shown(view)).toBe("/media/two.jpg");
  });

  it("moves with the previous and next buttons", async () => {
    const view = await render(<Gallery images={pictures} start={2} onClose={() => undefined} />);
    await click(view.querySelector('[aria-label="Next picture"]'));
    expect(shown(view)).toBe("/media/one.jpg");
    await click(view.querySelector('[aria-label="Previous picture"]'));
    expect(shown(view)).toBe("/media/three.jpg");
  });

  it("offers no navigation for a single picture", async () => {
    const view = await render(<Gallery images={[picture("only")]} onClose={() => undefined} />);
    const dialog = view.querySelector("dialog")!;
    expect(dialog.getAttribute("aria-label")).toBe("Picture");
    expect(view.querySelector('[aria-label="Previous picture"]')).toBeNull();
    expect(view.querySelector('[aria-label="Next picture"]')).toBeNull();
    expect(view.querySelector(".cr-viewer-count")).toBeNull();
    await press(dialog, "ArrowRight");
    await press(dialog, "ArrowLeft");
    expect(shown(view)).toBe("/media/only.jpg");
  });

  it("starts at the close button, although the browser focuses the first one", async () => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
      this.querySelector("button")?.focus();
    };
    const view = await render(<Gallery images={pictures} onClose={() => undefined} />);
    expect(document.activeElement).toBe(view.querySelector('[aria-label="Close the picture view"]'));
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  });

  it("closes with the close button", async () => {
    const onClose = vi.fn();
    const view = await render(<Gallery images={pictures} onClose={onClose} />);
    await click(view.querySelector('[aria-label="Close the picture view"]'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a click beside the picture but not on the picture", async () => {
    const onClose = vi.fn();
    const view = await render(<Gallery images={pictures} onClose={onClose} />);
    await click(view.querySelector(".cr-viewer img"));
    expect(onClose).not.toHaveBeenCalled();
    await click(view.querySelector("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders nothing for an index without a picture", async () => {
    const view = await render(
      <Lightbox images={pictures} index={5} onChange={() => undefined} onClose={() => undefined} />,
    );
    expect(view.querySelector("dialog")).toBeNull();
  });
});
