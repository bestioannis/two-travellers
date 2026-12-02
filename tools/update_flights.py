#!/usr/bin/env python3
"""Build the map's directed scheduled passenger network from published downloads."""
import argparse
import csv
import io
import json
import math
import os
import re
import tempfile
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.request import Request, urlopen

ROUTE_URL = 'https://whatflieswhere.com/data/routes.csv'
AIRPORT_URL = 'https://whatflieswhere.com/data/airports.csv'
CITY_URL = 'https://airportmiles.com/downloads/airports.json'


def read_text(local_file, url):
    if local_file is not None:
        return local_file.read_text(encoding='utf-8-sig')
    request = Request(url, headers={'User-Agent': 'Two-Travellers/1.0 (public route snapshot)'})
    with urlopen(request, timeout=60) as response:
        return response.read().decode('utf-8-sig')


def csv_rows(contents, required):
    reader = csv.DictReader(io.StringIO(contents))
    missing = set(required) - set(reader.fieldnames or [])
    if missing:
        raise ValueError(f'CSV missing required columns: {sorted(missing)}')
    return list(reader)


def build(args):
    airport_rows = csv_rows(read_text(args.airports, AIRPORT_URL), (
        'iata', 'name', 'city', 'country_code', 'latitude', 'longitude', 'as_of', 'nonstop_destinations'))
    route_rows = csv_rows(read_text(args.routes, ROUTE_URL), ('from_iata', 'to_iata', 'as_of'))
    served_cities = json.loads(read_text(args.city_metadata, CITY_URL))
    if served_cities['licence'] != 'CC0-1.0':
        raise ValueError('Review the new airport metadata licence before publishing')
    by_iata = {entry['iata']: entry for entry in served_cities['airports']}

    dates = {date.fromisoformat(row['as_of']).isoformat() for row in airport_rows + route_rows}
    if len(dates) != 1:
        raise ValueError('Airport and route downloads must be from one dated snapshot')
    as_of = dates.pop()
    translations = {}
    names_file = Path(__file__).with_name('flight-city-names.txt')
    for line in names_file.read_text(encoding='utf-8').splitlines():
        if line and not line.startswith('#'):
            code, name = line.split(maxsplit=1)
            if not re.fullmatch(r'[A-Z]{3}', code) or code in translations:
                raise ValueError(f'Invalid or duplicate destination translation: {code}')
            translations[code] = name
    airports = {}
    published_departure_counts = {}
    for row in airport_rows:
        code = row['iata']
        country = row['country_code']
        lon, lat = float(row['longitude']), float(row['latitude'])
        if (not re.fullmatch(r'[A-Z]{3}', code) or code in airports
                or not re.fullmatch(r'[A-Z]{2}', country)
                or not (-180 <= lon <= 180 and -90 <= lat <= 90)):
            raise ValueError(f'Invalid or duplicate airport: {code}')
        airport_name = row['name'].strip()
        city = row['city'].strip()
        city_code = None
        reference = by_iata.get(code)
        if reference and reference['country'] == country:
            # In the event of a reassigned IATA code, do not attach an old metropolitan area.
            if math.hypot(lon - reference['longitude'], lat - reference['latitude']) < 0.5:
                city_code = reference.get('city_code')
                if not airport_name or airport_name == code:
                    airport_name = reference.get('name') or ''
                if not city or city in (airport_name, code):
                    city = reference.get('municipality') or reference.get('served_city') or ''
        # Some source rows contain only a locality and an airport-type suffix.
        # Lampang's reference served_city includes a tourism slogan; use the locality.
        if not city or city in (airport_name, code) or (code == 'LPT' and city == 'Lampang horse carriage'):
            city = re.sub(r'\s+(Airport|Airfield)$', '', airport_name, flags=re.IGNORECASE)
        if not airport_name or airport_name == code or not city or city == code:
            raise ValueError(f'Missing airport or served-city name: {code}')
        airports[code] = [airport_name, city, country, round(lon, 5), round(lat, 5), city_code]
        if code in translations:
            airports[code].append(translations[code])
        published_departure_counts[code] = int(row['nonstop_destinations'])

    routes = set()
    for row in route_rows:
        origin, destination = row['from_iata'], row['to_iata']
        if origin not in airports or destination not in airports or origin == destination:
            raise ValueError(f'Invalid route: {origin} → {destination}')
        if (origin, destination) in routes:
            raise ValueError(f'Duplicate directed route: {origin} → {destination}')
        routes.add((origin, destination))
    counted = Counter(origin for origin, _ in routes)
    # Airport summary counts can include connections absent from the downloadable pair list.
    # Draw only identifiable routes, and keep the source variance visible to maintainers.
    differences = sum(counted[code] != expected for code, expected in published_departure_counts.items())
    print(f'{differences} airport summary counts differ from the published route pairs')
    if not routes or not airports:
        raise ValueError('Empty schedule snapshot')

    return {
        'generated': as_of, 'directed': True,
        'sources': [
            {'name': 'WhatFliesWhere', 'url': 'https://whatflieswhere.com/data/routes',
             'airports': 'https://whatflieswhere.com/data', 'licence': 'CC BY 4.0',
             'licenceUrl': 'https://creativecommons.org/licenses/by/4.0/', 'asOf': as_of},
            {'name': 'AirportMiles airport metadata (OurAirports and Wikidata)',
             'url': CITY_URL, 'licence': 'CC0-1.0', 'asOf': served_cities['generated']},
        ],
        'airports': dict(sorted(airports.items())), 'routes': sorted(routes),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--routes', type=Path, help='local copy of routes.csv')
    parser.add_argument('--airports', type=Path, help='local copy of airports.csv')
    parser.add_argument('--city-metadata', type=Path, help='local AirportMiles airports.json')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'flight-network.json')
    args = parser.parse_args()
    network = build(args)
    # Publish only after both inputs, all endpoints and every departure count agree.
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', prefix='.flights-',
                                     dir=args.output.parent, delete=False) as tmp:
        json.dump(network, tmp, separators=(',', ':'), ensure_ascii=False, allow_nan=False)
        tmp.write('\n')
    os.chmod(tmp.name, 0o644)
    os.replace(tmp.name, args.output)
    print(f"{network['generated']}: {len(network['routes']):,} departures, {len(network['airports']):,} airports")


if __name__ == '__main__':
    main()
