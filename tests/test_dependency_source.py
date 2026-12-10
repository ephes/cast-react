"""Check the theme's development dependency contracts."""

import tomllib
from pathlib import Path

import pytest
from packaging.markers import Marker
from packaging.specifiers import SpecifierSet

ROOT = Path(__file__).parents[1]
DEV_ENVIRONMENTS = ["python_full_version >= '3.11.5'"]


def test_lock_resolves_only_configured_environments():
    """The development lock skips Python below 3.11.5, where only old django-cast and soupsieve resolve."""
    project = tomllib.loads((ROOT / "pyproject.toml").read_text())
    lock = tomllib.loads((ROOT / "uv.lock").read_text())

    assert project["project"]["requires-python"] == ">=3.11"
    assert project["tool"]["uv"]["environments"] == DEV_ENVIRONMENTS
    assert lock["supported-markers"] == DEV_ENVIRONMENTS
    soupsieve_versions = [package["version"] for package in lock["package"] if package["name"] == "soupsieve"]
    assert len(soupsieve_versions) == 1
    assert int(soupsieve_versions[0].split(".")[0]) >= 4


@pytest.mark.parametrize(
    ("python_version", "django_requirement"),
    [
        ("3.11.5", "~=5.2.20"),
        ("3.11.9", "~=5.2.20"),
        ("3.12.0", "~=6.1.4"),
        ("3.13.0", "~=6.1.4"),
        ("3.14.0", "~=6.1.4"),
        ("3.15.0", "~=6.1.4"),
    ],
)
def test_locked_django_for_python(python_version, django_requirement):
    lock = tomllib.loads((ROOT / "uv.lock").read_text())
    environment = {"python_full_version": python_version, "python_version": python_version.rsplit(".", 1)[0]}
    versions = [
        package["version"]
        for package in lock["package"]
        if package["name"] == "django"
        and (
            "resolution-markers" not in package
            or any(Marker(marker).evaluate(environment) for marker in package["resolution-markers"])
        )
    ]

    assert len(versions) == 1
    assert versions[0] in SpecifierSet(django_requirement)
