import type { Config } from "../config";
import { t } from "../texts";
import { FeedIcon, HeadphonesIcon, MailIcon, MusicIcon, PodcastIcon, VideoIcon } from "./icons";

const appIcons = { podcast: PodcastIcon, headphones: HeadphonesIcon, music: MusicIcon, video: VideoIcon };

export function SubscribeLinks({ config, episode = false }: { config: Config; episode?: boolean }) {
  const { subscribe } = config;
  if (!subscribe?.isPodcast) return null;
  const apps = subscribe.platformLinks.filter((link) => link.id !== "castro");
  const optionsUrl = subscribe.feedPageUrl || config.feedUrl;
  const more = optionsUrl || subscribe.podcastRssUrl;
  const { newsletterUrl } = subscribe;
  if (!more && apps.length === 0 && !newsletterUrl) return null;

  return (
    <div className={episode ? "cr-subscribe cr-subscribe--episode" : "cr-subscribe"}>
      <p className="cr-subscribe__label">
        {!episode
          ? t("Listen in your podcast app")
          : config.blogTitle
            ? t("Subscribe to %(title)s", { title: config.blogTitle })
            : t("Subscribe to the podcast")}
      </p>
      <div className="cr-subscribe__links">
        {apps.map((link) => {
          const Icon = appIcons[link.icon];
          return (
            <a className="cr-button cr-subscribe-app" key={link.id} href={link.url}>
              <Icon size={16} /> {link.label}
            </a>
          );
        })}
        {more && (
          <a className="cr-button cr-subscribe-app cr-subscribe__more" href={more}>
            <FeedIcon size={16} />
            {optionsUrl ? t("More options") : "RSS"}
          </a>
        )}
        {newsletterUrl && (
          <a className="cr-button cr-subscribe-app cr-subscribe__newsletter" href={newsletterUrl}>
            <MailIcon size={16} />
            {t("By email")}
          </a>
        )}
      </div>
    </div>
  );
}
