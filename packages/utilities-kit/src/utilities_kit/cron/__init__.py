"""Five-field cron expressions: parse, match, next/previous run in any IANA zone, and describe.

Fields are ``minute hour day-of-month month day-of-week``. Each field takes ``*``,
numbers, ranges (``1-5``), lists (``1,15``) and steps (``*/15``, ``9-17/2``); months
and weekdays also take names (``jan``, ``mon``). Sunday is 0 or 7. Aliases:
``@hourly``, ``@daily`` (``@midnight``), ``@weekly``, ``@monthly``, ``@yearly``
(``@annually``) and ``@weekdays``.

As in classic cron, when both day-of-month and day-of-week are restricted a day
matches if *either* does (``0 9 1 * mon`` is the 1st and every Monday).

Times are wall-clock times in the expression's zone. A time that a DST jump skips
(02:30 on a spring-forward night) does not run that day; a time that happens twice
(01:30 on a fall-back night) runs once, the first time.
"""

from __future__ import annotations

import calendar
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from itertools import pairwise
from zoneinfo import ZoneInfo

FIELD_NAMES = ("minute", "hour", "day", "month", "weekday")
BOUNDS = {"minute": (0, 59), "hour": (0, 23), "day": (1, 31), "month": (1, 12), "weekday": (0, 6)}
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
MONTH_LABELS = [m.capitalize() for m in MONTHS]
ALIASES = {
    "@hourly": "0 * * * *",
    "@daily": "0 0 * * *",
    "@midnight": "0 0 * * *",
    "@weekly": "0 0 * * 0",
    "@monthly": "0 0 1 * *",
    "@yearly": "0 0 1 1 *",
    "@annually": "0 0 1 1 *",
    "@weekdays": "0 0 * * 1-5",
}
DAY_GROUPS = {
    "daily": {0, 1, 2, 3, 4, 5, 6},
    "every day": {0, 1, 2, 3, 4, 5, 6},
    "everyday": {0, 1, 2, 3, 4, 5, 6},
    "weekdays": {1, 2, 3, 4, 5},
    "weekends": {0, 6},
}
_SEARCH_DAYS = 366 * 8  # long enough for "29 2 *" across a skipped leap year
_AT = re.compile(r"^\s*(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?\s*$", re.IGNORECASE)


class CronError(ValueError):
    """A cron expression, time of day, or day list that cannot be used."""


def resolve_zone(zone: str | tzinfo | None) -> tzinfo:
    """Return a tzinfo for an IANA name, an existing tzinfo, or None (UTC).

    Args:
        zone: ``"America/Chicago"``, a tzinfo, or None.
    """
    if zone is None:
        return UTC
    if isinstance(zone, tzinfo):
        return zone
    try:
        return ZoneInfo(zone)
    except (KeyError, ValueError) as exc:  # ZoneInfoNotFoundError is a KeyError
        raise CronError(f"unknown timezone {zone!r}") from exc


def _number(token: str, name: str) -> int:
    """Parse one field value, accepting month and weekday names.

    Args:
        token: The text, e.g. ``"5"``, ``"mon"``.
        name: Field name.
    """
    lowered = token.lower()
    if name == "month" and lowered in MONTHS:
        return MONTHS.index(lowered) + 1
    if name == "weekday" and lowered in WEEKDAYS:
        return WEEKDAYS.index(lowered)
    if not lowered.isdigit():
        raise CronError(f"{name}: {token!r} is not a number")
    value = int(lowered)
    if name == "weekday" and value == 7:
        return 0
    low, high = BOUNDS[name]
    if not low <= value <= high:
        raise CronError(f"{name}: {value} is outside {low}-{high}")
    return value


def parse_field(text: str, name: str) -> frozenset[int]:
    """Return the values one cron field allows.

    Args:
        text: The field, e.g. ``"*/15"``, ``"1-5"``, ``"mon,wed,fri"``.
        name: One of ``minute``, ``hour``, ``day``, ``month``, ``weekday``.
    """
    low, high = BOUNDS[name]
    values: set[int] = set()
    for part in text.split(","):
        if not part:
            raise CronError(f"{name}: empty list item in {text!r}")
        base, _, step_text = part.partition("/")
        step = 1
        if step_text:
            if not step_text.isdigit() or int(step_text) < 1:
                raise CronError(f"{name}: step {step_text!r} must be a positive number")
            step = int(step_text)
        if base == "*":
            start, end = low, high
        elif "-" in base:
            first, _, last = base.partition("-")
            start, end = _number(first, name), _number(last, name)
            if name == "weekday" and last.strip() == "7":  # "1-7" is Monday..Sunday
                end = 6
                values.add(0)
            if start > end:
                raise CronError(f"{name}: range {base!r} runs backwards")
        else:
            start = _number(base, name)
            end = high if step_text else start  # "5/10" means 5, 15, 25, ...
        values.update(range(start, end + 1, step))
    return frozenset(values)


@dataclass(frozen=True)
class CronExpression:
    """A parsed five-field cron expression.

    Build one with :meth:`parse`. ``source`` keeps the text as written (aliases expanded
    into ``fields``).
    """

    source: str
    fields: tuple[str, str, str, str, str]
    minutes: frozenset[int]
    hours: frozenset[int]
    days: frozenset[int]
    months: frozenset[int]
    weekdays: frozenset[int]
    _sorted: tuple[tuple[int, ...], tuple[int, ...]] = field(default=((), ()), init=False, repr=False,
                                                             compare=False)

    def __post_init__(self) -> None:
        """Cache the hours and minutes in order for searching."""
        object.__setattr__(self, "_sorted", (tuple(sorted(self.hours)), tuple(sorted(self.minutes))))

    @classmethod
    def parse(cls, text: str) -> CronExpression:
        """Parse cron text such as ``"0 8 * * 1-5"`` or ``"@daily"``.

        Args:
            text: The expression.
        """
        if not isinstance(text, str) or not text.strip():
            raise CronError("cron expression is empty")
        source = " ".join(text.split())
        expanded = ALIASES.get(source.lower(), source)
        if expanded.startswith("@"):
            raise CronError(f"unknown alias {source!r}; use one of {', '.join(ALIASES)}")
        parts = expanded.split(" ")
        if len(parts) != 5:
            raise CronError(f"expected 5 fields (minute hour day month weekday), got {len(parts)}")
        sets = [parse_field(p, n) for p, n in zip(parts, FIELD_NAMES, strict=True)]
        expr = cls(source, tuple(parts), *sets)  # type: ignore[arg-type]
        if not expr._can_run():
            raise CronError(f"{source!r} never runs (no month has that day)")
        return expr

    # ------------------------------------------------------------------ matching
    @property
    def day_restricted(self) -> bool:
        """Whether day-of-month is restricted (does not start with ``*``)."""
        return not self.fields[2].startswith("*")

    @property
    def weekday_restricted(self) -> bool:
        """Whether day-of-week is restricted (does not start with ``*``)."""
        return not self.fields[4].startswith("*")

    def matches_day(self, day: date) -> bool:
        """Whether the expression runs at some time on ``day`` (a local date).

        Args:
            day: The date.
        """
        if day.month not in self.months:
            return False
        dom = day.day in self.days
        dow = (day.weekday() + 1) % 7 in self.weekdays
        if self.day_restricted and self.weekday_restricted:
            return dom or dow
        return dom and dow

    def matches(self, moment: datetime, zone: str | tzinfo | None = None) -> bool:
        """Whether ``moment`` falls on a scheduled minute.

        Args:
            moment: A datetime; aware ones are converted to ``zone`` first, naive ones are
                read as wall time in ``zone``.
            zone: The schedule's timezone (default UTC).
        """
        if moment.tzinfo is not None:
            moment = moment.astimezone(resolve_zone(zone))
        return (moment.minute in self.minutes and moment.hour in self.hours
                and self.matches_day(moment.date()))

    def _can_run(self) -> bool:
        """Whether some month/day combination exists (rejects ``0 0 31 2 *``)."""
        if self.weekday_restricted or not self.day_restricted:
            return True  # weekday matches always occur; "*" days always exist
        longest = {m: calendar.monthrange(2028, m)[1] for m in self.months}  # 2028 is a leap year
        return any(d <= longest[m] for m in self.months for d in self.days)

    def _times(self, day: date, zone: tzinfo, reverse: bool = False) -> Iterator[datetime]:
        """Yield the real (non-skipped) scheduled instants on a local date, in order.

        Args:
            day: Local date.
            zone: Schedule zone.
            reverse: Latest first.
        """
        hours, minutes = self._sorted
        if reverse:
            hours, minutes = hours[::-1], minutes[::-1]
        for hour in hours:
            for minute in minutes:
                wall = datetime.combine(day, time(hour, minute))
                instant = wall.replace(tzinfo=zone)
                if instant.astimezone(UTC).astimezone(zone).replace(tzinfo=None) != wall:
                    continue  # skipped by a DST jump
                yield instant

    # ------------------------------------------------------------------ searching
    def next_after(self, moment: datetime, zone: str | tzinfo | None = None) -> datetime:
        """Return the first scheduled instant strictly after ``moment``, in ``zone``.

        Args:
            moment: An aware datetime.
            zone: The schedule's timezone (default UTC).
        """
        tz = resolve_zone(zone)
        after = _aware(moment).astimezone(UTC)
        day = after.astimezone(tz).date()
        for _ in range(_SEARCH_DAYS):
            if self.matches_day(day):
                for instant in self._times(day, tz):
                    if instant.astimezone(UTC) > after:
                        return instant
            day += timedelta(days=1)
        raise CronError(f"{self.source!r} has no run in the next {_SEARCH_DAYS // 366} years")

    def previous_before(self, moment: datetime, zone: str | tzinfo | None = None) -> datetime:
        """Return the last scheduled instant at or before ``moment``, in ``zone``.

        Args:
            moment: An aware datetime.
            zone: The schedule's timezone (default UTC).
        """
        tz = resolve_zone(zone)
        before = _aware(moment).astimezone(UTC)
        day = before.astimezone(tz).date()
        for _ in range(_SEARCH_DAYS):
            if self.matches_day(day):
                for instant in self._times(day, tz, reverse=True):
                    if instant.astimezone(UTC) <= before:
                        return instant
            day -= timedelta(days=1)
        raise CronError(f"{self.source!r} has no run in the last {_SEARCH_DAYS // 366} years")

    def upcoming(self, moment: datetime, count: int = 5, zone: str | tzinfo | None = None) -> list[datetime]:
        """Return the next ``count`` scheduled instants after ``moment``.

        Args:
            moment: An aware datetime.
            count: How many, 1-100.
            zone: The schedule's timezone.
        """
        if not 1 <= count <= 100:
            raise CronError("count must be 1-100")
        found: list[datetime] = []
        cursor = moment
        while len(found) < count:
            cursor = self.next_after(cursor, zone)
            found.append(cursor)
        return found

    def shortest_gap(self, moment: datetime, zone: str | tzinfo | None = None, samples: int = 48) -> timedelta:
        """Return the smallest gap between consecutive runs over the next ``samples`` runs.

        Useful to refuse schedules that run too often.

        Args:
            moment: Where to start looking.
            zone: The schedule's timezone.
            samples: Runs to compare, 2-100.
        """
        runs = self.upcoming(moment, max(2, min(samples, 100)), zone)
        return min(b.astimezone(UTC) - a.astimezone(UTC) for a, b in pairwise(runs))

    # ------------------------------------------------------------------ words
    def describe(self) -> str:
        """Return the schedule in words, e.g. ``"At 08:00 on weekdays"``."""
        return f"{self._describe_time()}{self._describe_days()}"

    def _describe_time(self) -> str:
        """Describe the time-of-day part."""
        minute, hour = self.fields[0], self.fields[1]
        if minute == "*" and hour == "*":
            return "Every minute"
        if minute.startswith("*/") and hour == "*":
            return f"Every {minute[2:]} minutes"
        if len(self.minutes) == 1 and hour == "*":
            (only,) = self.minutes
            return "Every hour" if only == 0 else f"Every hour at :{only:02d}"
        if len(self.minutes) == 1 and hour.startswith("*/"):
            (only,) = self.minutes
            return f"Every {hour[2:]} hours" + ("" if only == 0 else f" at :{only:02d}")
        times = [f"{h:02d}:{m:02d}" for h in sorted(self.hours) for m in sorted(self.minutes)]
        if len(times) <= 6:
            return "At " + _join(times)
        return f"At minute {_join(map(str, sorted(self.minutes)))} past hour {_join(map(str, sorted(self.hours)))}"

    def _describe_days(self) -> str:
        """Describe the day part (empty for every day)."""
        parts = []
        if self.weekday_restricted:
            parts.append(days_text(self.weekdays))
        if self.day_restricted:
            parts.append("on day " + _join(map(str, sorted(self.days))) + " of the month")
        text = " or ".join(parts)
        if self.fields[3] != "*":
            text += (" " if text else "") + "in " + _join(MONTH_LABELS[m - 1] for m in sorted(self.months))
        return f" {text}" if text else ""

    def __str__(self) -> str:
        """Return the expression as written."""
        return self.source


def _aware(moment: datetime) -> datetime:
    """Reject naive datetimes.

    Args:
        moment: The datetime.
    """
    if moment.tzinfo is None:
        raise CronError("datetime must be timezone-aware")
    return moment


def _join(items: Iterable[str]) -> str:
    """Join with commas and a final "and".

    Args:
        items: Words.
    """
    words = list(items)
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def days_text(weekdays: Iterable[int]) -> str:
    """Return weekdays in words: ``"on weekdays"``, ``"on weekends"``, ``"on Mon and Thu"``.

    Args:
        weekdays: Cron weekday numbers (0 = Sunday).
    """
    days = set(weekdays)
    if days == DAY_GROUPS["daily"]:
        return "every day"
    if days == DAY_GROUPS["weekdays"]:
        return "on weekdays"
    if days == DAY_GROUPS["weekends"]:
        return "on weekends"
    order = [1, 2, 3, 4, 5, 6, 0]  # Monday first
    return "on " + _join(WEEKDAY_LABELS[d] for d in order if d in days)


def parse_days(days: str | Iterable[str | int] | None) -> frozenset[int]:
    """Return cron weekday numbers for ``"weekdays"``, ``"mon,wed"``, ``["sat", "sun"]`` or ``[1, 3]``.

    Args:
        days: A group name (daily, weekdays, weekends), names, or numbers (0 = Sunday);
            None means every day.
    """
    if days is None:
        return frozenset(DAY_GROUPS["daily"])
    if isinstance(days, str):
        lowered = days.strip().lower()
        if lowered in DAY_GROUPS:
            return frozenset(DAY_GROUPS[lowered])
        days = [d for d in re.split(r"[\s,]+", lowered) if d]
    found: set[int] = set()
    for item in days:
        if isinstance(item, int) and not isinstance(item, bool):
            if not 0 <= item <= 7:
                raise CronError(f"weekday {item} must be 0-7")
            found.add(item % 7)
            continue
        token = str(item).strip().lower()[:3]
        if token not in WEEKDAYS:
            raise CronError(f"unknown day {item!r}; use mon..sun, weekdays, weekends or daily")
        found.add(WEEKDAYS.index(token))
    if not found:
        raise CronError("pick at least one day")
    return frozenset(found)


def parse_at(text: str) -> tuple[int, int]:
    """Return ``(hour, minute)`` for ``"08:00"``, ``"8:30"``, ``"5pm"`` or ``"5:15 pm"``.

    Args:
        text: A time of day.
    """
    match = _AT.match(text or "")
    if not match:
        raise CronError(f"{text!r} is not a time of day (use HH:MM)")
    hour, minute = int(match.group(1)), int(match.group(2) or 0)
    suffix = (match.group(3) or "").lower().replace(".", "")
    if suffix:
        if not 1 <= hour <= 12:
            raise CronError(f"{text!r}: 12-hour times run 1-12")
        hour = hour % 12 + (12 if suffix == "pm" else 0)
    if hour > 23 or minute > 59:
        raise CronError(f"{text!r} is not a time of day")
    return hour, minute


def _list(values: Iterable[int]) -> str:
    """Return a cron list, collapsing runs into ranges (``1,2,3,5`` -> ``1-3,5``).

    Args:
        values: Field values.
    """
    ordered = sorted(set(values))
    parts: list[str] = []
    start = prev = ordered[0]
    for value in ordered[1:] + [None]:  # type: ignore[list-item]
        if value is not None and value == prev + 1:
            prev = value
            continue
        parts.append(str(start) if start == prev else f"{start}-{prev}")
        if value is not None:
            start = prev = value
    return ",".join(parts)


def build_cron(
    *,
    at: str | Iterable[str] | None = None,
    days: str | Iterable[str | int] | None = None,
    every_minutes: int | None = None,
    every_hours: int | None = None,
) -> str:
    """Build cron text from plain choices.

    Exactly one of ``at``, ``every_minutes`` or ``every_hours``:

    - ``build_cron(at="08:00", days="weekdays")`` -> ``"0 8 * * 1-5"``
    - ``build_cron(at=["09:00", "17:00"])`` -> ``"0 9,17 * * *"``. Times whose hours and
      minutes both differ (09:00 and 17:30) raise, because one cron line cannot pair them.
    - ``build_cron(every_minutes=15)`` -> ``"*/15 * * * *"`` (must divide 60).
    - ``build_cron(every_hours=4, days="mon")`` -> ``"0 */4 * * 1"``.

    Args:
        at: Time(s) of day.
        days: Days, as for :func:`parse_days`.
        every_minutes: Minutes between runs: 1, 2, 3, 4, 5, 6, 10, 12, 15, 20 or 30.
        every_hours: Hours between runs, 1-12, starting at midnight.
    """
    if sum(x is not None for x in (at, every_minutes, every_hours)) != 1:
        raise CronError("set exactly one of at, every_minutes or every_hours")
    weekdays = parse_days(days)
    dow = "*" if weekdays == DAY_GROUPS["daily"] else _list(weekdays)
    if every_minutes is not None:
        if every_minutes < 1 or 60 % every_minutes:
            raise CronError("every_minutes must divide 60 (1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30)")
        return f"{'*' if every_minutes == 1 else f'*/{every_minutes}'} * * * {dow}"
    if every_hours is not None:
        if not 1 <= every_hours <= 12:
            raise CronError("every_hours must be 1-12")
        return f"0 {'*' if every_hours == 1 else f'*/{every_hours}'} * * {dow}"
    times = [parse_at(at)] if isinstance(at, str) else [parse_at(t) for t in at]  # type: ignore[union-attr]
    if not times:
        raise CronError("give at least one time")
    minutes = {m for _, m in times}
    if len(minutes) > 1 and len({h for h, _ in times}) > 1:
        raise CronError("times with different minutes need separate schedules")
    return f"{_list(minutes)} {_list(h for h, _ in times)} * * {dow}"
