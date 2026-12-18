# Pasadena Wildfire Parcel Profile

**Live site: https://isamuthung.github.io/Pasadena-Wildfire-Parcel-Profile/**

An interactive map and printable reports covering all 40,182 assessor parcels in the City of Pasadena, California.
For each parcel it shows seven measured wildfire-relevant conditions (building age, neighbor spacing, fire hazard
zone, nearby wildland, tree canopy, slope and road access) and dozens of measured attributes.

It reports measured attributes only: **no model, no risk score, no recommendations.** "Conditions present" is a
count of conditions to review. It is not a probability of loss and not a compliance or code determination. This
is an independent analysis, not a product of the City of Pasadena, CAL FIRE or any other agency.

## Using it

Open the live site; parcels appear after about 10–20 seconds (the page loads all of the data at once).

- **Map:** switch between Parcels and Clusters (groups of nearby buildings), choose what to **Color By**, and hover
  for values.
- **Find a Parcel:** type an assessor ID (AIN), e.g. `5704030012`, to open its parcel report.
- **Reports:** Study Area Overview, Inspection Packet, parcel and neighborhood reports. Each has a
  **Save as PDF** button that uses your browser's print dialog.
- **Export:** download the current layer's attributes as CSV. **Attribute Table** lists them in the page.

Everything runs in your browser: no searches, selections or exports are sent anywhere. The page fetches only its map library (MapLibre GL JS
from unpkg.com) and the basemap (OpenFreeMap, free and keyless, © OpenMapTiles, data © OpenStreetMap contributors).

## Key findings

Run `run_84e6d2a69f93` (2026-12-18, reference date 2026-12-18), Wildfire Parcel Profile 1.2.2.

| Measure | Parcels |
|---|---|
| Parcels / residential | 40,182 / 36,535 |
| In a Very High Fire Hazard Severity Zone (CAL FIRE, local responsibility area) | 5,052 (4,865 residential) |
| Wildland-urban interface: Interface / Intermix | 5,824 / 406 |
| Built 2007 or earlier (before California's Chapter 7A wildfire building code) | 36,273 of 37,998 with a known year |
| Another structure within 30 ft | 36,051 of 38,128 assessed |
| Nearest road more than 150 ft away | 4,045 |
| Mean slope ≥ 20° within 100 m | 387 |
| Wildland land cover within 100 ft | 166 |
| Residential parcels with 3+ / 4+ conditions present | 6,560 / 409 |
| Median distance to the nearest fire station (any department) | 1,059 m |

Conditions concentrate in the **western hills and Arroyo Seco** (ZIP 91105: 2,746 of 4,716 homes have 3+
conditions; 91103: 1,387 of 5,756) and along the **northeast edge near Eaton Canyon**. Most of central and south
Pasadena sits at a baseline of two: older homes built close together.

## Read before using the numbers

- **Condo units are separate parcels.** 10,611 parcels share 623 lot polygons, so counts of parcels/homes run high
  in condo areas.
- **Two conditions use demo thresholds:** dense canopy (≥ 50 %) and steep slope (≥ 20°). The other five follow a
  published reference (CBC Chapter 7A, PRC 4291, CAL FIRE FHSZ, CFC 503.1.1).
- **30 m rasters** (land cover, canopy, fuels) can't resolve the 5-ft home ignition zone. Building footprints come
  from machine learning and can miss or merge structures.
- **Fire-station distance** is to the nearest station of any department (LA County's station list). It isn't the
  responding station or a response time. San Marino's station is missing from the County list.
- One parcel was left out (AIN 5729006025: year built 1875, before the tool's 1878 minimum); 144 parcels have no
  year built.

Every input layer, its version and its checks: **[DATA_SOURCES.md](DATA_SOURCES.md)**.

## Privacy

The site publishes parcel-level property data: assessor parcel numbers (AIN), parcel outlines, year built,
residential / non-residential use, the nearest street's name, measured attributes and per-parcel condition flags.
This comes from public records (LA County Assessor) and public datasets. It contains no owner names, no addresses,
no contact details and no personal information about residents.

## What's in this repository

| Path | What |
|---|---|
| `index.html`, `app.js`, `core.js` | The static site (no build step, no server) |
| `data/parcel_profile.js` | Every parcel's geometry and measured attributes |
| `data/parcel_profile.links.js` | Each parcel's extent and neighborhood, for the reports |
| `data/cluster_summary.js` | 4,363 building clusters with summary statistics |
| `data/footprints.js` | Building footprints for the report maps |
| `site.json` | Field documentation, map classes, condition criteria, sources |
| `report.json` | The full run report: inputs, parameters, counts, coverage, every field |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are |

GitHub Pages serves it from the `main` branch root. To run it locally, serve this folder with any static web server
(`python -m http.server`) or open `index.html` directly.
