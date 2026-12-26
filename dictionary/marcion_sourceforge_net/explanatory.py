"""Crum's explanatory images, with their sources, authors, and licenses."""

import dataclasses
import os
import pathlib
import re
import typing
from collections import abc

import pandas as pd

from dictionary.marcion_sourceforge_net import cls
from utils import ensure, file, paths, text

_BASENAME_RE: re.Pattern[str] = re.compile(r"(\d+)-(\d+)-(\d+)(\.[^\d]+)")

IMAGE_EXTENSIONS: set[str] = {
    ".avif",
    ".gif",
    ".jpeg",
    ".jpg",
    ".JPG",
    ".png",
    ".webp",
    ".svg",
}
# NOTE: We ban SVG, because:
# - PIL, which we use to check image sizes, can't read it.
# - Depending on how it was built, ImageMagick may render SVG with its
#   internal renderer, which is weak on CSS, gradients, and filters. The
#   user reviews the downloaded SVG, not our rendering of it, so a bad
#   rendering would go unnoticed.
# Supporting SVG would also require `-density`, since ImageMagick renders an
# SVG at its intrinsic size before resizing it, so a small SVG would come out
# blurry. Icon sites offer raster downloads anyway.
VALID_EXTENSIONS: set[str] = IMAGE_EXTENSIONS.difference({".svg"})

# The licenses that we accept, and their links (if any).
_LICENSES_WITHOUT_CREDIT: dict[str, str] = {
    "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "Own Work": "",
    "Pexels License": "https://www.pexels.com/license/",
    "Pixabay Content License": "https://pixabay.com/service/license-summary/",
    "Public Domain": "",
    "SVG Repo License": "https://www.svgrepo.com/page/licensing/",
    "UXWing License": "https://uxwing.com/license/",
    "Unsplash License": "https://unsplash.com/license",
    "VeryIcon Free": "https://www.veryicon.com/",
}
_LICENSES_WITH_CREDIT: dict[str, str] = {
    "Apache License 2.0": "https://www.apache.org/licenses/LICENSE-2.0",
    "Flaticon License": "https://www.flaticon.com/legal",
    "Free Art License 1.3": "https://artlibre.org/",
    "Icons8 Free License": "https://icons8.com/license",
    "MIT License": "https://opensource.org/license/mit",
    "Vecteezy Free License": "https://www.vecteezy.com/licensing-agreement",
}
# Creative Commons licenses that require credit, e.g. `CC BY-SA 3.0`. Some were
# adapted to a given jurisdiction, e.g. `CC BY-SA 3.0 DE`.
_CC_RE: re.Pattern[str] = re.compile(r"CC (BY|BY-SA) (\d\.\d)(?: ([A-Z]{2}))?")


@dataclasses.dataclass
class Image:
    """Image represents a row in the images TSV.

    The fields bear the names of the TSV columns.
    """

    # The basename of the image file, e.g. `1-1-1.jpg`.
    image: str
    # Space-separated URLs. The last one is the one that the image was
    # downloaded from, and any preceding ones are for reference.
    sources: str
    title: str = ""
    author: str = ""
    # The name of the license.
    license: str = ""
    # The web page that presents the image, its author, and its license.
    page: str = ""

    def __post_init__(self) -> None:
        match: re.Match[str] | None = _BASENAME_RE.fullmatch(self.image)
        ensure.ensure(
            match,
            self.image,
            "should have the form ${KEY}-${SENSE}-${INDEX}.${EXTENSION}",
        )
        assert match
        self.key_word: str = match.group(1)
        self.sense_num: int = int(match.group(2))
        self.idx: int = int(match.group(3))
        self.ext: str = match.group(4)
        self.stem: str = file.stem(self.image)
        self.path: pathlib.Path = paths.CRUM_EXPLANATORY_DIR / self.image
        urls: list[str] = self.sources.split()
        ensure.ensure(urls, self.image, "has no sources!")
        self.alt: str = urls[0]

        ensure.members([self.ext], VALID_EXTENSIONS, self.image)
        for url in urls + self.page.split():
            ensure.ensure(
                text.is_https_url(url),
                self.image,
                "has a URL that is not a well-formed HTTPS URL:",
                repr(url),
            )

    def __lt__(self, other: typing.Self) -> bool:
        return (int(self.key_word), self.sense_num, self.idx) < (
            int(other.key_word),
            other.sense_num,
            other.idx,
        )

    @property
    def license_url(self) -> str:
        if match := _CC_RE.fullmatch(self.license):
            path: str = "/".join(filter(None, match.groups())).lower()
            return f"https://creativecommons.org/licenses/{path}/"
        licenses: dict[str, str] = (
            _LICENSES_WITHOUT_CREDIT | _LICENSES_WITH_CREDIT
        )
        ensure.members([self.license], licenses, self.image, "license:")
        return licenses[self.license]

    def validate_credit(self) -> None:
        """Verify that we know the license, and whom to credit.

        This is separate from the other checks because the image helper adds
        images before their credits are known.
        """
        # This raises an error if the license is unknown.
        _ = self.license_url
        if self.license in _LICENSES_WITHOUT_CREDIT:
            return
        ensure.ensure(
            self.author and self.page,
            self.image,
            "requires an author and a page!",
        )

    def caption_aux(self, sense: str | None) -> abc.Generator[str]:
        yield f'<span hidden="" class="{cls.EXPLANATORY_KEY}">'
        yield self.stem
        yield "</span>"
        if not sense:
            return
        yield f' <span class="{cls.EXPLANATORY_CAPTION}">{sense}</span>'

    def caption(self, sense: str | None) -> str:
        return "".join(self.caption_aux(sense))


def read() -> dict[str, Image]:
    """Read the images TSV, and verify that it matches the image files.

    Returns:
        A mapping from stems to images, sorted.
    """
    images: list[Image] = sorted(
        Image(**{str(k): v for k, v in row.items()})
        for row in file.read_tsv(paths.MARCION_IMAGES_TSV).to_dict("records")
    )
    ensure.unique((img.stem for img in images), paths.MARCION_IMAGES_TSV)
    ensure.equal_sets(
        (img.image for img in images),
        os.listdir(paths.CRUM_EXPLANATORY_DIR),
        "The images TSV (former) and directory (latter) don't match:",
    )
    return {img.stem: img for img in images}


def write(images: abc.Iterable[Image]) -> None:
    file.to_tsv(
        pd.DataFrame(map(dataclasses.asdict, sorted(images))),
        paths.MARCION_IMAGES_TSV,
    )
