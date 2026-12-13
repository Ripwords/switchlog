# /// script
# requires-python = ">=3.12"
# dependencies = ["pynintendoparental==2.7.1"]
# ///
"""Export your own calendar locally from a console already linked to Parental Controls.

Run with uv run switchlog_history.py. No Switchlog credentials are needed.
The output includes only dates, game IDs, game titles and play minutes.
"""

import argparse
import asyncio
import getpass
import json
import logging
import os
import re
import sys
import warnings
from datetime import date
from pathlib import Path


def choose(label, options):
    if not options:
        raise ValueError(f"No {label} available.")
    for index, (_, name) in enumerate(options, 1):
        print(index, ascii(name))
    answer = input(f"Select your {label} number (Enter cancels): ").strip()
    if not answer.isdecimal() or not 1 <= int(answer) <= len(options):
        raise SystemExit("Cancelled.")
    return options[int(answer) - 1][0]


def profile_id(player):
    return (player.get("profile") or {}).get("playerId")


def game_key(value):
    if isinstance(value, str) and re.fullmatch("[A-Fa-f0-9]{16}", value):
        return value.upper()
    return None


def extract(monthly, daily, selected):
    """Use only per-player game entries. Monthly reports win overlaps."""
    titles = {}
    days = {}

    def remember(meta):
        key = game_key(meta.get("applicationId"))
        title = meta.get("title")
        if key and isinstance(title, str) and title.strip():
            titles[key] = title.strip()
        return key

    def add(day, key, minutes):
        if not key or type(minutes) is not int or not 0 < minutes <= 1440:
            return
        if not isinstance(day, str) or date.fromisoformat(day).isoformat() != day:
            raise ValueError("Unrecognized date")
        days.setdefault(day, {})[key] = minutes

    for report in monthly:
        for player in report.get("players", []):
            if profile_id(player) != selected:
                continue
            data = player.get("summary") or {}
            for game in data.get("ranking") or []:
                remember(game.get("stat", {}).get("meta", {}))
            for day in data.get("dailyStats") or []:
                for key, entry in (day.get("games") or {}).items():
                    add(day["date"], game_key(key), entry.get("totalTime"))

    for day in daily:
        if day.get("result") == "CALCULATING":
            continue
        use_daily = day["date"] not in days
        for player in day.get("players", []):
            if profile_id(player) != selected:
                continue
            for game in player.get("playedGames") or []:
                key = remember(game.get("meta") or {})
                if use_daily:
                    add(day["date"], key, game.get("playingTime"))

    return [{"date": day, "applicationId": key, "title": titles.get(key, ""),
             "minutes": minutes}
            for day, games in sorted(days.items()) for key, minutes in sorted(games.items())]


async def reports(api, device, requested=None):
    if requested:
        year, month = map(int, requested.split("-"))
        result = await api.async_get_device_monthly_summary(device, year, month)
        summary = result["json"].get("summary")
        if not summary:
            raise SystemExit(f"Nintendo returned no monthly report for {requested}.")
        return [summary], []

    catalog = (await api.async_get_device_monthly_summaries(device))["json"]
    months = {(int(m["year"]), int(m["month"])) for m in catalog["available"]}
    monthly = []
    for year, month in sorted(months):
        print(f"Reading {year}-{month:02d}…")
        result = await api.async_get_device_monthly_summary(device, year, month)
        summary = result["json"].get("summary")
        if summary:
            monthly.append(summary)
        await asyncio.sleep(0.5)
    daily = (await api.async_get_device_daily_summaries(device))["json"]["dailySummaries"]
    return monthly, daily


async def main(requested):
    import aiohttp
    from pynintendoparental.api import Api
    from pynintendoparental.authenticator import Authenticator

    if not sys.stdin.isatty():
        raise SystemExit("Run this in an interactive terminal.")
    logging.disable(logging.CRITICAL)
    warnings.simplefilter("error", getpass.GetPassWarning)
    print("Only continue for your own paired console and profile. Sign in on Nintendo's site.")
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=30)) as session:
        auth = Authenticator(client_session=session)
        print(auth.login_url)
        link = getpass.getpass("Paste the private link from 'Select this person' here (hidden): ")
        await auth.async_complete_login(link)
        api = Api(auth, "Asia/Kuala_Lumpur", "en-GB")
        devices = (await api.async_get_account_devices())["json"]["ownedDevices"]
        device = choose("console", [(d["deviceId"], d["label"]) for d in devices])
        monthly, daily = await reports(api, device, requested)

    players = {}
    for report in monthly + daily:
        for player in report.get("players", []):
            key = profile_id(player)
            if key:
                players[key] = player["profile"].get("nickname") or "Unnamed"
    selected = choose("profile", list(players.items()))
    records = extract(monthly, daily, selected)
    if requested:
        records = [r for r in records if r["date"].startswith(requested + "-")]
    if not records:
        raise SystemExit("Nintendo returned no supported daily game records for that profile.")
    target = Path(f"switchlog-history-{requested}.json" if requested else "switchlog-history.json")
    if target.exists():
        raise SystemExit(f"Move the existing {target} first. Nothing overwritten.")
    with os.fdopen(os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as out:
        json.dump({"format": "switchlog-calendar-v1", "records": records}, out, ensure_ascii=False)
    print(f"Saved {len(records)} game records to {target}. Open Calendar in Switchlog to review and import.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", help="Request one report by date, for example 2025-11.")
    args = parser.parse_args()
    if args.month and (not re.fullmatch(r"20[0-9]{2}-(0[1-9]|1[0-2])", args.month)
                       or not "2017-03" <= args.month <= date.today().isoformat()[:7]):
        parser.error("Choose a past or current month in YYYY-MM format.")
    try:
        asyncio.run(main(args.month))
    except KeyboardInterrupt:
        raise SystemExit("Cancelled.") from None
    except Exception as exc:
        raise SystemExit(f"Could not read the reports ({type(exc).__name__}). Check login and pairing.") from None
