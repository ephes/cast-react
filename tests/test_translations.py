"""The theme's German catalog: complete, compiled, and used by the templates and the app."""

import gettext
import json
import re
from pathlib import Path

import pytest
from cast import devdata
from django.template import Context, Template
from django.template.loader import render_to_string
from django.utils import translation
from wagtail.models import Site

from cast_react.texts import CONTEXT, TEXTS

PACKAGE = Path(__file__).parents[1] / "cast_react"
CATALOG = PACKAGE / "locale" / "de" / "LC_MESSAGES" / "django.mo"
APP = PACKAGE / "static" / "src" / "js" / "cast_react"
# t("…"); a text that is no literal could not be translated.
TEXT_CALL = re.compile(r"""(?<![\w.$])t\(\s*(?:"([^"\n]*)"|(?!english))""")
PLACEHOLDER = re.compile(r"%\(\w+\)s")


def app_texts() -> set[str]:
    sources = [path for path in APP.rglob("*") if path.suffix in {".tsx", ".ts"}]
    return {match[1] for path in sources for match in TEXT_CALL.finditer(path.read_text("utf-8"))}


def test_every_text_of_the_app_is_listed_for_translation():
    assert app_texts() == set(TEXTS)


def test_every_text_of_the_app_has_a_german_translation_with_the_same_placeholders():
    with CATALOG.open("rb") as handle:
        messages = gettext.GNUTranslations(handle)._catalog
    for text in TEXTS:
        german = messages.get(f"{CONTEXT}\x04{text}")
        assert german, f"no translation: {text}"
        assert sorted(PLACEHOLDER.findall(german)) == sorted(PLACEHOLDER.findall(text))


def test_no_message_of_the_theme_is_left_untranslated():
    assert 'msgstr ""\n\n' not in CATALOG.with_suffix(".po").read_text("utf-8").split("\n\n", 1)[1] + "\n"


def render_texts() -> str:
    return Template("{% load cast_react_tags %}{% cast_react_texts %}").render(Context())


@pytest.mark.parametrize("language", ["en", "en-gb"])
def test_an_english_page_hands_over_no_texts(language, settings):
    settings.LANGUAGE_CODE = "de"
    with translation.override(language):
        assert render_texts() == ""


def test_a_german_page_hands_its_texts_to_the_app():
    with translation.override("de"):
        html = render_texts()
    texts = json.loads(re.fullmatch(r'<script id="cast-react-texts" type="application/json">(.*)</script>', html)[1])
    assert texts["Read more"] == "Weiterlesen"
    assert "System" not in texts  # the same in both languages


@pytest.fixture
def blog(db):
    user = devdata.create_user(name="mara")
    podcast = devdata.create_podcast(owner=user, site=Site.objects.get(is_default_site=True))
    podcast.template_base_dir = "react"
    podcast.save()
    return podcast


@pytest.mark.parametrize(
    ("language", "expected", "absent"),
    [
        ("de", ['id="cast-react-texts"', "braucht JavaScript"], ["needs JavaScript"]),
        ("en", ["needs JavaScript"], ["cast-react-texts", "braucht JavaScript"]),
    ],
)
def test_blog_page_in_the_language_of_the_site(client, blog, settings, language, expected, absent):
    settings.LANGUAGE_CODE = language
    with translation.override(language):
        html = client.get(blog.url).content.decode()
    assert f'<html lang="{language}">' in html
    for text in expected:
        assert text in html
    for text in absent:
        assert text not in html


@pytest.mark.parametrize(
    ("template", "german", "english"),
    [
        ("400.html", "Ungültige Anfrage", "Bad request"),
        ("403.html", "Kein Zugriff", "Not allowed"),
        ("403_csrf.html", "Das Formular ist abgelaufen", "The form expired"),
        ("404.html", "Seite nicht gefunden", "Page not found"),
        ("500.html", "Serverfehler", "Server error"),
    ],
)
def test_error_pages_are_translated(template, german, english):
    for language, text in (("de", german), ("en", english)):
        with translation.override(language):
            html = render_to_string(f"cast/react/{template}")
        assert f'<html lang="{language}">' in html
        assert f"<h1>{text}</h1>" in html


def test_appearance_menu_is_translated():
    with translation.override("de"):
        html = render_to_string("cast/react/_appearance_menu.html")
    assert 'aria-label="Darstellung: System"' in html
    assert 'data-appearance-label="Darstellung: Dunkel"' in html
    assert "<span>Hell</span>" in html
    assert "Appearance" not in html
