import { act } from "react";
import { CommentForms } from "@/components/Comments";
import { forgetPages } from "@/navigation";
import { cleanup, click, jsonResponse, render, settle } from "./helpers";
import { htmlResponse, pageHtml, showPage } from "./page";

const HELD = "Thank you. Your comment appears once it has been approved.";

function postPage(texts: string[], age = 0, hash = "hash"): string {
  const security = {
    content_type: "cast.episode",
    object_pk: "3",
    timestamp: Math.floor(Date.now() / 1000) - age,
    security_hash: hash,
  };
  return pageHtml({
    kind: "post",
    main: `<div id="cr-comment-list">${texts
      .map((text, index) => `<p id="comment-${index + 1}">${text}</p><button data-cr-reply="${index + 1}"></button><div id="cr-reply-${index + 1}"></div>`)
      .join("")}</div>
      <script type="application/json" id="cr-comment-config">${JSON.stringify({ postUrl: "/comments/", csrfToken: "token", security })}</script>`,
  });
}

let answer: Record<string, unknown>;
let refreshed: string;
let sent: URLSearchParams[];

function typeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

async function send(form: HTMLFormElement, text: string): Promise<void> {
  await act(async () => {
    typeValue(form.querySelector<HTMLInputElement>('input[type="text"]')!, "Henrik");
    typeValue(form.querySelector("textarea")!, text);
  });
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await settle();
  await settle();
}

beforeEach(() => {
  forgetPages();
  answer = { success: true };
  sent = [];
  showPage(postPage(["First"]), "/show/one/");
  refreshed = postPage(["First", "Second"]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        sent.push(init.body as URLSearchParams);
        return jsonResponse(answer);
      }
      return htmlResponse(refreshed);
    }),
  );
});

afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
});

const listText = () => document.getElementById("cr-comment-list")?.textContent;

it("sends a comment and shows the list with it", async () => {
  const view = await render(<CommentForms />);
  await send(view.querySelector("form")!, "Second");
  expect(sent[0].get("name")).toBe("Henrik");
  expect(sent[0].get("comment")).toBe("Second");
  expect(sent[0].get("parent")).toBe("");
  expect(sent[0].get("security_hash")).toBe("hash");
  expect(listText()).toContain("Second");
  expect(view.querySelector("textarea")?.value).toBe("");
});

it("keeps the text and gives the reason when the server refuses", async () => {
  answer = { success: false, errors: { comment: "<ul><li>Too short</li></ul>" } };
  const view = await render(<CommentForms />);
  await send(view.querySelector("form")!, "x");
  expect(view.querySelector('[role="status"]')?.textContent).toBe("The comment was not saved: Too short");
  expect(view.querySelector("textarea")?.value).toBe("x");
});

it.each([{ awaiting_approval: true }, { is_moderated: true }])("says that a held comment waits: %o", async (held) => {
  answer = { success: true, ...held };
  const view = await render(<CommentForms />);
  await send(view.querySelector("form")!, "Held");
  expect(view.querySelector('[role="status"]')?.textContent).toBe(HELD);
  expect(listText()).not.toContain("Second");
});

it("opens a reply below its comment, sends the parent and closes again", async () => {
  await render(<CommentForms />);
  await click(document.querySelector('[data-cr-reply="1"]'));
  const reply = document.querySelector<HTMLFormElement>("#cr-reply-1 form")!;
  expect(reply.contains(document.activeElement)).toBe(true);
  await send(reply, "Second");
  expect(sent[0].get("parent")).toBe("1");
  expect(document.querySelector("#cr-reply-1 form")).toBeNull();
  expect(listText()).toContain("Second");
});

it("keeps the reply form with the notice while the reply is held", async () => {
  answer = { success: true, awaiting_approval: true };
  await render(<CommentForms />);
  await click(document.querySelector('[data-cr-reply="1"]'));
  await send(document.querySelector<HTMLFormElement>("#cr-reply-1 form")!, "Held");
  expect(document.querySelector('#cr-reply-1 [role="status"]')?.textContent).toBe(HELD);
});

it("keeps a reply somebody is writing when the list is renewed", async () => {
  const view = await render(<CommentForms />);
  await click(document.querySelector('[data-cr-reply="1"]'));
  await act(async () => typeValue(document.querySelector<HTMLTextAreaElement>("#cr-reply-1 textarea")!, "Half a tho"));
  await send(view.querySelector("form")!, "Second");
  expect(listText()).toContain("Second");
  expect(document.querySelector<HTMLTextAreaElement>("#cr-reply-1 textarea")?.value).toBe("Half a tho");
});

it("renews an old signature before sending", async () => {
  showPage(postPage(["First"], 2 * 60 * 60, "old"), "/show/one/");
  refreshed = postPage(["First"], 0, "new");
  const view = await render(<CommentForms />);
  await send(view.querySelector("form")!, "Late");
  expect(sent[0].get("security_hash")).toBe("new");
});

it("goes to the comment that was just posted", async () => {
  answer = { success: true, comment_id: "2" };
  const shown = vi.fn();
  Element.prototype.scrollIntoView = shown;
  const view = await render(<CommentForms />);
  await send(view.querySelector("form")!, "Second");
  expect(document.activeElement?.textContent).toBe("Second");
  expect(shown.mock.contexts).toEqual([document.getElementById("comment-2")]);
});

it("does not take somebody away from a reply", async () => {
  answer = { success: true, comment_id: "2" };
  const shown = vi.fn();
  Element.prototype.scrollIntoView = shown;
  const view = await render(<CommentForms />);
  await click(document.querySelector('[data-cr-reply="1"]'));
  await send(view.querySelector("form")!, "Second");
  expect(shown).not.toHaveBeenCalled();
});

it("brings a comment and a reply back that somebody was writing before leaving the page", async () => {
  const write = async (field: HTMLTextAreaElement | null, text: string) => act(async () => typeValue(field!, text));
  const text = (selector: string) => document.querySelector<HTMLTextAreaElement>(selector)?.value;
  await render(<CommentForms />);
  await write(document.querySelector("textarea"), "Half a comment");
  await click(document.querySelector('[data-cr-reply="1"]'));
  await write(document.querySelector("#cr-reply-1 textarea"), "Half a reply");

  await cleanup();
  showPage(postPage(["First"]).replace('"object_pk":"3"', '"object_pk":"4"'), "/show/two/");
  await render(<CommentForms />);
  expect(text("textarea")).toBe("");

  await cleanup();
  showPage(postPage(["First"]), "/show/one/");
  const view = await render(<CommentForms />);
  expect(view.querySelector("textarea")?.value).toBe("Half a comment");
  await click(document.querySelector('[data-cr-reply="1"]'));
  expect(text("#cr-reply-1 textarea")).toBe("Half a reply");
  await click(document.querySelector("#cr-reply-1 .cr-textknob"));
  await click(document.querySelector('[data-cr-reply="1"]'));
  expect(text("#cr-reply-1 textarea")).toBe("");
  await send(view.querySelector("form")!, "Second");

  await cleanup();
  const after = await render(<CommentForms />);
  expect(after.querySelector("textarea")?.value).toBe("");
});
