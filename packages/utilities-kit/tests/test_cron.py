"""Cron parsing, matching, DST-safe next/previous runs, descriptions and the builder."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, tzinfo
from zoneinfo import ZoneInfo

import pytest

from utilities_kit.cron import (
    CronError,
    CronExpression,
    build_cron,
    days_text,
    parse_at,
    parse_days,
    parse_field,
    resolve_zone,
)

CHI = ZoneInfo("America/Chicago")


def at(*args: int, tz: tzinfo = UTC) -> datetime:
    """Return an aware datetime."""
    return datetime(*args, tzinfo=tz)


def test_fields_parse_ranges_steps_lists_and_names():
    """Each field form gives the expected values."""
    assert parse_field("*/15", "minute") == {0, 15, 30, 45}
    assert parse_field("9-17/4", "hour") == {9, 13, 17}
    assert parse_field("mon,wed,FRI", "weekday") == {1, 3, 5}
    assert parse_field("1-7", "weekday") == {0, 1, 2, 3, 4, 5, 6}
    assert parse_field("7", "weekday") == {0}
    assert parse_field("jan-mar", "month") == {1, 2, 3}
    assert parse_field("5/20", "minute") == {5, 25, 45}
    for bad, name in [("60", "minute"), ("5-1", "hour"), ("*/0", "minute"), ("x", "day"), ("1,", "day")]:
        with pytest.raises(CronError):
            parse_field(bad, name)


def test_parse_aliases_and_rejections():
    """Aliases expand; wrong field counts, unknown aliases and impossible dates are refused."""
    assert CronExpression.parse("@daily").fields == ("0", "0", "*", "*", "*")
    assert str(CronExpression.parse("  0   8 * *  1-5 ")) == "0 8 * * 1-5"
    for bad in ["", "* * * *", "@sometimes", "0 0 31 2 *", "0 0 30 2 *"]:
        with pytest.raises(CronError):
            CronExpression.parse(bad)
    assert CronExpression.parse("0 0 29 2 *")  # leap day exists
    assert CronExpression.parse("0 0 31 2 mon")  # weekday side always runs


def test_next_after_and_previous_before():
    """Weekday mornings in Chicago; Friday afternoon's next run is Monday 08:00 local."""
    cron = CronExpression.parse("0 8 * * 1-5")
    friday = at(2026, 11, 20, 20, 0)  # 14:00 CST
    nxt = cron.next_after(friday, "America/Chicago")
    assert nxt == at(2026, 11, 23, 8, 0, tz=CHI) and nxt.tzinfo == CHI
    assert cron.previous_before(nxt - timedelta(minutes=1), CHI) == at(2026, 11, 20, 8, 0, tz=CHI)
    assert cron.previous_before(nxt, CHI) == nxt  # at-or-before
    assert cron.next_after(nxt, CHI) == at(2026, 11, 24, 8, 0, tz=CHI)  # strictly after
    assert cron.matches(nxt, CHI) and not cron.matches(nxt + timedelta(minutes=1), CHI)
    assert cron.matches(datetime(2026, 11, 23, 8, 0), CHI)  # naive = wall time
    with pytest.raises(CronError):
        cron.next_after(datetime(2026, 1, 1))


def test_day_of_month_or_weekday():
    """With both restricted, either matches (classic cron)."""
    cron = CronExpression.parse("0 9 1 * mon")
    runs = cron.upcoming(at(2026, 12, 1, 0, 0), 3)
    assert [r.day for r in runs] == [1, 7, 14]  # Tue 1st, then Mondays


def test_dst_skipped_and_repeated_times():
    """02:30 is skipped on spring-forward night; 01:30 runs once on fall-back night."""
    skip = CronExpression.parse("30 2 * * *")
    runs = skip.upcoming(at(2026, 3, 7, 12, 0), 2, CHI)
    assert [r.day for r in runs] == [9, 10]  # Mar 8 has no 02:30
    repeat = CronExpression.parse("30 1 * * *")
    runs = repeat.upcoming(at(2026, 10, 31, 12, 0), 2, CHI)
    assert [r.day for r in runs] == [1, 2] and runs[0].utcoffset() == timedelta(hours=-5)


def test_describe_and_gap():
    """Descriptions read naturally; the shortest gap catches over-frequent schedules."""
    cases = {
        "0 8 * * 1-5": "At 08:00 on weekdays",
        "*/15 * * * *": "Every 15 minutes",
        "* * * * *": "Every minute",
        "0 * * * *": "Every hour",
        "5 * * * 0,6": "Every hour at :05 on weekends",
        "0 */4 * * *": "Every 4 hours",
        "30 */2 * * *": "Every 2 hours at :30",
        "0 9,17 1,15 * *": "At 09:00 and 17:00 on day 1 and 15 of the month",
        "0 9 * jan,jul mon": "At 09:00 on Mon in Jan and Jul",
        "0-59/10 1-12 * * *": "At minute 0, 10, 20, 30, 40 and 50 past hour 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 and 12",
    }
    for text, words in cases.items():
        assert CronExpression.parse(text).describe() == words, text
    assert CronExpression.parse("*/5 * * * *").shortest_gap(at(2026, 1, 1, 0, 0)) == timedelta(minutes=5)
    with pytest.raises(CronError):
        CronExpression.parse("* * * * *").upcoming(at(2026, 1, 1, 0, 0), 0)


def test_builder_and_helpers():
    """Plain choices become cron; bad ones are refused with a reason."""
    assert build_cron(at="08:00", days="weekdays") == "0 8 * * 1-5"
    assert build_cron(at="5:30pm") == "30 17 * * *"
    assert build_cron(at=["09:00", "17:00"], days=["sat", "sun"]) == "0 9,17 * * 0,6"
    assert build_cron(every_minutes=15) == "*/15 * * * *"
    assert build_cron(every_minutes=1, days="mon,tue,wed,fri") == "* * * * 1-3,5"
    assert build_cron(every_hours=4, days=[1]) == "0 */4 * * 1"
    assert build_cron(every_hours=1) == "0 * * * *"
    for kwargs in [{}, {"at": "8", "every_minutes": 5}, {"every_minutes": 7}, {"every_hours": 13},
                   {"at": ["09:00", "17:30"]}, {"at": []}, {"at": "25:00"}, {"at": "13pm"}, {"at": "noon"}]:
        with pytest.raises(CronError):
            build_cron(**kwargs)
    assert parse_at("8") == (8, 0) and parse_at("12am") == (0, 0) and parse_at("12 p.m.") == (12, 0)
    assert parse_days(None) == set(range(7)) and parse_days("Weekends") == {0, 6}
    assert parse_days([7, "Monday"]) == {0, 1}
    for bad in [[9], ["funday"], ""]:
        with pytest.raises(CronError):
            parse_days(bad)
    assert days_text({1, 4}) == "on Mon and Thu" and days_text(range(7)) == "every day"
    assert resolve_zone(None) is UTC and resolve_zone(CHI) is CHI
    with pytest.raises(CronError):
        resolve_zone("Mars/Base")
