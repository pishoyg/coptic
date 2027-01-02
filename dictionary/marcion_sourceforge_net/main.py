#!/usr/bin/env python3
"""Generate Crum artifacts, and run helpers."""

import argparse
import functools
import itertools
import operator
import pathlib
import typing
from collections import abc

import gspread
import pandas as pd

from dictionary.marcion_sourceforge_net import (
    constants,
    crum,
    kasser,
    randy,
    sheet,
    wiki,
)
from flashcards import deck
from utils import concur, ensure, file, gcp, log, paths

# Our sources of truth live in Google Sheets. We take a snapshot of each sheet,
# track it in Git, and read that. This is motivated by the desire to review
# changes carefully: a snapshot turns a sheet edit into a `diff`.
_WIKI_SHEET_TSV_URL: str = f"{paths.WIKI_SHEET_URL}/export?format=tsv"
# The Kasser sheet has a tab for each book, and we take a snapshot of each.
_KASSER_SHEET_TSV_URL: str = f"{paths.KASSER_SHEET_URL}/export?format=tsv"

# The columns that we retain from each review of Crum.
_REVIEW_COLS: list[str] = ["Line", "Status"]

_argparser = argparse.ArgumentParser("Generate Crum artifacts (by default).")

# Each of the following flags short-circuits the run, so at most one of them
# can be honored. Let `argparse` reject the combinations rather than let the
# order of the checks in `main` silently pick a winner.
_helpers = _argparser.add_mutually_exclusive_group()

_ = _helpers.add_argument(
    "-r",
    "--root-key",
    action="store_true",
    default=False,
    help="Print the smallest unused root key and exit.",
)

_ = _helpers.add_argument(
    "-d",
    "--drv-key",
    action="store_true",
    default=False,
    help="Print the smallest unused derivation key and exit.",
)

_ = _helpers.add_argument(
    "--tsv",
    action="store_true",
    default=False,
    help="Refresh the Crum, Wiki, Kasser, and review TSV snapshots and exit.",
)

_ = _helpers.add_argument(
    "--html",
    action="store_true",
    default=False,
    help="Generate HTMl and exit.",
)

_ = _helpers.add_argument(
    "--xooxle",
    action="store_true",
    default=False,
    help="Generate the Xooxle index and exit.",
)

# Unlike the flags above, this one doesn't short-circuit the run; it modifies
# how the run reads its input, so it must combine freely with them. It does
# conflict with `--tsv`, which exists to refresh the snapshot. `argparse` can't
# express that, since an action can only belong to one mutually exclusive
# group, so `main` rejects that pair itself.
_ = _argparser.add_argument(
    "--notsv",
    action="store_true",
    default=False,
    help="Skip refreshing the Crum, Wiki, Kasser, and review TSV snapshots;"
    " read the tracked copies as is.",
)


def _snapshot_wiki() -> None:
    """Refresh the local snapshot of the Wiki sheet, dropping the noise.

    We only save the columns listed in the `wiki.Col` enum. The sheet's other
    columns are the contributors' own bookkeeping, and they are pure noise in
    the snapshot: they would bloat the tracked file and fill its `diff` with
    churn that has no bearing on the output.
    """
    df: pd.DataFrame = gcp.tsv_spreadsheet(_WIKI_SHEET_TSV_URL)
    file.to_tsv(df[[col.value for col in wiki.Col]], paths.WIKI_TSV)


def _snapshot_kasser(book: kasser.Book) -> None:
    """Refresh the local snapshot of a Kasser sheet, dropping the noise.

    Like the Wiki snapshot, we only save the columns listed in the `kasser.Col`
    enum.

    Args:
        book: The book whose tab to snapshot.
    """
    df: pd.DataFrame = gcp.tsv_spreadsheet(
        f"{_KASSER_SHEET_TSV_URL}&gid={kasser.GID[book]}",
    )
    file.to_tsv(df[[col.value for col in kasser.Col]], kasser.TSV[book])


def _review_tsv(worksheet: gspread.worksheet.Worksheet) -> pathlib.Path:
    ensure.ensure(
        "/" not in worksheet.title,
        "Review tab",
        worksheet.title,
        "can't be used as a file name",
    )
    return paths.CRUM_REVIEWS_DIR / f"{worksheet.title}.tsv"


def _snapshot_review(worksheet: gspread.worksheet.Worksheet) -> None:
    """Refresh the local snapshot of a review, dropping the noise.

    Like the Wiki snapshot, we only save the columns listed in
    `_REVIEW_COLS`.

    Args:
        worksheet: The review's tab.
    """
    header, *rows = worksheet.get_all_values()
    df: pd.DataFrame = pd.DataFrame(rows, columns=header)
    file.to_tsv(df[_REVIEW_COLS], _review_tsv(worksheet))


def _snapshot_reviews() -> None:
    """Refresh the local snapshots of the reviews of Crum.

    The reviews live in the Kasser sheet: every tab that isn't one of Kasser's
    books is a review. We discover them dynamically, so a tab that is added to
    the sheet gets tracked, and the snapshot of one that is renamed or deleted
    gets removed.
    """
    books: set[int] = set(kasser.GID.values())
    reviews: list[gspread.worksheet.Worksheet] = [
        worksheet
        for worksheet in gcp.spreadsheet(paths.KASSER_SHEET_URL).worksheets()
        if worksheet.id not in books
    ]
    file.mkdir(paths.CRUM_REVIEWS_DIR)
    for stale in set(paths.CRUM_REVIEWS_DIR.glob("*.tsv")) - set(
        map(_review_tsv, reviews),
    ):
        stale.unlink()
        log.warn("Removed", stale, "because its tab is no longer in the sheet")

    with concur.thread_pool_executor() as executor:
        # Consume the results, so that a task's exception propagates.
        _ = list(executor.map(_snapshot_review, reviews))


def _snapshot() -> None:
    """Refresh all the snapshots, concurrently.

    Each snapshot is a separate download to a separate file, so they don't
    depend on one another, and the run is bound by network latency.
    """
    tasks: list[abc.Callable[[], None]] = [
        sheet.snapshot,
        _snapshot_wiki,
        _snapshot_reviews,
        *(functools.partial(_snapshot_kasser, book) for book in kasser.Book),
    ]
    with concur.thread_pool_executor() as executor:
        # Consume the results, so that a task's exception propagates.
        _ = list(executor.map(operator.call, tasks))


def _print_next_key(keys: abc.Container[str]) -> None:
    print(next(i for i in itertools.count(1) if str(i) not in keys))


# We have difficulty reading JSON files on Anki, so we generate the row number
# mapping in a JavaScript file.
def _row_nums_js(mapping: abc.Iterable[tuple[int, int]]) -> abc.Generator[str]:
    yield "export const MAPPING = {"
    for row in mapping:
        key, value = row
        yield f"{key}: {value},"
    yield "};\n"


def _write_row_nums(
    mapping: abc.Iterable[tuple[int, int]],
    dst: pathlib.Path,
) -> None:
    file.writelines(_row_nums_js(mapping), dst)


class Page:
    """Page represents the range of a page in a dictionary."""

    def __init__(self, num: int, start: str, end: str) -> None:
        self.num: int = num
        self.start: str = start
        self.end: str = end

    def entry(self) -> dict[str, str | int]:
        return {"page": self.num, "start": self.start, "end": self.end}


def _scan_index(
    entries: abc.Iterable[randy.Entry[typing.Any]],
) -> abc.Generator[Page]:
    """
    Generate the scan index of a dictionary, filling in gaps.

    Args:
        entries: The entries of the dictionary, in order. They must exclude the
            ones that fall outside the alphabetical order.

    Yields:
        Page objects representing pages in the dictionary and their range.
    """
    last: Page | None = None
    for page_num, group_iter in itertools.groupby(
        entries,
        key=lambda e: e.page.num(),
    ):
        if last:
            assert page_num > last.num
        group: list[randy.Entry[typing.Any]] = list(group_iter)
        cur: Page = Page(
            page_num,
            group[0].lexicographic_key,
            group[-1].lexicographic_key,
        )
        # Some pages don't have headwords and aren't represented in the list of
        # entries. Fill in such gaps.
        if last:
            for num in range(last.num + 1, cur.num):
                yield Page(num, last.end, last.end)
        yield cur
        last = cur


def _write_one(obj: deck.Note | crum.IndexIndex) -> None:
    obj.write(paths.LEXICON_DIR)


def _write_html() -> None:
    for images in crum.Crum.images_by_key.values():
        for img in images:
            img.validate_credit()
    with concur.thread_pool_executor() as executor:
        _ = [
            *executor.map(_write_one, crum.site_notes_aux()),
            *executor.map(_write_one, crum.indexer().generate_indexes()),
        ]
    log.wrote(paths.LEXICON_DIR)


def _write_page_index(
    entries: abc.Iterable[randy.Entry[typing.Any]],
    num_pages: int,
    dst: pathlib.Path,
) -> None:
    pages: list[Page] = list(_scan_index(entries))
    assert len(pages) == num_pages
    file.to_tsv(pd.DataFrame(p.entry() for p in pages), dst)


def _write_page_indexes() -> None:
    _write_page_index(
        (e for e in wiki.entries() if not e.addendum()),
        constants.CRUM_LAST_PAGE,
        paths.CRUM_SCAN_DIR / "coptic.tsv",
    )
    for book in kasser.Book:
        _write_page_index(
            (
                e
                for e in kasser.entries(book)
                # The addenda fall outside the order of the book, and the
                # line references have no headword.
                if e.page.ordered() and not e.line_reference()
            ),
            kasser.NUM_PAGES[book],
            paths.KASSER_SCAN_DIR / f"{book}.tsv",
        )


def _write_sheet_index() -> None:
    # As of the time of writing, the root row number mapping is trivial. It's
    # simply:
    #   {x: x for x in range(1, MAX)}
    # We still store an explicit mapping so it will continue to work correctly
    # in case this variant no longer holds in the future.
    # The derivations mapping is larger, and it must be maintained as it's
    # non-trivial. We won't gain much from omitting the root row mapping.
    _write_row_nums(
        ((root.num, root.row_num) for root in crum.Crum.roots.values()),
        paths.CRUM_ROOTS_ROW_NUMS,
    )

    # For derivations, we only record the row number of the first derivations.
    # The rest can be inferred.
    _write_row_nums(
        (
            (root.num, root.derivations[0].row_num)
            for root in crum.Crum.roots.values()
            if root.derivations
        ),
        paths.CRUM_DERIVATIONS_ROW_NUMS,
    )


def _write_headword_index() -> None:
    headword_to_page: dict[str, str] = {}
    for e in wiki.entries():
        for headword in e.headword_variants():
            # Entries are processed in order, so the first occurrence has the
            # smallest page. In case there are duplicate headwords, we want to
            # retain the first Crum page encountered. Use `setdefault` to insert
            # only if the entry doesn't exist already.
            _ = headword_to_page.setdefault(headword, str(e.page))
    file.write(str(headword_to_page), paths.CRUM_HEADWORD_PAGE_MAP)


def main():
    args = _argparser.parse_args()

    if args.tsv and args.notsv:
        log.fatal("--notsv", "not allowed with", "--tsv")

    if not args.notsv:
        # Refresh the snapshots before anything can read them. `Crum.roots` and
        # `wiki.entries()` cache the parsed records on their first call, so a
        # stale read can not be corrected later in the run.
        _snapshot()

    if args.tsv:
        return

    if args.root_key:
        _print_next_key({r.key for r in crum.Crum.roots.values()})
        return

    if args.drv_key:
        _print_next_key(
            {d.key for r in crum.Crum.roots.values() for d in r.derivations},
        )
        return

    if args.xooxle:
        crum.XOOXLE.build()
        return

    if args.html:
        _write_html()
        return

    _write_html()
    crum.XOOXLE.build()
    _write_page_indexes()
    _write_sheet_index()
    _write_headword_index()


if __name__ == "__main__":
    main()
