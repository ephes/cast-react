// The parts of a page that React takes over. Django writes a placeholder of the
// same size and wording into each `[data-cr-island]`, so nothing moves when the
// component replaces it.

import { type ReactNode, StrictMode, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { type Root, createRoot } from "react-dom/client";
import { CommentForms } from "./components/Comments";
import { Lightbox, type LightboxImage, imageFromLink } from "./components/Lightbox";
import { MiniPlayer } from "./player/MiniPlayer";
import { Player } from "./player/Player";
import { Transcript } from "./player/Transcript";
import { readTrack } from "./tracks";

// A transcript is long; it is loaded when somebody opens it.
function OnceOpen({ details, children }: { details: HTMLDetailsElement | null; children: ReactNode }) {
  const [open, setOpen] = useState(details?.open ?? true);
  useEffect(() => {
    const update = () => details?.open && setOpen(true);
    details?.addEventListener("toggle", update);
    return () => details?.removeEventListener("toggle", update);
  }, [details]);
  return open ? children : null;
}

function render(element: HTMLElement): ReactNode {
  const { crIsland, audio = "" } = element.dataset;
  if (crIsland === "comment-form") {
    return <CommentForms />;
  }
  const track = readTrack(audio);
  if (!track) {
    return null;
  }
  if (crIsland === "player") {
    const strip = element.querySelector(".cr-strip")?.outerHTML;
    return <Player track={track} strip={strip} secondary={element.hasAttribute("data-secondary")} />;
  }
  if (crIsland === "transcript") {
    return (
      <OnceOpen details={element.closest("details")}>
        <Transcript track={track} />
      </OnceOpen>
    );
  }
  return null;
}

let roots: Root[] = [];

export function mountIslands(): void {
  for (const element of document.querySelectorAll<HTMLElement>("[data-cr-island]:not([data-cr-mounted])")) {
    const content = render(element);
    if (content === null) {
      continue; // Leave what Django rendered.
    }
    element.setAttribute("data-cr-mounted", "");
    element.replaceChildren();
    const root = createRoot(element);
    roots.push(root);
    // At once, so that a view transition and the next frame show the finished page.
    flushSync(() => root.render(<StrictMode>{content}</StrictMode>));
  }
}

let closeLightbox: (() => void) | null = null;

export function unmountIslands(): void {
  closeLightbox?.();
  for (const root of roots) {
    root.unmount();
  }
  roots = [];
}

let dock: Root | null = null;

export function mountDock(): void {
  const element = document.getElementById("cr-dock");
  if (element && !dock) {
    dock = createRoot(element);
    dock.render(
      <StrictMode>
        <MiniPlayer />
      </StrictMode>,
    );
  }
}

interface LightboxHostProps {
  images: LightboxImage[];
  start: number;
  origin: Record<string, string>;
  onClose: () => void;
}

function LightboxHost({ start, ...props }: LightboxHostProps) {
  const [index, setIndex] = useState(start);
  return <Lightbox {...props} index={index} onChange={setIndex} />;
}

export function openLightbox(link: HTMLAnchorElement): void {
  const gallery = link.closest(".cast-gallery") ?? link.parentElement ?? link;
  const links = Array.from(gallery.querySelectorAll<HTMLAnchorElement>("a.cast-gallery-link"));
  if (!links.includes(link)) {
    links.push(link);
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const box = (link.querySelector("img") ?? link).getBoundingClientRect();
  const origin = {
    "--x": `${Math.round(box.left + box.width / 2)}px`,
    "--y": `${Math.round(box.top + box.height / 2)}px`,
    "--r": `${Math.round(Math.min(box.width, box.height) / 2)}px`,
  };
  closeLightbox?.();
  const close = () => {
    closeLightbox = null;
    root.unmount();
    host.remove();
    // Back to the picture the reader came from.
    link.focus();
  };
  closeLightbox = close;
  root.render(
    <LightboxHost images={links.map(imageFromLink)} start={links.indexOf(link)} origin={origin} onClose={close} />,
  );
}
