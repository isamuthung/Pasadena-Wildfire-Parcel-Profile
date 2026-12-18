# Data sources and verification

Run `run_84e6d2a69f93` (2026-12-18). Every input was checked on 2026-12-17/18 in two ways:
- **Content checks** on the exact files the run used: schema, codes and values compared with published facts.
- **Source checks** online: does the release exist, who publishes it, and what are its license terms.

| Input | Source as used | Content check | Source check | Verdict |
|---|---|---|---|---|
| **Parcels** | LA County Assessor parcels, filtered to `TaxRateCity = PASADENA`, one parcel excluded (below) | 40,182 parcels with unique 10-digit AINs; Roll_Year 2026. Fields match the County parcel service (AIN, APN, UseType, YearBuilt1, SitusZIP, TaxRateCity…). Year built 1881–2025 | Official County item (Office of the Assessor), updated monthly, no version numbers; "as is", informational use | Defensible; see the condo note |
| **Buildings** | Microsoft Global ML Building Footprints, release 2026-08-13, from Microsoft's release index | 62,786 footprints (Pasadena + 500 m) with Microsoft's height and confidence fields; median 163 m² | Release index confirmed on Microsoft's storage (13 Aug 2026); a newer release (2026-11-12) exists. License: CDLA-Permissive-2.0 | Defensible; ML footprints can miss or merge structures, and this release postdates the Jan 2025 fires |
| **Land cover** | Annual NLCD 2025 (USGS / MRLC), 30 m | Inside the city: 91 % developed (classes 21–24), 7.5 % shrub (52); only standard NLCD codes | Annual NLCD Collection 1.2 (released 2026-06-30) covers 1985–2025. Public domain | Defensible |
| **Tree canopy** | NLCD Tree Canopy Cover 2025 (USDA Forest Service), 30 m | 0–71 % inside the city, mean 14.7 % | USFS TCC v2025-6 exists; the variant (NLCD vs Science) wasn't recorded, and the name suggests NLCD. Public domain | Defensible |
| **Fuels** | LANDFIRE LF2025 FBFM40, 30 m | 76 % code 91 (urban); every other code is a standard Scott & Burgan 40 code | LF2025 FBFM40 exists (CONUS complete 2026-10-27; final LF2025 release 2026-12-03, after this copy was downloaded on 2026-11-20). Public domain | Defensible |
| **Elevation / slope** | USGS 3DEP 1/3 arc-second (~10 m) | 179–1,040 m inside the city (high points are the city's Arroyo Seco strip in the foothills) | Standard USGS product, no use restrictions | Defensible |
| **Fire hazard zones (LRA)** | CAL FIRE / OSFM FHSZ, local responsibility area 2025 (`FHSZLRA25_1`) | Codes −3 NonWildland, 1 Moderate, 2 High, 3 Very High; 16.6 km² Very High inside the city | CAL FIRE's own Pasadena LRA map (24 Mar 2025) shows Very High along the Arroyo Seco, the San Rafael Hills and the northern edge, matching. No open license stated | Defensible; zones take legal effect when the city adopts them by ordinance |
| **Fire hazard zones (SRA)** | CAL FIRE FHSZ, state responsibility area (effective 1 Apr 2024) | 0.002 km² inside the city (1 parcel) | Confirmed | Defensible, negligible here |
| **Wildland-urban interface** | SILVIS Lab 1990–2020 WUI (California extract) | Official schema and class names (BLK20, WUIFLAG2020, WUICLASS2020, HU2020, VEG2019PC…); LA County blocks | Content matches the official release: Radeloff et al. 2023, USFS Research Data Archive, https://doi.org/10.2737/RDS-2015-0012-4. The copy was obtained from a repost on Wildfire Commons. Public domain | Defensible; cited to the official archive |
| **Fire perimeters** | CAL FIRE FRAP `Firep25_1` | Eaton 2025: 14,056 GIS acres (official incident figure 14,021); Station 2009: 160,833 GIS acres | firep25_1 released April 2026, includes Eaton. CC-BY | Defensible |
| **Roads** | Census TIGER/Line 2026, every segment within 1 km of the city | 2,644 segments; distances are to road centerlines | 2026 release out 14 Oct 2026. Public domain | Defensible as an approximation of the fire code's 150 ft access rule |
| **Fire stations** | LA County Location Management System, Public Safety › Fire Stations (`public.gis.lacounty.gov/public/rest/services/LACounty_Dynamic/LMS_Data_Public/MapServer/137`), every station within 5 km of the city | 35 stations: all 8 Pasadena Fire Department stations (31–34, 36–39) plus LA County, Los Angeles, Glendale, Alhambra, Arcadia, San Gabriel, South Pasadena and Sierra Madre stations | Official County service; records last updated 2020. **San Marino's station is not in the list** | Defensible as "distance to the nearest station of any department". Not a response time and not necessarily the responding station |
| **Fire districts** | Cal OES / CAL FIRE Local Fire Districts | 8 districts incl. Pasadena FD; covers 99.3 % of parcels | Real; Cal OES says "not fully reviewed for accuracy" | Fine for labeling |
| **Fuel treatments** | CA Wildfire & Forest Resilience Task Force, Interagency Treatments (ITS v2.1) | Essentially no treated area inside the city | Real; no license or citation terms stated | Real, but it adds nothing here |
| **Basemap** | OpenFreeMap (OpenMapTiles schema, OpenStreetMap data) | n/a | Free, no key, no request limits for normal use; sends open CORS headers, so the report maps and PDFs render on any site. Attribution shown on the map | Fine |

## Notes that affect how to read the numbers

- **Condo units are separate parcels.** 10,611 parcels (mostly residential condos) share just 623 lot polygons; the
  county records each unit as its own AIN. There are 30,194 distinct lot shapes.
- **One parcel excluded:** AIN 5729006025 (year built 1875, before the tool's 1878 minimum). 144 parcels have year
  built 0 and are treated as unknown.
- **Condition thresholds:** dense canopy (≥ 50 % within 30 m) and steep slope (≥ 20° mean within 100 m) are the
  tool's demo thresholds. The other five follow a published reference:
  - pre-2008: CBC Chapter 7A
  - neighbor within 30 ft: PRC 4291 Zone 1
  - Very High FHSZ: the official CAL FIRE zone
  - wildland within 100 ft: PRC 4291
  - road over 150 ft: CFC 503.1.1

  None of them is a compliance determination.
- **Edges:** roads (1 km) and fire stations (5 km) extend past the city line, so parcels at the edge see the
  nearest road or station even when it's in a neighboring city. The hazard-zone, WUI, fire-perimeter and
  fire-district layers are limited to polygons touching the city, which doesn't matter for "which zone is this
  parcel in". Buildings extend 500 m past the city line.
- **How this run differs from the first one** (2026-12-18, `run_8cfeca013ba5`):
  - **Stations:** the first run measured station distance to CAL FIRE's facility list, which has just 3 points in
    the city (a county camp, LA County Station 66 and a water tank). This run uses the County's full station list.
    The median distance fell from 3,433 m to 1,059 m.
  - **Roads:** the first run used only roads touching the city, which cut off roads just across the city line. 102
    parcels now have a shorter road distance, and 57 lost a false "road more than 150 ft away" flag.
  - **Plug-in change:** to send roads and stations past the city line, the tool's `points` profile was run with a
    5 km context radius and its `roads` and `lines` profiles with 1 km (a local change; the version still reads
    1.2.2).
- **Resolution:** 30 m rasters can't resolve the 5-ft home ignition zone.

## Attribution and licenses

- Microsoft building footprints: Community Data License Agreement – Permissive 2.0, https://cdla.dev/permissive-2-0/
  (data from https://github.com/microsoft/GlobalMLBuildingFootprints).
- CAL FIRE fire perimeters and facilities: CC-BY (CAL FIRE FRAP).
- LA County parcels and fire stations: County of Los Angeles; provided "as is" for informational purposes, subject to
  https://egis-lacounty.hub.arcgis.com/pages/terms-of-use.
- USGS (NLCD, 3DEP), USDA Forest Service (tree canopy, SILVIS WUI archive), LANDFIRE, U.S. Census TIGER/Line: U.S.
  Government data, no use restrictions; citation requested.
- CAL FIRE / OSFM Fire Hazard Severity Zones, Cal OES fire districts, the interagency treatments: no open license
  stated; provided without warranty.
- Basemap: OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors.
- Map library: MapLibre GL JS 4.7.1 (BSD-3-Clause), loaded from unpkg.com.
