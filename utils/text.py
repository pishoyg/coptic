"""String helpers."""

import typing

import validators


def ssplit(line: str, *args: typing.Any) -> list[str]:
    """Split string, stripping from each entry, and discarding empty entries.

    Args:
        line: The string to split.
        *args: Optional additional arguments to pass to the native str.split.

    Returns:
        The string parts.

    """
    return list(filter(None, map(str.strip, line.split(*args))))


def is_https_url(url: str) -> bool:
    """Check whether a string is a well-formed HTTPS URL.

    Args:
        url: The string to check.

    Returns:
        True if the string is a well-formed HTTPS URL.

    """
    return bool(
        validators.url(
            url,
            # Allow query parameters without values, e.g. `?q=1&s`.
            strict_query=False,
            validate_scheme=lambda scheme: scheme == "https",
        ),
    )
