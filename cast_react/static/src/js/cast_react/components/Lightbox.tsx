// Full-window view of gallery pictures, built on <dialog> so that focus
// handling and the Escape key come from the browser.

import { type CSSProperties, useEffect, useRef } from "react";
import { t } from "../texts";
import { BackIcon, CloseIcon, ForwardIcon } from "./icons";

export interface LightboxImage {
  src: string;
  srcset: string;
  avifSrcset: string;
  sizes: string;
  width: number | undefined;
  height: number | undefined;
  alt: string;
  caption: string;
}

export function imageFromLink(link: HTMLAnchorElement): LightboxImage {
  const data = link.dataset;
  const width = Number.parseInt(data.modalWidth ?? "", 10);
  const height = Number.parseInt(data.modalHeight ?? "", 10);
  return {
    src: link.getAttribute("href") ?? "",
    srcset: data.modalSrcset ?? "",
    avifSrcset: data.modalSrcsetAvif ?? "",
    sizes: data.modalSizes ?? "",
    width: Number.isNaN(width) ? undefined : width,
    height: Number.isNaN(height) ? undefined : height,
    alt: link.querySelector("img")?.getAttribute("alt") ?? "",
    caption: data.caption ?? "",
  };
}

export function Lightbox({
  images,
  index,
  origin,
  onChange,
  onClose,
}: {
  images: LightboxImage[];
  index: number;
  // Where the thumbnail is on the screen (--x, --y, --r): the view opens like an iris from there.
  origin?: Record<string, string>;
  onChange: (index: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const image = images[index];

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open && typeof element.showModal === "function") {
      element.showModal(); // This focuses the first button.
    }
    closeButton.current?.focus();
  }, []);

  // Closing through the dialog lets the browser run its own close steps.
  const close = () => {
    const element = dialog.current;
    if (element?.open && typeof element.close === "function") {
      element.close();
    } else {
      onClose();
    }
  };

  if (!image) {
    return null;
  }
  const many = images.length > 1;
  const previous = () => onChange((index - 1 + images.length) % images.length);
  const next = () => onChange((index + 1) % images.length);

  return (
    <dialog
      ref={dialog}
      className="cr-viewer"
      aria-label={many ? t("Picture %(number)s of %(total)s", { number: index + 1, total: images.length }) : t("Picture")}
      style={origin as CSSProperties}
      onClose={onClose}
      onClick={(event) => {
        // A click beside the picture closes the view.
        if (event.target instanceof Element && !event.target.closest("img, button, figcaption")) {
          close();
        }
      }}
      onKeyDown={(event) => {
        if (many && event.key === "ArrowLeft") {
          previous();
        } else if (many && event.key === "ArrowRight") {
          next();
        }
      }}
    >
      <figure>
        <picture>
          {image.avifSrcset && <source srcSet={image.avifSrcset} sizes={image.sizes || undefined} type="image/avif" />}
          <img
            key={image.src}
            src={image.src}
            srcSet={image.srcset || undefined}
            sizes={image.sizes || undefined}
            width={image.width}
            height={image.height}
            alt={image.alt}
          />
        </picture>
        {image.caption && <figcaption>{image.caption}</figcaption>}
      </figure>
      <div className="cr-viewer-tools">
        {many && (
          <>
            <span className="cr-viewer-count">
              {t("%(number)s of %(total)s", { number: index + 1, total: images.length })}
            </span>
            <button type="button" className="cr-knob" onClick={previous} aria-label={t("Previous picture")}>
              <BackIcon />
            </button>
            <button type="button" className="cr-knob" onClick={next} aria-label={t("Next picture")}>
              <ForwardIcon />
            </button>
          </>
        )}
        <button
          type="button"
          className="cr-knob"
          onClick={close}
          aria-label={t("Close the picture view")}
          ref={closeButton}
        >
          <CloseIcon />
        </button>
      </div>
    </dialog>
  );
}
