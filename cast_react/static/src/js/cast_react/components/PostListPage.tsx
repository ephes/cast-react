// The blog index: description, search and filters, and the paginated posts.

import { useEffect, useMemo, useRef, useState } from "react";
import { facetCountsUrl, postDetailUrl, postListRequest, requestKey, useJson } from "../api";
import type { Config } from "../config";
import { Link, go } from "../navigation";
import { ArticleIcon, PauseIcon, PlayIcon } from "./icons";
import { toggle, usePlayerSelector } from "../player/store";
import { parsePostHtml } from "../postHtml";
import { detailHref, isPlainClick, listHref, settleScroll } from "../router";
import { t } from "../texts";
import { formatDuration } from "../time";
import type { FacetCountsFromApi, Filters, PlayerPayload, Post, PostsFromApi } from "../types";
import { FILTER_KEYS } from "../types";
import { FilterPanel } from "./FilterPanel";
import { FollowLinks } from "./FollowLinks";
import { Pagination } from "./Pagination";
import { PostContent } from "./PostContent";
import { SubscribeLinks } from "./SubscribeLinks";

// Page types seen in list answers, so the detail request can ask for the right type.
export const knownPageTypes = new Map<string, string>();

// What the store says about this episode; "idle" while another one (or none) is loaded.
function useEpisodeStatus(track: PlayerPayload) {
  return usePlayerSelector((state) => (state.track?.audioId === track.audioId ? state.status : "idle"));
}

// The round button that leads an episode's row in the track list.
function PlayEpisodeButton({ track }: { track: PlayerPayload }) {
  const status = useEpisodeStatus(track);
  const playing = status === "playing" || status === "loading";
  return (
    <button
      type="button"
      className="cr-play-episode"
      data-loading={status === "loading" || undefined}
      onClick={() => toggle(track)}
      aria-label={
        playing
          ? t("Pause %(title)s", { title: track.title })
          : status === "paused"
            ? t("Continue %(title)s", { title: track.title })
            : t("Play %(title)s", { title: track.title })
      }
    >
      {playing ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
    </button>
  );
}

// Says in words which row belongs to the episode in the player.
function EpisodeState({ track }: { track: PlayerPayload }) {
  const status = useEpisodeStatus(track);
  if (status === "idle") {
    return null;
  }
  const text = {
    loading: t("Loading"),
    playing: t("Playing"),
    paused: t("Paused"),
    error: t("Could not be loaded"),
  }[status];
  return <span className="cr-post-row__state">{text}</span>;
}

function PostRow({ post, config }: { post: Post; config: Config }) {
  const href = detailHref(config.blogUrl, post.meta.slug, config.appendSlash);
  const parsed = useMemo(
    () => parsePostHtml(post.html_overview ?? "", { playerSlots: "none", permalink: href, excludeDetail: true }),
    [post.html_overview, href],
  );
  const prefetch = [postDetailUrl(config, post.meta.slug, post.meta.type)];
  const track = parsed.players[0];
  const cover = post.cover_image_poster_url || track?.poster || "";
  const duration = track?.duration ? formatDuration(track.duration) : "";
  return (
    <li className="cr-post-row">
      <article>
        <div className="cr-post-row__lead">
          {track ? (
            <PlayEpisodeButton track={track} />
          ) : (
            <span className="cr-post-row__kind" aria-hidden="true">
              <ArticleIcon size={22} />
            </span>
          )}
        </div>
        <div className="cr-post-row__body">
          <h2 className="cr-post-row__title">
            <Link href={href} prefetch={prefetch}>
              {post.title}
            </Link>
          </h2>
          <p className="cr-post-row__meta">
            {parsed.meta.date && <time dateTime={parsed.meta.dateTime}>{parsed.meta.date}</time>}
            {duration && <span className="cr-post-row__duration">{duration}</span>}
            {track && <EpisodeState track={track} />}
          </p>
          {parsed.html && <PostContent html={parsed.html} className="cr-prose cr-prose--teaser" />}
          <p className="cr-post-row__more">
            <Link href={href} prefetch={prefetch} aria-label={t("Read more about %(title)s", { title: post.title })}>
              {t("Read more")}
            </Link>
          </p>
        </div>
        {cover && !parsed.hasImage && (
          <Link className="cr-post-row__cover" href={href} prefetch={prefetch} tabIndex={-1} aria-hidden="true">
            <img src={cover} alt="" width={160} height={160} loading="lazy" decoding="async" />
          </Link>
        )}
      </article>
    </li>
  );
}

// On wide screens the show block scrolls inside itself when it is taller than the window.
// Only some browsers let the keyboard reach such a box, so it becomes a tab stop while it scrolls.
function useScrollsInside<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => setScrolls(box.scrollHeight > box.clientHeight + 1));
    // The box changes with the window, its parts with their content (a font that arrives late).
    for (const part of [box, ...box.children]) {
      observer.observe(part);
    }
    return () => observer.disconnect();
  }, []);
  return [ref, scrolls] as const;
}

function describeFilters(filters: Filters): string {
  return FILTER_KEYS.some((key) => filters[key])
    ? t("No post matches this search and these filters.")
    : t("Nothing has been published here yet.");
}

export function PostListPage({ config, filters, page }: { config: Config; filters: Filters; page: number }) {
  const clearFilters = useRef<() => void>(null);
  const [show, showScrolls] = useScrollsInside<HTMLDivElement>();
  const listRequest = postListRequest(config, filters, page);
  const listKey = requestKey(listRequest);
  const posts = useJson<PostsFromApi>(listRequest);
  const facets = useJson<FacetCountsFromApi>(facetCountsUrl(config, filters));
  const current = posts.dataUrl === listKey;
  const items = posts.data?.items ?? null;
  const totalPages = posts.data ? Math.max(1, Math.ceil(posts.data.meta.total_count / config.pageSize)) : 1;
  const hasFilters = FILTER_KEYS.some((key) => filters[key]);

  useEffect(() => {
    for (const post of posts.data?.items ?? []) {
      knownPageTypes.set(post.meta.slug, post.meta.type);
    }
  }, [posts.data]);

  useEffect(() => {
    document.title = config.blogTitle;
  }, [config.blogTitle]);

  useEffect(() => {
    if (current) {
      settleScroll();
    }
  }, [current, listKey]);

  const prefetchFor = (target: Filters, targetPage: number) => [
    postListRequest(config, target, targetPage),
    facetCountsUrl(config, target),
  ];
  const changeFilters = (next: Filters, typing: boolean) => {
    // Typing a search replaces the history entry, so "back" does not step through every pause.
    go(listHref(config.blogUrl, next, 1), prefetchFor(next, 1), { keepScroll: true, replace: typing && hasFilters });
  };

  return (
    <div className="cr-list">
      <div
        className="cr-list__intro cr-show"
        ref={show}
        {...(showScrolls && { tabIndex: 0, role: "region", "aria-label": t("About %(title)s", { title: config.blogTitle }) })}
      >
        {config.subscribe?.coverUrl && (
          <img className="cr-show__cover" src={config.subscribe.coverUrl} alt="" width={320} height={320} decoding="async" />
        )}
        <div className="cr-show__heading">
          <h1>{config.blogTitle}</h1>
          {config.blogSubtitle && <p className="cr-list__subtitle">{config.blogSubtitle}</p>}
        </div>
        {config.blogDescriptionHtml && (
          <div className="cr-prose cr-list__description" dangerouslySetInnerHTML={{ __html: config.blogDescriptionHtml }} />
        )}
        <SubscribeLinks config={config} />
        <FollowLinks config={config} />
      </div>
      <FilterPanel ref={clearFilters} filters={filters} facetCounts={facets.data?.facet_counts ?? null} onChange={changeFilters} />
      <section className="cr-list__posts" aria-label={t("Posts")} aria-busy={posts.loading}>
        {hasFilters && posts.data && (
          <p className="cr-list__summary" role="status">
            {posts.data.meta.total_count === 1
              ? t("1 post found.")
              : t("%(count)s posts found.", { count: posts.data.meta.total_count })}{" "}
            <Link
              href={config.blogUrl}
              prefetch={prefetchFor({}, 1)}
              keepScroll
              onClick={(event) => {
                if (isPlainClick(event)) clearFilters.current?.();
              }}
            >
              {t("Clear search and filters")}
            </Link>
          </p>
        )}
        {posts.error && (
          <div className="cr-notice" role="alert">
            <p>
              {t("The posts could not be loaded.")} {posts.error.message}
            </p>
            <button type="button" className="cr-button" onClick={posts.reload}>
              {t("Load posts again")}
            </button>
          </div>
        )}
        {items === null && !posts.error && (
          <ul className="cr-post-list" aria-hidden="true">
            {[0, 1, 2].map((placeholder) => (
              <li key={placeholder} className="cr-post-row cr-post-row--placeholder">
                <span />
                <span />
                <span />
              </li>
            ))}
          </ul>
        )}
        {items !== null && items.length === 0 && !posts.loading && <p className="cr-notice">{describeFilters(filters)}</p>}
        {items !== null && items.length > 0 && (
          <ul className="cr-post-list" data-stale={!current || undefined}>
            {items.map((post) => (
              <PostRow key={post.id} post={post} config={config} />
            ))}
          </ul>
        )}
        <Pagination
          current={Math.min(page, totalPages)}
          total={totalPages}
          hrefFor={(target) => listHref(config.blogUrl, filters, target)}
          prefetchFor={(target) => prefetchFor(filters, target)}
        />
      </section>
    </div>
  );
}
