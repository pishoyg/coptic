#!/usr/bin/env python3
"""Crum images helper."""

# TODO: (#399) Operations in this file update the directories without updating
# the shared `Crum.roots` object. This implies that future queries using
# `Crum.roots` may have obsolete data.
# Update both, so your source of truth will be up-to-date throughout the program
# execution.

import argparse
import dataclasses
import os
import pathlib
import shlex
import shutil
import sys
import urllib
from collections import abc

import colorama
import requests
from PIL import Image

from dictionary.marcion_sourceforge_net import crum, explanatory
from utils import ensure, file, log, paths, system, text

# TODO: (#5) Prevent users from updating an image without updating its source.
# Somehow!

_TIMEOUT_S = 5

_TARGET_WIDTH = 300
_MIN_WIDTH = 200  # Minimum height of the input image.
_PREFER_MIN_WIDTH = 300
_MIN_RESIZE_HEIGHT = 100  # Minimum allowed height of the resized image. (#240)
_PREFER_MIN_RESIZE_HEIGHT = 200
_MAX_RESIZE_HEIGHT = 500  # Maximum allowed height of the resized image. (#240)
_PREFER_MAX_RESIZE_HEIGHT = 400

# _KEPT_TAGS are the metadata tags that we keep in our images, in ExifTool's
# syntax: the ones that affect rendering, and the ones that credit the author.
_KEPT_TAGS: list[str] = [
    "ColorSpaceTags",
    "EXIF:Orientation",
    "EXIF:Artist",
    "EXIF:Copyright",
    "IPTC:By-line",
    "IPTC:Credit",
    "IPTC:CopyrightNotice",
    "XMP-dc:Creator",
    "XMP-dc:Rights",
    "XMP-photoshop:Credit",
    "XMP-xmpRights:all",
    "XMP-cc:all",
]

_BANNED_TOP_LEVEL_DOMAINS = {
    "gstatic.com",
}

# NOTE: Whenever you add a new image source (such as an icon site) below,
# update the image credits (`IMAGES`) in `docs/about.ts` accordingly. Search
# engines (Google, Bing) only lead us to sources, and need no credit.
_QUERIERS_FMT: dict[str, list[str]] = {
    "g": ["https://www.google.com/search?q={query}&tbm=isch"],
    "b": ["https://www.bing.com/images/search?q={query}"],
    "free": [
        "https://www.freepik.com/search?format=search&type=icon&query={query}",
    ],
    "flat": ["https://www.flaticon.com/search?word={query}"],
    "wing": ["https://uxwing.com/?s={query}"],
    "vec": ["https://www.vecteezy.com/free-png/{query}?license-free=true"],
    "wiki": ["https://en.wikipedia.org/wiki/{query}"],
    # Search Google, restricting the results to a given site.
    "gfree": [
        "https://www.google.com/search?q=site:freepik.com {query}&tbm=isch",
    ],
    "gflat": [
        "https://www.google.com/search?q=site:flaticon.com {query}&tbm=isch",
    ],
    "gwing": [
        "https://www.google.com/search?q=site:uxwing.com {query}&tbm=isch",
    ],
    "gvec": [
        "https://www.google.com/search?q=site:vecteezy.com {query}&tbm=isch",
    ],
    "gwiki": [
        "https://www.google.com/search?q=site:wikipedia.org {query}&tbm=isch",
    ],
    "gicon": [
        # pylint: disable-next=line-too-long
        "https://www.google.com/search?q=(site:freepik.com OR site:flaticon.com OR site:uxwing.com OR site:vecteezy.com) {query} icon&tbm=isch",
    ],
    # Search Bing, restricting the results to a given site.
    "bfree": ["https://www.bing.com/images/search?q=site:freepik.com {query}"],
    "bflat": [
        "https://www.bing.com/images/search?q=site:flaticon.com {query}",
    ],
    "bwing": [
        "https://www.bing.com/images/search?q=site:uxwing.com {query}",
    ],
    "bvec": ["https://www.bing.com/images/search?q=site:vecteezy.com {query}"],
    "bwiki": [
        "https://www.bing.com/images/search?q=site:wikipedia.org {query}",
    ],
    "bicon": [
        # pylint: disable-next=line-too-long
        "https://www.bing.com/images/search?q=(site:freepik.com OR site:flaticon.com OR site:uxwing.com OR site:vecteezy.com) {query} icon",
    ],
}

_WIKI_HEADERS = {
    "Api-User-Agent": f"Coptic/1.0 ({paths.URL})",
    "User-Agent": f"Coptic/1.0 ({paths.URL})",
}

_argparser = argparse.ArgumentParser(
    description="Find and process images for the dictionary words.",
)

_ = _argparser.add_argument(
    "-s",
    "--start",
    type=int,
    default=0,
    help="Skips keys lower than this value.",
)

_ = _argparser.add_argument(
    "-e",
    "--end",
    type=int,
    default=1000000000,
    help="Terminate after reaching this key.",
)

_ = _argparser.add_argument(
    "-x",
    "--exclude",
    type=str,
    nargs="*",
    default=[],
    help="A list of types to exclude.",
)

_ = _argparser.add_argument(
    "-d",
    "--downloads",
    type=str,
    default=os.path.join(os.path.expanduser("~"), "Desktop/"),
    help="Path to the downloads directory.",
)

_ = _argparser.add_argument(
    "-i",
    "--ignore",
    type=str,
    nargs="*",
    default=[".DS_Store", ".localized"],
    help="List of files in the downloads directory to ignore.",
)

_ = _argparser.add_argument(
    "-k",
    "--skip_existing",
    action="store_true",
    default=False,
    help="If true, skip words with existing images.",
)

_ = _argparser.add_argument(
    "-r",
    "--rm",
    type=str,
    default=[],
    nargs="*",
    help="If given, delete the artifacts for the given stem(s), and exit.",
)

_ = _argparser.add_argument(
    "-z",
    "--mv",
    type=str,
    default=[],
    nargs="*",
    help="If given, rename the artifacts for the given stem, and exit. Exactly"
    " two arguments must be given, the source and destination stems.",
)

_ = _argparser.add_argument(
    "-c",
    "--cp",
    type=str,
    default=[],
    nargs="*",
    help="If given, copy the artifacts for the given stem, and exit. Exactly"
    " two arguments must be given, the source and destination stems.",
)


def _get_downloads(args: argparse.Namespace) -> list[str]:
    files: list[str] = os.listdir(args.downloads)
    files = [f for f in files if f not in args.ignore]
    files = [os.path.join(args.downloads, f) for f in files]
    files = [f for f in files if os.path.isfile(f)]
    return files


def _invalid_size(files: list[str]) -> abc.Generator[str]:
    assert _MIN_WIDTH > 0
    for f in files:
        image = Image.open(f)  # type: ignore[attr-defined]
        width, height = image.size
        if width < _MIN_WIDTH:
            log.warn(
                f,
                "has a width of",
                width,
                "; the valid range is",
                _MIN_WIDTH,
                "-",
            )
            yield f
            continue
        if width < _PREFER_MIN_WIDTH:
            log.warn(
                f,
                "has a width of",
                width,
                "; this is allowed but discouraged, consider fetching an"
                " image with a minimum width of",
                _PREFER_MIN_WIDTH,
            )
        height = int(height * 300 / width)
        if height < _MIN_RESIZE_HEIGHT or height > _MAX_RESIZE_HEIGHT:
            log.warn(
                f,
                "will have a resized height of",
                height,
                "; the valid range is",
                _MIN_RESIZE_HEIGHT,
                "-",
                _MAX_RESIZE_HEIGHT,
            )
            yield f
            continue
        if (
            height < _PREFER_MIN_RESIZE_HEIGHT
            or height > _PREFER_MAX_RESIZE_HEIGHT
        ):
            log.warn(
                f,
                "will have a resized height of",
                height,
                "; this is allowed, but the preferred range is",
                _PREFER_MIN_RESIZE_HEIGHT,
                "-",
                _PREFER_MAX_RESIZE_HEIGHT,
                "; we prefer images with close-to-square dimensions.",
            )


def _is_wiki(url: str) -> bool:
    return url.startswith("https://upload.wikimedia.org/")


def _convert(src: str, dst: pathlib.Path) -> None:
    # The command runs in a shell, and the source is a downloaded file with an
    # arbitrary name, so it must be quoted.
    _ = system.run(
        "magick",
        shlex.quote(src),
        # Set the background before flattening the transparency onto it.
        "-background",
        "white",
        "-alpha",
        "remove",
        "-alpha",
        "off",
        "-resize",
        f"{_TARGET_WIDTH}x",
        shlex.quote(str(dst)),
    )
    _strip_metadata(dst)
    log.wrote(dst)


def _strip_metadata(*images: pathlib.Path) -> None:
    """Delete private metadata, such as GPS coordinates and serial numbers.

    This is lossless, as ExifTool doesn't re-encode the images.

    Args:
        *images: The images to strip in place.
    """
    _ = system.run(
        "exiftool",
        "-overwrite_original",
        "-ignoreMinorErrors",
        "-all=",
        # Restore the tags that we want to keep from the original file.
        "-tagsFromFile",
        "@",
        *(f"-{tag}" for tag in _KEPT_TAGS),
        *(shlex.quote(str(img)) for img in images),
    )


def main():
    args: argparse.Namespace = _argparser.parse_args()
    # Preprocess arguments.
    actions: list[object] = list(
        filter(
            None,
            [
                args.rm,
                args.mv,
                args.cp,
            ],
        ),
    )
    ensure.ensure(
        len(actions) <= 1,
        "Up to one action argument can be given at a time.",
    )
    del actions

    if args.rm:
        for stem in args.rm:
            _rm(stem)
        sys.exit()

    if args.mv:
        _mv(*args.mv)
        sys.exit()

    if args.cp:
        _cp(*args.cp)
        sys.exit()

    _Prompter(args).prompt()


def _basename(url: str) -> str:
    filename = os.path.basename(url)
    idx = filename.find("?")
    if idx != -1:
        filename = filename[:idx]
    return filename


def _retrieve(
    args: argparse.Namespace,
    url: str,
    filename: str | None = None,
) -> str:
    headers = {}
    if _is_wiki(url):
        headers = _WIKI_HEADERS
    filename = filename or _basename(url)
    # URLs may have uppercase extensions, but we store lowercase ones.
    root, ext = os.path.splitext(filename)
    filename = root + ext.lower()
    download = requests.get(url, headers=headers, timeout=_TIMEOUT_S)
    ensure.ensure(download.ok, download.text)
    filename = os.path.join(args.downloads, filename)
    with open(filename, "wb") as f:
        _ = f.write(download.content)
        log.wrote(filename)
    return filename


def _rm(stem: str) -> None:
    table: dict[str, explanatory.Image] = explanatory.read()
    ensure.ensure(stem in table, stem, "doesn't exist!")
    os.remove(table.pop(stem).path)
    explanatory.write(table.values())


def _mv(a_stem: str, b_stem: str) -> None:
    _cp(a_stem, b_stem)
    _rm(a_stem)


def _cp(a_stem: str, b_stem: str) -> None:
    table: dict[str, explanatory.Image] = explanatory.read()
    ensure.ensure(a_stem in table, a_stem, "doesn't exist!")
    ensure.ensure(b_stem not in table, b_stem, "already exists!")
    a: explanatory.Image = table[a_stem]
    b: explanatory.Image = dataclasses.replace(a, image=b_stem + a.ext)
    _ = shutil.copyfile(a.path, b.path)
    explanatory.write([*table.values(), b])


def _add(src: str, key: str, sense: int, sources: list[str]) -> None:
    """Process an image, and add it to our dataset.

    Args:
        src: Path to the original image.
        key: Root key.
        sense: Sense number.
        sources: The URLs of the image. The last one should be the one that it
            was downloaded from.

    Raises:
        Exception: If the image can't be processed.
    """
    # NOTE: We read the images afresh, because `Crum.roots` doesn't reflect the
    # changes that we make while running.
    table: dict[str, explanatory.Image] = explanatory.read()
    idx: int = 1 + max(
        (
            img.idx
            for img in table.values()
            if (img.key_word, img.sense_num) == (key, sense)
        ),
        default=0,
    )
    img: explanatory.Image = explanatory.Image(
        f"{key}-{sense}-{idx}{file.ext(src)}",
        " ".join(sources),
    )
    try:
        _convert(src, img.path)
    except Exception:
        # Don't leave behind an image that may have private metadata.
        img.path.unlink(missing_ok=True)
        raise
    explanatory.write([*table.values(), img])
    log.warn(
        "Please populate the title, author, license, and page of",
        img.stem,
        "in",
        paths.MARCION_IMAGES_TSV,
    )


def _pretty(j: dict[str, str] | dict[str, list[str]] | list[str]):
    if isinstance(j, list):
        for x in j:
            print(colorama.Fore.CYAN + x + colorama.Fore.RESET)
        return

    assert isinstance(j, dict)
    if all(isinstance(v, str) for v in j.values()):
        for key, value in j.items():
            assert isinstance(value, str)
            print(
                colorama.Fore.CYAN
                + key
                + colorama.Fore.RESET
                + ": "
                + colorama.Fore.MAGENTA
                + value
                + colorama.Fore.RESET,
            )
        return

    assert all(isinstance(v, list) for v in j.values())
    for key, value in j.items():
        assert isinstance(value, list)
        print(
            colorama.Fore.CYAN
            + key
            + colorama.Fore.RESET
            + ": ["
            + ", ".join(
                colorama.Fore.MAGENTA + v + colorama.Fore.RESET for v in value
            )
            + "]",
        )


def _is_image_url(url: str) -> bool:
    # Wiki file pages end with an image extension, but they're HTML pages, e.g.
    # https://commons.wikimedia.org/wiki/File:Red_Apple.jpg.
    if urllib.parse.urlparse(url).path.startswith("/wiki/"):
        return False
    basename: str = _basename(url).lower()
    return any(
        basename.endswith(ext.lower()) for ext in explanatory.IMAGE_EXTENSIONS
    )


def _is_invalid_url(url: str) -> list[str]:
    """Test URL validity.

    Args:
        url: The URL to test.

    Returns:
        A list representing the error message if the URL is invalid; the empty
        list if valid.

    """
    if not text.is_https_url(url):
        return ["Not a well-formed HTTPS URL:", repr(url)]
    top_level_domain = ".".join(
        urllib.parse.urlparse(url).netloc.split(".")[-2:],
    )
    if top_level_domain in _BANNED_TOP_LEVEL_DOMAINS:
        return ["Banned domain:", top_level_domain]
    return []


def _infer_urls(*urls: str) -> tuple[list[str], list[str]]:
    reference: list[str] = []
    download: list[str] = []
    for url in urls:
        err = _is_invalid_url(url)
        ensure.ensure(not err, *err)
    for url in urls:
        (reference, download)[_is_image_url(url)].append(url)
    while not reference or not download:
        log.warn(
            "We encourage you to provide both reference and download URLs.",
        )
        # NOTE: URLs are case-sensitive, so we mustn't change their case.
        extras = text.ssplit(input("URLs: (s to skip)"))
        if extras in (["s"], ["S"]):
            break
        valid = True
        for ext in extras:
            err = _is_invalid_url(ext)
            if err:
                log.error(*err)
                valid = False
                break
        if not valid:
            continue
        reference.clear()
        download.clear()
        for url in list(urls) + extras:
            (reference, download)[_is_image_url(url)].append(url)
    return reference, download


def _clear(key: str) -> None:
    for img in crum.Crum.roots[key].images:
        _rm(img.stem)
        log.info("cleared", img.stem)


class _Prompter:
    """Prompt user for commands."""

    def __init__(self, args: argparse.Namespace):
        self.args: argparse.Namespace = args

        self.sources: dict[str, list[str]] = {}

        self.exclude: dict[str, str] = {}
        for e in args.exclude:
            k, v = e.split(":")
            assert k
            assert k not in self.exclude
            self.exclude[k] = v

        self.root: crum.Root

    def print_info(self):
        print()
        log.info("Data:")
        log.info("- Key:", self.root.key)
        log.info("- Link:", self.root.url)
        log.info("- Existing:")
        _pretty([str(img.path) for img in self.root.images])
        log.info("- Downloads:")
        _pretty(_get_downloads(self.args))
        log.info("- Senses:")
        _pretty(
            {
                str(k): v
                for k, v in crum.Crum.roots[self.root.key].senses.items()
            },
        )
        log.info("- Sources:")
        _pretty(self.sources)
        print()
        log.info("Commands:")
        log.info(
            "-",
            "${URL}*",
            "to download an image and store the URL as the source."
            "The URLs will be categorized into image-URLs and non-image"
            " URLs. The former will be retrieved, and the latter will"
            " simply be stored as sources.",
        )
        log.info("-", "key ${KEY}", "to point to a different key.")
        log.info(
            "-",
            "rm ${KEY}",
            "to delete an image and its artifacts.",
        )
        log.info(
            "-",
            "mv ${KEY_1} ${KEY_2}",
            "to move an image and its artefacts.",
        )
        log.info(
            "-",
            "cp ${KEY_1} ${KEY_2}",
            "to copy an image and its artefacts.",
        )
        log.info(
            "-",
            "clear [${KEY}]",
            "to delete all images and artifacts belonging to the given"
            " key, or the current key if none is specified.",
        )

        log.info(
            "-",
            "source ${SOURCE}",
            "to populate the source for the only image in",
            self.args.downloads,
            "that is missing a source. Multiple URLs are allowed, in which"
            " case all are recorded as sources for the said image.",
        )
        log.info(
            "-",
            "source ${PATH} ${SOURCE}",
            "to populate the source for a given image. Multiple URLs are"
            " allowed, in which case all are recorded as sources for the"
            " said image.",
        )
        log.info("-", "s", "to skip.")
        log.info("-", "ss", "to force-skip.")
        log.info("-", "cs", "to clear sources.")
        log.info(
            "-",
            "${SENSE}",
            "to assign a sense ID and initiate transfer.",
        )
        print()
        log.info("Queries:")
        log.info(
            "-",
            "[g|b|free|flat|wing|vec|wiki] ${QUERY}",
            "to search",
            "Google, Bing, Freepik, UXWing, Flaticon, Vecteezy, Wikipedia",
            "for the given query.",
        )
        log.info(
            "-",
            "[gfree|gflat|gwing|gvec|gwiki] ${QUERY}",
            "to search",
            "Google",
            "for the given query, restricting results to the given site.",
        )
        log.info(
            "-",
            "[bfree|bflat|bwing|bvec|bwiki] ${QUERY}",
            "to search",
            "Bing",
            "for the given query, restricting results to the given site.",
        )
        log.info(
            "-",
            "[gicon|bicon] ${QUERY}",
            "to search",
            "Google/Bing",
            "for the given query, restricting results to known icon-providing "
            "sites.",
        )
        print()

    def prompt(self):
        for key in sorted(crum.Crum.roots.keys(), key=int):
            self.root = crum.Crum.roots[key]
            if not self.prompt_for_word():
                break

    def prompt_for_word(self) -> bool:
        """
        Returns:
            True if you should continue, False if you should stop.

        Raises:
            AssertionError: If an invariant is broken.
        """
        if int(self.root.key) < self.args.start:
            return True
        if int(self.root.key) > self.args.end:
            return False
        if any(self.root.row[k] == v for k, v in self.exclude.items()):
            return True
        if self.args.skip_existing and self.root.images:
            return True

        system.open_files(
            *[img.path for img in self.root.images],
            self.root.url,
        )

        while True:
            try:
                if not self.prompt_for_command():
                    return True
            # Rethrowing assertion errors is desirable. Assertions have a
            # different use case than other types of exceptions, as they are
            # meant to flag errors that never happen, rather than errors that
            # happen occasionally. We use assertions for sanity checks or code
            # invariants, while we use exceptions for user input errors and the
            # like. The former (assertion) category isn't expected!
            # Another point is that most assertions don't have error messages
            # associated with them, so they aren't informative when caught.
            # Exiting the program upon encountering an assertion is a way to
            # flag their presence to us so we will replace them with exceptions
            # that have meaningful error messages.
            except AssertionError:
                raise
            # pylint: disable-next=broad-exception-caught
            except Exception as e:
                log.error(e)

    def prompt_for_command(self) -> bool:
        """
        Returns:
            True if you should continue, False if you should stop.
        """
        self.print_info()

        command: str = input().strip()
        if not command:
            return True
        split: list[str] = command.split()
        command, params = split[0], split[1:]
        del split
        # NOTE: Commands are case-insensitive, but URLs are case-sensitive.
        if not command.startswith("http"):
            command = command.lower()

        if command == "s":
            # S for skip!
            files = _get_downloads(self.args)
            ensure.ensure(
                not files,
                "You can't skip with a dirty downloads directory:",
                files,
            )
            # We clear the sources!
            # It's guaranteed that the downloads directory is clean.
            self.sources.clear()
            log.info("Sources cleared!")
            return False

        if command == "ss":
            # Force skip!
            return False

        if command == "cs":
            self.sources.clear()
            log.info("Sources cleared!")
            return True

        if command == "key":
            for key in params:
                self.root = crum.Crum.roots[key]
                system.open_files(
                    *[img.path for img in self.root.images],
                    self.root.url,
                )
            return True

        if command == "source":
            files = [p for p in params if not p.startswith("http")] or [
                f for f in _get_downloads(self.args) if f not in self.sources
            ]
            ensure.ensure(
                len(files) == 1,
                "We can only assign sources to 1 file, got:",
                files,
            )
            params = [p for p in params if p.startswith("http")]
            ensure.ensure(params, "No source given!")
            reference, download = _infer_urls(*params)
            self.sources[files[0]] = reference + download
            return True

        if command in _QUERIERS_FMT:
            query = " ".join(params)
            for fmt in _QUERIERS_FMT[command]:
                system.open_files(fmt.format(query=query))
            return True

        if command == "rm":
            _rm(*params)
            return True

        if command == "cp":
            _cp(*params)
            return True

        if command == "mv":
            _mv(*params)
            return True

        if command == "clear":
            if params:
                for p in params:
                    _clear(p)
            else:
                _clear(self.root.key)
            return True

        if command.startswith("http"):
            reference, download = _infer_urls(command, *params)
            for url in download:
                path = _retrieve(self.args, url)
                if not path:
                    continue
                self.sources[path] = reference + [url]
            return True

        ensure.ensure(command.isdigit(), "can't make sense of", command)
        sense: int = int(command)
        ensure.ensure(sense >= 1, "sense must be a positive integer")

        files = _get_downloads(self.args)

        # Force valid extension.
        ensure.members(
            map(file.ext, files),
            explanatory.VALID_EXTENSIONS,
            "Invalid file extensions! Remove the images, or add the"
            + " extensions to the list if you're sure your script can"
            + " process them.",
        )

        # Force size.
        invalid = list(_invalid_size(files))
        ensure.ensure(not invalid, "Images have an invalid size:", invalid)
        del invalid

        # Force sources.
        ensure.members(files, self.sources, "some sources are missing")

        # If there are no files, we assume that the user doesn't want to
        # add pictures for this word. (Unless they typed a sense, in which
        # case it would be weird!)
        ensure.ensure(
            files,
            "You typed a sense, but there are no pictures! This"
            " doesn't make sense!",
        )

        # Verify the images.
        i = ""
        move = False
        while True:
            system.open_files(*files)
            i = input("Looks good? (y/n)").lower()
            files = _get_downloads(self.args)
            if i in ["y", "yes"]:
                move = True
                break
            if i in ["n", "no"]:
                move = False
                break

        if not move:
            return True

        # Store the resized images, and discard the originals.
        for f in files:
            _add(f, self.root.key, sense, self.sources[f])
            os.remove(f)

        return True


if __name__ == "__main__":
    main()
