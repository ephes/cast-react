// The forms to comment and to reply. Django renders the comments themselves
// (`#cr-comment-list`); after a new one the list is taken from a fresh page.

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createPortal } from "react-dom";
import { refreshElement } from "../navigation";
import { t } from "../texts";
import type { CommentSecurityData } from "../types";

interface CommentConfig {
  postUrl: string;
  csrfToken: string;
  security: CommentSecurityData;
}

const CONFIG_ID = "cr-comment-config";
const LIST_ID = "cr-comment-list";

export function readCommentConfig(doc: Document = document): CommentConfig | null {
  try {
    const value = JSON.parse(doc.getElementById(CONFIG_ID)?.textContent ?? "null") as Partial<CommentConfig> | null;
    return value?.postUrl && value.security?.security_hash ? (value as CommentConfig) : null;
  } catch {
    return null;
  }
}

// The signature that lets a comment through is only valid for a while.
async function renewConfig(): Promise<CommentConfig | null> {
  await refreshElement(CONFIG_ID);
  return readCommentConfig();
}

interface CommentResponse {
  success?: boolean;
  errors?: Record<string, string> | string;
  // Sent to staff only, so that spammers cannot tell their verdict.
  is_moderated?: boolean;
  // Sent to everyone when the comment waits for approval (django-cast 0.2.71 and newer).
  awaiting_approval?: boolean;
  comment_id?: string;
}

interface Draft {
  name: string;
  email: string;
  text: string;
}

// What somebody was writing, by post and answered comment. The form goes with its page, and
// "back" should bring the words again, as it does when the browser loads the pages itself.
const drafts = new Map<string, Draft>();

// Django accepts a comment signature for two hours; renew it well before that.
const SECURITY_MAX_AGE_SECONDS = 60 * 60;

type Outcome = { kind: "idle" } | { kind: "sending" } | { kind: "held" } | { kind: "failed"; message: string };

function errorText(errors: CommentResponse["errors"]): string {
  if (!errors) {
    return "";
  }
  if (typeof errors === "string") {
    return errors;
  }
  // The server sends field errors as small HTML snippets; show their text only.
  return Object.values(errors)
    .map((value) => new DOMParser().parseFromString(String(value), "text/html").body.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

function CommentForm({
  parent,
  onPosted,
  onCancel,
}: {
  parent: number | null;
  onPosted: (held: boolean, commentId?: string) => void;
  onCancel?: () => void;
}) {
  const [draftKey] = useState(() => `${readCommentConfig()?.security.object_pk ?? ""}:${parent ?? ""}`);
  const [{ name, email, text }, setDraft] = useState<Draft>(
    () => drafts.get(draftKey) ?? { name: "", email: "", text: "" },
  );
  const write = (change: Partial<Draft>) => {
    // The browser can fill in several fields at once, before this form is drawn again.
    const next = { ...(drafts.get(draftKey) ?? { name, email, text }), ...change };
    drafts.set(draftKey, next);
    setDraft(next);
  };
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const id = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (outcome.kind === "sending") {
      return;
    }
    let config = readCommentConfig();
    if (!config) {
      return;
    }
    setOutcome({ kind: "sending" });
    const age = Date.now() / 1000 - Number(config.security.timestamp);
    if (!Number.isFinite(age) || age > SECURITY_MAX_AGE_SECONDS) {
      try {
        const { content_type, object_pk } = config.security;
        const fresh = await renewConfig();
        // Only a signature for the same post may replace the one of this form.
        if (
          fresh?.security.content_type === content_type &&
          String(fresh.security.object_pk) === String(object_pk)
        ) {
          config = fresh;
        }
      } catch {
        // Send with the signature at hand; the server decides.
      }
    }
    const signature = config.security;
    const body = new URLSearchParams({
      content_type: signature.content_type,
      object_pk: String(signature.object_pk),
      timestamp: String(signature.timestamp),
      security_hash: signature.security_hash,
      name,
      email,
      title: "",
      comment: text,
      parent: parent === null ? "" : String(parent),
    });
    try {
      const response = await fetch(config.postUrl, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-CSRFToken": config.csrfToken,
          "X-Requested-With": "XMLHttpRequest",
        },
        body,
      });
      const result = (await response.json().catch(() => ({}))) as CommentResponse;
      if (response.ok && result.success) {
        drafts.delete(draftKey);
        setDraft({ name, email, text: "" });
        const held = Boolean(result.awaiting_approval || result.is_moderated);
        setOutcome({ kind: held ? "held" : "idle" });
        onPosted(held, result.comment_id);
        return;
      }
      const detail = errorText(result.errors);
      setOutcome({
        kind: "failed",
        message: detail
          ? t("The comment was not saved: %(reason)s", { reason: detail })
          : t("The comment was not saved. Send it again; if that fails, copy your text and reload the page."),
      });
    } catch {
      setOutcome({
        kind: "failed",
        message: t("The comment could not be sent. Check your connection and send it again."),
      });
    }
  };

  return (
    <form className="cr-form-fields" onSubmit={(event) => void submit(event)}>
      <p className="cr-field">
        <label htmlFor={`${id}-name`}>{t("My name is")}</label>
        <input
          id={`${id}-name`}
          type="text"
          autoComplete="name"
          required
          value={name}
          onChange={(event) => write({ name: event.target.value })}
        />
      </p>
      <p className="cr-field">
        <label htmlFor={`${id}-email`}>{t("My email (not shown)")}</label>
        <input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => write({ email: event.target.value })}
        />
      </p>
      <p className="cr-field">
        <label htmlFor={`${id}-text`}>{parent === null ? t("My comment") : t("My reply")}</label>
        <textarea
          id={`${id}-text`}
          rows={4}
          required
          readOnly={outcome.kind === "sending"}
          value={text}
          onChange={(event) => write({ text: event.target.value })}
        />
      </p>
      <p className="cr-send">
        <button type="submit" className="cr-button" disabled={outcome.kind === "sending"}>
          {outcome.kind === "sending" ? t("Sending…") : t("Send")}
        </button>
        {onCancel && (
          <button type="button" className="cr-textknob"
            onClick={() => {
              drafts.delete(draftKey);
              onCancel();
            }}
          >
            {t("Cancel")}
          </button>
        )}
      </p>
      <p role="status" className={outcome.kind === "held" ? "cr-said" : outcome.kind === "failed" ? "cr-trouble" : ""}>
        {outcome.kind === "held" && t("Thank you. Your comment appears once it has been approved.")}
        {outcome.kind === "failed" && outcome.message}
      </p>
    </form>
  );
}

// The new comment stands above the form, often out of the window: go there, or it looks lost.
function showComment(id: string): void {
  const comment = document.getElementById(`comment-${id}`);
  if (comment) {
    comment.tabIndex = -1;
    comment.focus({ preventScroll: true });
    comment.scrollIntoView(); // At the top: the dock covers the bottom of the window.
  }
}

// Django renders a reply button and an empty slot below every comment. The
// form opens in the slot of the comment whose button was pressed.
export function CommentForms() {
  const [replyTo, setReplyTo] = useState<{ id: number; slot: Element } | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-cr-reply]") : null;
      const slot = button ? document.getElementById(`cr-reply-${button.dataset.crReply}`) : null;
      if (button && slot) {
        opener.current = button;
        setReplyTo({ id: Number(button.dataset.crReply), slot });
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    replyTo?.slot.querySelector<HTMLInputElement>("input")?.focus();
  }, [replyTo]);

  const close = () => {
    setReplyTo(null);
    opener.current?.focus();
  };
  const posted = async (held: boolean, parent: number | null, commentId?: string) => {
    // A held comment is not on the page yet, and its form keeps the notice readable.
    if (held) {
      return;
    }
    if (parent !== null) {
      setReplyTo(null);
    }
    // Somebody who is already writing a reply stays there.
    const writesReply = parent === null && document.activeElement?.closest('[id^="cr-reply-"]');
    const refreshed = await refreshElement(LIST_ID).catch(() => false);
    if (refreshed && parent === null && replyTo) {
      // A reply somebody is still writing moves into the new list with its text.
      document.getElementById(replyTo.slot.id)?.replaceWith(replyTo.slot);
    }
    if (refreshed && commentId && !writesReply) {
      showComment(commentId);
    }
  };

  return (
    <>
      <CommentForm parent={null} onPosted={(held, id) => void posted(held, null, id)} />
      {replyTo &&
        createPortal(
          <CommentForm parent={replyTo.id} onPosted={(held, id) => void posted(held, replyTo.id, id)} onCancel={close} />,
          replyTo.slot,
          replyTo.id,
        )}
    </>
  );
}
