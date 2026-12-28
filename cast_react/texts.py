"""Texts that the React app shows, translated by the theme's catalog.

The JavaScript carries the English texts itself (`t("…")` in `cast_react/texts.ts`)
and uses them as keys. A page in another language hands its translations over
as JSON; an English page has none. This is the way of django-cast's own audio
player (`cast.player_texts`).

All messages have the context "cast-react": the catalogs of all apps are merged,
and a plain "Reply" or "Title" would also replace the texts of Wagtail.
"""

from django.utils import translation

CONTEXT = "cast-react"


def pgettext(context: str, message: str) -> str:
    """Mark a message for the catalog and return the English text unchanged."""
    return message


TEXTS = (
    pgettext("cast-react", "The comment was not saved: %(reason)s"),
    pgettext(
        "cast-react", "The comment was not saved. Send it again; if that fails, copy your text and reload the page."
    ),
    pgettext("cast-react", "The comment could not be sent. Check your connection and send it again."),
    pgettext("cast-react", "My name is"),
    pgettext("cast-react", "My email (not shown)"),
    pgettext("cast-react", "My comment"),
    pgettext("cast-react", "My reply"),
    pgettext("cast-react", "Sending…"),
    pgettext("cast-react", "Send"),
    pgettext("cast-react", "Cancel"),
    pgettext("cast-react", "Thank you. Your comment appears once it has been approved."),
    pgettext("cast-react", "Picture %(number)s of %(total)s"),
    pgettext("cast-react", "Picture"),
    pgettext("cast-react", "%(number)s of %(total)s"),
    pgettext("cast-react", "Previous picture"),
    pgettext("cast-react", "Next picture"),
    pgettext("cast-react", "Close the picture view"),
    pgettext("cast-react", "Loading"),
    pgettext("cast-react", "Playing"),
    pgettext("cast-react", "Paused"),
    pgettext("cast-react", "Could not be loaded"),
    pgettext("cast-react", "Pause %(title)s"),
    pgettext("cast-react", "Continue %(title)s"),
    pgettext("cast-react", "Play %(title)s"),
    pgettext("cast-react", "Now playing"),
    pgettext("cast-react", "Pause"),
    pgettext("cast-react", "Play"),
    pgettext("cast-react", "The audio could not be loaded"),
    pgettext("cast-react", "Back %(count)s seconds"),
    pgettext("cast-react", "Forward %(count)s seconds"),
    pgettext("cast-react", "Stop and close the player"),
    pgettext("cast-react", "Position in the episode"),
    pgettext("cast-react", "%(time)s of %(duration)s"),
    pgettext("cast-react", "Link copied"),
    pgettext("cast-react", "Copying is blocked here"),
    pgettext("cast-react", "Link to this moment"),
    pgettext("cast-react", "Audio player: %(title)s"),
    pgettext("cast-react", "of %(duration)s"),
    pgettext("cast-react", "Chapter %(number)s of %(total)s"),
    pgettext("cast-react", "Playback speed %(rate)s×. Change to %(next)s×"),
    pgettext("cast-react", "Turn sound on"),
    pgettext("cast-react", "Mute"),
    pgettext("cast-react", "This audio file could not be loaded. Check your connection and press play again."),
    pgettext("cast-react", "Play from %(time)s"),
    pgettext("cast-react", "The transcript could not be loaded."),
    pgettext("cast-react", "Load transcript again"),
    pgettext("cast-react", "Loading transcript…"),
    pgettext("cast-react", "This episode has no transcript text yet."),
    pgettext("cast-react", "Search for"),
    pgettext("cast-react", "Follow while listening"),
    pgettext("cast-react", "1 line matches"),
    pgettext("cast-react", "%(count)s lines match"),
    pgettext(
        "cast-react", "Transcript text. Use the arrow keys to move through the lines and Enter to play from a line."
    ),
    pgettext("cast-react", "No line contains “%(query)s”."),
)


def translated_texts() -> dict[str, str]:
    """The texts that differ from English in the active language."""
    translations = {english: translation.pgettext(CONTEXT, english) for english in TEXTS}
    return {english: text for english, text in translations.items() if text != english}
