from io import StringIO
from unittest.mock import Mock

import pytest
from cast.models import ItunesArtWork, Podcast
from django.core.management import call_command
from django.core.management.base import CommandError
from wagtail.models import Page, Site

from example.demo.management.commands import seed_demo


@pytest.fixture
def seed(db, settings, tmp_path, monkeypatch):
    settings.MEDIA_ROOT = tmp_path
    monkeypatch.setattr(seed_demo, "EPISODES", [])
    monkeypatch.setattr(seed_demo, "POSTS", [])
    monkeypatch.setattr(seed_demo, "ARCHIVE_TAGS", [])
    monkeypatch.setattr(seed_demo, "render_audio", Mock(return_value={}))
    return lambda: call_command("seed_demo", stdout=StringIO())


def test_reseed_only_replaces_the_demo_on_the_target_site(seed):
    seed()
    site = Site.objects.get(is_default_site=True)
    original = Podcast.objects.child_of(site.root_page).get(slug=seed_demo.PODCAST_SLUG)
    root = Page.get_first_root_node().add_child(instance=Page(title="Other site"))
    other_site = Site.objects.create(hostname="other.example", root_page=root)
    other = other_site.root_page.add_child(instance=Podcast(title="Other podcast", slug=seed_demo.PODCAST_SLUG))

    seed()

    assert Podcast.objects.filter(pk=other.pk).exists()
    assert not Podcast.objects.filter(pk=original.pk).exists()
    assert Podcast.objects.child_of(site.root_page).filter(slug=seed_demo.PODCAST_SLUG).count() == 1


def test_seed_gives_the_podcast_its_artwork_and_replaces_it_on_reseed(seed, django_capture_on_commit_callbacks):
    seed()
    first = Podcast.objects.get(slug=seed_demo.PODCAST_SLUG).itunes_artwork
    assert (first.original_width, first.original_height) == (1400, 1400)
    storage, first_name = first.original.storage, first.original.name

    with django_capture_on_commit_callbacks(execute=True):
        seed()

    second = Podcast.objects.get(slug=seed_demo.PODCAST_SLUG).itunes_artwork
    assert second.pk != first.pk
    assert list(ItunesArtWork.objects.values_list("pk", flat=True)) == [second.pk]
    assert storage.exists(second.original.name)
    assert not storage.exists(first_name)


def test_failed_reseed_keeps_the_artwork_file(seed, monkeypatch, django_capture_on_commit_callbacks):
    seed()
    artwork = Podcast.objects.get(slug=seed_demo.PODCAST_SLUG).itunes_artwork
    monkeypatch.setattr(seed_demo.Command, "_archive", Mock(side_effect=RuntimeError("archive failed")))

    with django_capture_on_commit_callbacks(execute=True), pytest.raises(RuntimeError, match="archive failed"):
        seed()

    assert artwork.original.storage.exists(artwork.original.name)


def test_seed_refuses_an_unmarked_page_at_the_target_slug(seed):
    site = Site.objects.get(is_default_site=True)
    existing = site.root_page.add_child(instance=Podcast(title="Existing podcast", slug=seed_demo.PODCAST_SLUG))

    with pytest.raises(CommandError, match="already in use"):
        seed()

    assert Podcast.objects.filter(pk=existing.pk).exists()
    seed_demo.render_audio.assert_not_called()


def test_seed_keeps_the_previous_demo_on_media_or_database_failure(seed, monkeypatch):
    seed()
    original = Podcast.objects.get(slug=seed_demo.PODCAST_SLUG)
    seed_demo.render_audio.side_effect = CommandError("ffmpeg failed")

    with pytest.raises(CommandError, match="ffmpeg failed"):
        seed()

    assert Podcast.objects.get(slug=seed_demo.PODCAST_SLUG).pk == original.pk
    seed_demo.render_audio.side_effect = None
    archive = Mock(side_effect=RuntimeError("archive failed"))
    monkeypatch.setattr(seed_demo.Command, "_archive", archive)

    with pytest.raises(RuntimeError, match="archive failed"):
        seed()

    assert Podcast.objects.get(slug=seed_demo.PODCAST_SLUG).pk == original.pk
