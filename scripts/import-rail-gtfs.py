#!/usr/bin/env python3
"""Build the departure-board snapshot from the rail GTFS feeds in the manifest."""

import argparse
import csv
import io
import json
import math
import unicodedata
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path, PurePosixPath
from urllib.request import urlopen
from zipfile import ZipFile


REPO = Path(__file__).resolve().parent.parent
WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
RAIL_TYPES = {"0", "1", "2", "5", "7", "12"} | {
    str(number) for number in (*range(100, 118), *range(400, 406), *range(900, 907))
}


def rows(archive, name, required=True):
    files = [item for item in archive.namelist() if PurePosixPath(item).name == name + ".txt"]
    if not files and not required:
        return []
    if len(files) != 1:
        raise ValueError(f"Expected one {name}.txt, got {len(files)}")
    return list(csv.DictReader(io.StringIO(archive.read(files[0]).decode("utf-8-sig"))))


def station_name(name):
    text = "".join(unicodedata.normalize("NFKC", name).split())
    return text.removesuffix("停留場").removesuffix("駅")


def catalogue_index(catalogue):
    lookup = defaultdict(list)
    for station in catalogue["stations"]:
        names = {station_name(name) for name in [station["name"], *station.get("aliases", ())]}
        for route in station["routes"]:
            for name in names:
                lookup[route, name].append(station)
    return lookup


def coordinates(stop):
    try:
        point = float(stop["stop_lat"]), float(stop["stop_lon"])
    except (KeyError, ValueError):
        return None
    return point if all(math.isfinite(value) for value in point) else None


def distance_m(point, station):
    lat, lon = point
    north = (station["lat"] - lat) * 111_195
    east = (station["lon"] - lon) * 111_195 * math.cos(math.radians(lat))
    return math.hypot(north, east)


def match_stop(stop, parent, route_ids, aliases, catalogue):
    candidates = [record for record in (stop, parent) if record]
    names = {
        station_name(aliases.get(record["stop_id"], aliases.get(record["stop_name"], record["stop_name"])))
        for record in candidates
    }
    point = next((point for record in candidates if (point := coordinates(record))), None)
    matches = {}
    if point is None:
        return matches
    for route in route_ids:
        stations = {entry["id"]: entry for name in names for entry in catalogue[route, name]}
        nearby = sorted((distance_m(point, entry), ident) for ident, entry in stations.items())
        if nearby and nearby[0][0] <= 950 and (len(nearby) == 1 or nearby[1][0] - nearby[0][0] >= 100):
            matches[route] = nearby[0][1]
    return matches


def get_service_calendar(archive, as_of):
    weekly = rows(archive, "calendar", required=False)
    exceptions = defaultdict(dict)
    for row in rows(archive, "calendar_dates", required=False):
        date_code = date.fromisoformat(row["date"])
        if row["exception_type"] not in ("1", "2"):
            raise ValueError("Unknown GTFS calendar exception")
        exceptions[date_code][row["service_id"]] = row["exception_type"] == "1"
    periods = [(date.fromisoformat(row["start_date"]), date.fromisoformat(row["end_date"]), row)
               for row in weekly if row.get("start_date") and row.get("end_date")]
    bounds = [*exceptions, *(value for start, end, _ in periods for value in (start, end))]
    if not bounds:
        raise ValueError("No dated GTFS service calendars")
    feed = next(iter(rows(archive, "feed_info", required=False)), {})
    start = max(min(bounds), as_of - timedelta(days=1))
    end = max(bounds)
    if feed.get("feed_start_date"):
        start = max(start, date.fromisoformat(feed["feed_start_date"]))
    if feed.get("feed_end_date"):
        end = min(end, date.fromisoformat(feed["feed_end_date"]))
    if not start <= as_of <= end:
        raise ValueError(f"GTFS validity {start}–{end} excludes {as_of}")

    pattern_indices = {}
    day_patterns = {}
    for offset in range((end - start).days + 1):
        day = start + timedelta(days=offset)
        weekday = WEEKDAYS[day.weekday()]
        active = {row["service_id"] for first, last, row in periods if first <= day <= last and row[weekday] == "1"}
        for sid, runs in exceptions.get(day, {}).items():
            if runs:
                active.add(sid)
            else:
                active.discard(sid)
        pattern = frozenset(active)
        day_patterns[day.isoformat()] = pattern_indices.setdefault(pattern, len(pattern_indices))
    return start, end, day_patterns, list(pattern_indices)


def minute_of(value):
    if not value:
        return None
    hour, minute, second = map(int, value.split(":"))
    if not 0 <= hour < 48 or not 0 <= minute < 60 or not 0 <= second < 60:
        raise ValueError(f"Departure time outside supported service day: {value}")
    return hour * 60 + minute


def read_departures(archive, config, catalogue, patterns):
    route_map = config["routes"]
    route_types = {row["route_id"]: row["route_type"] for row in rows(archive, "routes")}
    allowed = set(config.get("allowedRouteTypes", ()))
    if allowed and not config.get("routeTypeNote"):
        raise ValueError("A route-type exception needs a publisher-specific explanation")
    for route in route_map:
        if route_types.get(route) not in RAIL_TYPES | allowed:
            raise ValueError(f"Missing or non-rail GTFS route {route}")
    active_services = set().union(*patterns)
    trips = {row["trip_id"]: row for row in rows(archive, "trips")
             if row["route_id"] in route_map and row["service_id"] in active_services}
    if any(row["trip_id"] in trips for row in rows(archive, "frequencies", required=False)):
        raise ValueError("Selected trips use frequency intervals instead of a fixed timetable")
    stops = {row["stop_id"]: row for row in rows(archive, "stops")}
    visits = defaultdict(list)
    for row in rows(archive, "stop_times"):
        ident = row["trip_id"]
        if ident in trips:
            visits[ident].append(row)
    aliases = config.get("stopAliases", {})
    labels = config.get("directionLabels", {})
    matched = {}
    missed = set()
    board = defaultdict(lambda: defaultdict(list))
    for ident, trip in trips.items():
        route = trip["route_id"]
        stops_on_trip = sorted(visits[ident], key=lambda row: int(row["stop_sequence"]))
        physical_matches = []
        for visit in stops_on_trip:
            stop = stops[visit["stop_id"]]
            key = (route, stop["stop_id"])
            if key not in matched:
                matched[key] = match_stop(stop, stops.get(stop.get("parent_station")), route_map[route], aliases, catalogue)
            physical_matches.append(matched[key])
        for index, visit in enumerate(stops_on_trip[:-1]):
            if visit.get("pickup_type", "") not in ("", "0"):
                continue
            minute = minute_of(visit.get("departure_time"))
            if minute is None:
                continue
            current = physical_matches[index]
            if not current:
                missed.add((route, visit["stop_id"], stops[visit["stop_id"]]["stop_name"]))
                continue
            next_routes = physical_matches[index + 1]
            shared_routes = current.keys() & next_routes.keys()
            # At a line boundary the departing train belongs to the onward segment.
            if not shared_routes and (len(current) > 1 or next_routes):
                continue
            destination = (visit.get("stop_headsign") or trip.get("trip_headsign")
                           or stops[stops_on_trip[-1]["stop_id"]]["stop_name"]).strip()
            direction_id = trip.get("direction_id", "")
            label = labels.get(route, {}).get(direction_id)
            key = (label or direction_id or destination, label)
            for physical_route in sorted(shared_routes or current):
                board[current[physical_route], physical_route][key].append((minute, destination, trip["service_id"]))
    return board, missed


def pack_feed(archive, config, as_of, catalogue):
    start, end, day_patterns, patterns = get_service_calendar(archive, as_of)
    board, missed = read_departures(archive, config, catalogue, patterns)
    destinations = sorted({destination for groups in board.values() for trips in groups.values()
                           for _, destination, _ in trips})
    destination_indices = {name: index for index, name in enumerate(destinations)}
    factor = len(destinations)
    today = patterns[day_patterns[as_of.isoformat()]]
    served = sum(any(sid in today for trips in groups.values() for _, _, sid in trips) for groups in board.values())
    if not served:
        raise ValueError(f"No current matched station–route timetable in {config['id']}")
    stations = defaultdict(dict)
    for (station, route), groups in sorted(board.items()):
        directions = []
        for key, trips in sorted(groups.items(), key=lambda item: item[0][0]):
            label = key[1] or f"{Counter(destination for _, destination, _ in trips).most_common(1)[0][0]}方面"
            departures_by_pattern = {}
            for index, services in enumerate(patterns):
                departures = sorted(minute * factor + destination_indices[destination]
                                    for minute, destination, sid in trips if sid in services)
                if departures:
                    departures_by_pattern[index] = departures
            if departures_by_pattern:
                if any(other == label for other, _ in directions):
                    raise ValueError(f"Ambiguous direction label {label} at {station}, {route}; configure directionLabels")
                directions.append([label, departures_by_pattern])
        stations[station][route] = directions
    print(f"{config['id']}: {len(stations)} stations / {len(board)} station–route pairs; "
          f"{served} active on {as_of}; source through {end}")
    if missed:
        print("  GTFS stops without a verified catalogue match:", ", ".join(f"{rid}:{sid} {name}" for rid, sid, name in sorted(missed)))
    return dict(source=config["source"], validFrom=start.isoformat(), validThrough=end.isoformat(),
                dayPatterns=day_patterns, destinations=destinations, stations=stations)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--as-of", type=date.fromisoformat, required=True)
    parser.add_argument("--feeds", type=Path, help="Directory with local <id>.zip files; omit to download the listed feeds")
    parser.add_argument("--manifest", type=Path, default=REPO / "scripts" / "rail-gtfs-sources.json")
    parser.add_argument("--output", type=Path, default=REPO / "gtfs-data.js")
    args = parser.parse_args()
    national = json.loads((REPO / "national-data.json").read_text())
    lookup = catalogue_index(national)
    railways = {item["id"] for item in national["lines"]}
    feeds = []
    for config in json.loads(args.manifest.read_text()):
        if set().union(*config["routes"].values()) - railways:
            raise ValueError(f"Unknown catalogue route in {config['id']}")
        if args.feeds:
            archive_path = args.feeds / (config["id"] + ".zip")
        else:
            with urlopen(config["downloadUrl"], timeout=40) as response:
                archive_path = io.BytesIO(response.read())
        try:
            with ZipFile(archive_path) as archive:
                feeds.append(pack_feed(archive, config, args.as_of, lookup))
        except ValueError as error:
            raise ValueError(f"{config['id']}: {error}") from error
    generated = ",\n".join(f"  {json.dumps(feed, ensure_ascii=False, separators=(',', ':'))}" for feed in feeds)
    args.output.write_text(f"// Generated by scripts/import-rail-gtfs.py from the attributed operator feeds.\nexport default [\n{generated}\n];\n")


if __name__ == "__main__":
    main()
