/* Wildfire Parcel Profile results site: pure helpers (formatting, comparisons in words, report sentences,
   ranking, CSV). No DOM access, so tests run them in Node (tests/test_site_reports.py). Measured attributes
   only: comparisons describe a position among this run's parcels, never risk. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WPP = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const isNum = (v) => typeof v === "number" && Number.isFinite(v);
  const asBool = (v) => (v === true || v === 1 || v === "true" ? true
    : v === false || v === 0 || v === "false" ? false : null);

  /* Values a dataset or a missing column can carry for "no value" (1.1.1): never printed. */
  const MISSING_TEXT = new Set(["", "<na>", "nan", "none", "null", "nat", "undefined"]);
  const isMissing = (v) => v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v))
    || (typeof v === "string" && MISSING_TEXT.has(v.trim().toLowerCase()));
  const nf = (v, d) => v.toLocaleString("en-US", {maximumFractionDigits: d === undefined ? 0 : d});
  function fmt(v) {
    if (isMissing(v)) return "—";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v === "number") {
      const a = Math.abs(v);
      if (Number.isInteger(v)) return a >= 1000 ? nf(v) : String(v);  // thousands separators on every count
      return a >= 1000 ? nf(v) : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1).replace(/\.0$/, "") : a >= 1 ? v.toFixed(2).replace(/\.?0+$/, "")
        : a === 0 ? "0" : String(Number(v.toPrecision(2)));
    }
    return String(v);
  }
  const UNIT = {percent: "%", m: "m", m2: "m²", ha: "ha", ft: "ft", years: "years", degrees: "°",
                "per km2": "per km²", "km per km2": "km per km²", "kg/m3": "kg/m³"};
  const UNIT_WORD = {...UNIT, m: "ft (m)", count: "count", fraction: "%", year: "year", percentile: "percentile"};
  const M_TO_FT = 3.28084;
  /* A length in feet first, meters alongside (1.1.1): "22 ft (6.8 m)". Stored values stay in meters. */
  function feet(m) {
    if (!isNum(m)) return "—";
    const ft = m * M_TO_FT;
    return `${ft >= 100 ? nf(Math.round(ft)) : fmt(Number(ft.toPrecision(2)))} ft (${fmt(m)} m)`;
  }
  function withUnit(v, units) {
    if (typeof v === "boolean") return fmt(v);
    if (!isNum(v)) return fmt(v);
    if (units === "year") return String(v);  // a year, not a count: no separator
    if (units === "fraction") return `${fmt(v * 100)}%`;
    if (units === "m") return feet(v);
    const u = UNIT[units];
    if (!u) return fmt(v);
    return u === "%" || u === "°" ? `${fmt(v)}${u}` : `${fmt(v)} ${u}`;
  }
  /* One rule for shares everywhere (1.1.1): "0%", "<1%", "37%", ">99%" (tables) or "all but N (99.9%)" (sentences
     need the counts), "100%". The same value reads the same in Key Findings and in tables. */
  function pctTable(share) {
    if (!isNum(share)) return "—";
    if (share <= 0) return "0%";
    if (share >= 1) return "100%";
    if (share < 0.01) return "<1%";
    if (share > 0.99) return ">99%";
    return `${Math.round(100 * share)}%`;
  }
  function pctSentence(k, n) {
    if (!n) return "—";
    if (k === n) return "all";
    if (k === 0) return "none";
    const share = k / n;
    if (share > 0.99) return `all but ${nf(n - k)} (${(Math.floor(1000 * share) / 10).toFixed(1)}%)`;
    return pctTable(share);
  }
  const unitWord = (units) => UNIT_WORD[units] || (units && units !== "as in source" ? units : "");
  const pct = (share) => Math.round(100 * share);
  const cellText = (v) => (isMissing(v) ? "" : v);

  // ------------------------------------------------------------------ comparisons
  function sortedNumbers(values) {
    const out = [];
    for (const v of values) if (isNum(v)) out.push(v);
    return Float64Array.from(out).sort();
  }
  function lowerBound(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; }
  function upperBound(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m; } return lo; }

  /* Where x sits among the sorted values: {kind, pct}. kind "same" when at least half the values equal x
     (ties dominate), "only" when x is the only value, else "higher" (pct = share strictly below) or "lower"
     (pct = share strictly above). */
  function compare(sorted, x) {
    const n = sorted ? sorted.length : 0;
    if (!n || !isNum(x)) return {kind: "none", pct: null};
    if (n === 1) return {kind: "only", pct: null};
    const below = lowerBound(sorted, x), equal = upperBound(sorted, x) - below, above = n - below - equal;
    if (equal / n >= 0.5) return {kind: "same", pct: pct(equal / n)};
    if (below >= above) return {kind: "higher", pct: Math.min(99, pct(below / n)), below: below / n};
    return {kind: "lower", pct: Math.min(99, pct(above / n)), above: above / n};
  }
  /* The comparison as words: "higher than 65% of parcels here", "same as most parcels here". */
  function comparePhrase(c, opts) {
    const o = {higher: "higher than", lower: "lower than", noun: "parcels", ...(opts || {})};
    if (c.kind === "only") return `the only one of the ${o.noun} here with a value`;
    if (c.kind === "same") return `same as most ${o.noun} here`;
    if (c.kind === "higher") return `${o.higher} ${Math.max(1, c.pct)}% of ${o.noun} here`;
    if (c.kind === "lower") return `${o.lower} ${Math.max(1, c.pct)}% of ${o.noun} here`;
    return "";
  }
  /* "among the highest 20% here" / "among the lowest 10% here" (buckets of 5, 10 and 20 %), else the plain
     comparison. */
  const BUCKETS = [5, 10, 20];
  function rankPhrase(sorted, x, opts) {
    const c = compare(sorted, x);
    const bucket = (rest) => BUCKETS.find((b) => 100 * rest <= b + 1e-9);
    if (c.kind === "higher" && c.below >= 0.8) return `among the highest ${bucket(1 - c.below)}% here`;
    if (c.kind === "lower" && c.above >= 0.8) return `among the lowest ${bucket(1 - c.above)}% here`;
    return comparePhrase(c, opts);
  }
  /* Words for a flag or a class among the values of the layer. */
  function shareWords(values, v, noun) {
    let n = 0, same = 0;
    for (const x of values) { if (x === null || x === undefined || x === "") continue; n += 1; if (x === v) same += 1; }
    if (!n || v === null || v === undefined) return "";
    return `${pctTable(same / n)} of ${noun || "parcels"} here have this value`;
  }
  function boolWords(values, v, noun) {
    let n = 0, yes = 0;
    for (const x0 of values) { const x = asBool(x0); if (x === null) continue; n += 1; if (x) yes += 1; }
    if (!n || asBool(v) === null) return "";
    return `true for ${pctTable(yes / n)} of ${noun || "parcels"} here`;
  }

  // ------------------------------------------------------------------ classes and conditions
  const HAZARD_SCALE = ["Low", "Moderate", "Elevated", "High", "Very High", "Extreme"];
  function highestClass(values) {
    let best = null, rank = -2;
    for (const v of values) {
      if (v === null || v === undefined || v === "") continue;
      const r = HAZARD_SCALE.indexOf(v);  // -1: a class outside the scale ranks below every known one
      if (r > rank) { best = v; rank = r; }
    }
    return best;
  }
  function conditionStatus(v) {
    const b = asBool(v);
    return b === true ? "Present" : b === false ? "Not present" : "Not checked";
  }

  // ------------------------------------------------------------------ report sentences
  const radiusOf = (name) => { const m = /_(\d+)m$/.exec(name || ""); return m ? Number(m[1]) : null; };
  const distText = (r) => (r >= 1000 ? `${fmt(r / 1000)} km` : `${r} m`);

  /* "At a Glance": up to `max` sentences, each a fixed template (site.json "glance", built from
     service/site/text.py: one per layer profile and metric) filled with the parcel's measured values. No text is
     generated: a template names the measure, the page puts in the value and, when the template asks, a comparison
     with this run's parcels. row: the parcel's attributes; ctx.sorted(col): the sorted values of the column among
     this run's profiled parcels. */
  function fill(text, value) { return String(text || "").replace("{value}", value); }
  function yearsAgo(v) {
    const n = Math.round(v);
    return v < 1 ? "less than a year ago" : `about ${n} year${n === 1 ? "" : "s"} ago`;
  }
  function glance(row, templates, ctx, max) {
    const out = [], limit = max || 6;
    const sorted = (c) => (ctx && ctx.sorted ? ctx.sorted(c) : null);
    for (const t of templates || []) {
      const f = (t.fields || [])[0], v = f ? row[f] : undefined;
      let s = "";
      if (t.kind === "structure") {
        const present = asBool(row.bldg_present), n = row.bldg_on_parcel, year = row.year_built;
        if (present !== null) {
          s = present && isNum(n) && n > 0 ? `${n} structure${n === 1 ? "" : "s"}`
            : present ? "Shares a structure with a neighboring parcel" : "No structure found on this parcel";
          if (isNum(year)) s += present ? `, built ${year}` : ` (year built on record: ${year})`;
        } else if (isNum(year)) s = `Built ${year}`;
      } else if (t.kind === "class") {
        const cls = highestClass((t.fields || []).map((c) => row[c]));
        s = cls ? fill(t.text, cls) : t.none || "";
      } else if (!isNum(v)) {
        s = t.none || "";
      } else if (t.kind === "years_since") {
        s = fill(t.text, yearsAgo(v));
      } else if (t.kind === "cell_distance") {
        s = cellDistance(v, t.cell_m, {zero: t.zero, adjacent: t.adjacent, text: t.text});
      } else if (t.kind === "distance" && isNum(t.cap) && v >= t.cap && t.beyond) {
        s = t.beyond;
      } else if (v === 0 && t.zero) {
        s = t.zero;
      } else if (v === 1 && t.one) {
        s = t.one;
      } else {
        s = fill(t.text, t.kind === "count" ? fmt(v) : withUnit(v, t.units));
        if (t.rank) {
          const p = rankPhrase(sorted(f), v);
          if (p) s += ` — ${p}`;
        } else if (t.higher || t.lower) {
          const p = comparePhrase(compare(sorted(f), v), {higher: t.higher, lower: t.lower});
          if (p) s += ` — ${p}`;
        }
      }
      if (s) out.push(s);
    }
    return out.slice(0, limit);
  }

  // ------------------------------------------------------------------ inspection packet and key findings (1.1.0)
  /* Conditions present on (nearly) every profiled parcel do not distinguish parcels: the packet states them once
     on its cover and leaves them out of the ranking. */
  const UNIVERSAL_SHARE = 0.95;
  /* Per condition: {name, label, short, finding, present, assessed, share (present / profiled), assessedShare}. */
  function conditionStats(rows, conds) {
    const prof = (rows || []).filter((r) => asBool(r.scored) !== false), n = prof.length;
    return (conds || []).map((c) => {
      let present = 0, assessed = 0;
      for (const r of prof) { const b = asBool(r[c.name]); if (b !== null) { assessed += 1; if (b) present += 1; } }
      return {...c, present, assessed, profiled: n, share: n ? present / n : null, assessedShare: n ? assessed / n : null};
    });
  }
  const universal = (stats, min) => (stats || []).filter((s) => s.assessed && s.share >= (min || UNIVERSAL_SHARE));
  /* Conditions present on the parcel, without the universal ones (names). */
  const presentOf = (row, conds, skip) => (conds || []).filter((c) => !(skip || []).includes(c.name) && asBool(row[c.name]) === true);
  /* At most `max` parcels per group (building cluster) in a ranked order, then the first n (1.2.0): the packet covers
     the area rather than one street. groupOf(i) null = no group (no limit). */
  function spread(order, groupOf, max, n) {
    const seen = new Map(), out = [];
    for (const i of order) {
      if (out.length >= n) break;
      const g = groupOf ? groupOf(i) : null;
      if (g !== null && g !== undefined && max > 0) {
        const k = seen.get(g) || 0;
        if (k >= max) continue;
        seen.set(g, k + 1);
      }
      out.push(i);
    }
    return out;
  }
  /* How conditions stack (1.2.0): profiled parcels with 0, 1, 2, 3 and 4 or more conditions present, the shared
     (whole-area) conditions not counted. */
  function stackCounts(rows, conds, skip) {
    const out = [0, 0, 0, 0, 0];
    for (const r of rows || []) if (asBool(r.scored) !== false) out[Math.min(4, presentOf(r, conds, skip).length)] += 1;
    return out;
  }
  /* 1.2.1: the packet's pick: in ranked order, skip a parcel whose main structure is already listed (a shared
     footprint) and keep at most `max` per group (building cluster), until n. Returns {idx, dup, capped}. */
  function pick(order, o) {
    const seenG = new Map(), seenS = new Set(), idx = [];
    let dup = 0, capped = 0;
    for (const i of order) {
      if (idx.length >= o.n) break;
      const st = o.structureOf ? o.structureOf(i) : null;
      if (st !== null && st !== undefined && seenS.has(st)) { dup += 1; continue; }
      const g = o.groupOf ? o.groupOf(i) : null;
      if (g !== null && g !== undefined && o.max > 0) {
        const k = seenG.get(g) || 0;
        if (k >= o.max) { capped += 1; continue; }
        seenG.set(g, k + 1);
      }
      if (st !== null && st !== undefined) seenS.add(st);
      idx.push(i);
    }
    return {idx, dup, capped};
  }
  /* Mid-rank percentile of x among the sorted values (0–100), 1.2.1: the dot on a percentile strip. */
  function pctRank(sorted, x) {
    if (!isNum(x) || !sorted || !sorted.length) return null;
    const lo = lowerBound(sorted, x), hi = upperBound(sorted, x);
    return 100 * (lo + (hi - lo) / 2) / sorted.length;
  }
  /* Comparison words per measure (1.2.1): "closer neighbors than", "built earlier than"…; plain otherwise. */
  function compareWords(d) {
    const n = (d && d.name) || "", prof = (d && d.entry_profile) || "";
    if (/nearest(_edge)?_m$/.test(n)) return {lower: "closer neighbors than", higher: "more space to the nearest structure than"};
    if (d && d.units === "year") return {lower: "built earlier than", higher: "built later than"};
    if (prof === "roads" && /dist_m$/.test(n)) return {lower: "closer to a road than", higher: "farther from a road than"};
    if (/dist_wildland_m$/.test(n)) return {lower: "closer to wildland than", higher: "farther from wildland than"};
    if (/_count_\d+m$/.test(n)) return {lower: "fewer neighbors than", higher: "more neighbors than"};
    return {lower: "lower than", higher: "higher than"};
  }
  /* "[1–5, 7, 8, 11]": consecutive source numbers as ranges (1.2.1). */
  function sourceRanges(nums) {
    const a = [...new Set((nums || []).filter(isNum))].sort((x, y) => x - y), out = [];
    for (let i = 0; i < a.length;) {
      let j = i;
      while (j + 1 < a.length && a[j + 1] === a[j] + 1) j += 1;
      out.push(j - i >= 2 ? `${a[i]}–${a[j]}` : j > i ? `${a[i]}, ${a[j]}` : String(a[i]));
      i = j + 1;
    }
    return out.length ? `[${out.join(", ")}]` : "";
  }
  /* The Key Findings line from How Conditions Stack (1.2.1): "541 homes (7%) have 3 or more conditions present; the
     Inspection Priority Packet starts with them." counts: stackCounts (0, 1, 2, 3, 4+), whole-area conditions not
     counted; noun "homes" or "parcels". */
  function stackFinding(counts, noun) {
    const c = counts || [], n = c.reduce((a, b) => a + b, 0), w = noun || "parcels";
    if (!n) return "";
    for (const k of [3, 2, 1]) {
      const m = c.slice(k).reduce((a, b) => a + b, 0);
      if (m > 0) return `${nf(m)} ${m === 1 ? w.replace(/s$/, "") : w} (${pctTable(m / n)}) ${m === 1 ? "has" : "have"} ${k} or more conditions present; the Inspection Priority Packet starts with ${m === 1 ? "it" : "them"}.`;
    }
    return `No ${w.replace(/s$/, "")} has a condition present beyond those that apply to the whole area.`;
  }
  /* Which way the ground faces, from cos(aspect − 225°) (1.2.0): 0 is flat ground. */
  function aspectWord(v) {
    if (!isNum(v)) return "";
    if (v === 0) return "flat";
    return v >= 0.38 ? "southwest" : v <= -0.38 ? "northeast" : "southeast or northwest";
  }
  const median = (sorted) => (sorted && sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null);
  /* At a Glance templates without the lines that repeat a condition shared by the whole area (1.1.1): a template is
     dropped when it reads a column such a condition reads (the structure line, which says more, stays). */
  function glanceWithout(templates, shared) {
    const cols = new Set((shared || []).flatMap((u) => u.reads || []));
    return (templates || []).filter((t) => t.kind === "structure" || !(t.fields || []).some((f) => cols.has(f)));
  }
  /* "Pre-2008 · Neighbor <30 ft · Far from road" (short names), or "" when none. */
  const shortList = (row, conds, skip) => presentOf(row, conds, skip).map((c) => c.short || c.label).join(" · ");
  /* Packet order. By conditions present (the universal ones left out), most first, then by the nearest structure
     edge to edge, closest first (missing last), then by ID; or by any numeric field (dir), ties by ID. keep()
     filters rows; n caps the list. Returns row indices. */
  function packetOrder(rows, conds, skip, opts) {
    const o = {field: "conditions_present", dir: "desc", tie: "bldg_nearest_edge_m", n: 10, ...(opts || {})};
    const id = o.idOf || ((i) => String(i));
    const idx = [];
    rows.forEach((r, i) => { if (!o.keep || o.keep(r)) idx.push(i); });
    const byId = (a, b) => (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0);
    if (o.field === "conditions_present") {
      const cnt = rows.map((r) => presentOf(r, conds, skip).length);
      const tie = (i) => (isNum(rows[i][o.tie]) ? rows[i][o.tie] : Infinity);
      const sign = o.dir === "asc" ? 1 : -1;
      idx.sort((a, b) => (cnt[a] - cnt[b]) * sign || tie(a) - tie(b) || byId(a, b));
      return idx.slice(0, o.n);
    }
    const keep = idx.filter((i) => isNum(rows[i][o.field])), sign = o.dir === "asc" ? 1 : -1;
    keep.sort((a, b) => (rows[a][o.field] - rows[b][o.field]) * sign || byId(a, b));
    return keep.slice(0, o.n);
  }
  /* Key Findings of the Study Area Overview: fixed templates over the condition shares, ordered by how much each
     distinguishes parcels (shares near 50 % first); conditions on (nearly) all or (almost) no parcels come last,
     noted as not distinguishing them. stats: conditionStats(); n: profiled parcels. */
  /* A condition shared by (nearly) the whole area, in one sentence (1.2.1; the packet's cover and the overview's Key
     Findings): "All 7,842 parcels are in …", "All but 11 parcels (99.8%) are in …", "Nearly all parcels (97%) are in …".
     s: a conditionStats item; n: profiled parcels (defaults to s.profiled). */
  function sharedSentence(s, n) {
    const N = isNum(n) ? n : s.profiled, k = s.present, f = s.finding || `share: ${s.label}`;
    if (k === N) return `All ${nf(N)} parcels ${f}`;
    if (N && k / N > 0.99) return `All but ${nf(N - k)} parcel${N - k === 1 ? "" : "s"} (${pctSentence(k, N).replace(/^all but [\d,]+ \((.*)\)$/, "$1")}) ${f}`;
    return `Nearly all parcels (${pctTable(N ? k / N : s.share)}) ${f}`;
  }
  function findings(stats, n) {
    const out = [], all = (stats || []).filter((s) => s.assessed && s.finding);
    if (!n || !all.length) return out;
    const edge = (s) => s.share >= UNIVERSAL_SHARE || s.share <= 1 - UNIVERSAL_SHARE;
    const mid = all.filter((s) => !edge(s)).sort((a, b) => Math.abs(a.share - 0.5) - Math.abs(b.share - 0.5) || (a.name < b.name ? -1 : 1));
    if (mid.length) out.push(`Within this area: ${mid.map((s) => `${pctTable(s.share)} ${s.finding}`).join("; ")}.`);
    const one = (f) => f.replace(/^(are|have|were) /, (m) => ({"are ": "is ", "have ": "has ", "were ": "was "})[m]);
    for (const s of all.filter(edge).sort((a, b) => b.share - a.share || (a.name < b.name ? -1 : 1))) {
      const k = s.present;
      if (k / n > 0.99) out.push(`${sharedSentence(s, n)}, so it doesn't distinguish them.`);
      else if (s.share >= UNIVERSAL_SHARE) out.push(`${sharedSentence(s, n)}, so it barely distinguishes them.`);
      else if (k === 0) out.push(`No parcel ${one(s.finding)}.`);
      else out.push(`Few parcels (${pctTable(s.share)}) ${s.finding}.`);
    }
    const missing = all.length < (stats || []).length ? (stats || []).filter((s) => !s.assessed).map((s) => s.label) : [];
    if (missing.length) out.push(`Not checked in this run (no data): ${missing.join(", ")}.`);
    return out;
  }
  /* Distance to a class of a categorical raster in words (1.1.1): the distance is measured between cell centers, so
     0 is the parcel's own cell and one cell (or its diagonal) is the adjacent cell. */
  function cellDistance(v, cellM, words) {
    const w = words || {};
    if (!isNum(v)) return w.none || "";
    if (isNum(cellM) && cellM > 0) {
      if (v < cellM / 2) return w.zero || "";
      if (v <= cellM * Math.SQRT2 + 1e-6) return fill(w.adjacent || "", `${fmt(cellM)} m`);
    }
    return fill(w.text || "{value}", withUnit(v, "m"));
  }

  // ------------------------------------------------------------------ ranking, scale bar, CSV
  /* Indices of rows ranked by `field` (descending unless dir = "asc"), nulls left out, ties by id; keep()
     filters rows. */
  function rank(rows, field, dir, keep, n, idOf) {
    const idx = [];
    rows.forEach((r, i) => { if (isNum(r[field]) && (!keep || keep(r))) idx.push(i); });
    const sign = dir === "asc" ? 1 : -1, id = idOf || ((i) => String(i));
    idx.sort((a, b) => (rows[a][field] - rows[b][field]) * sign || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0));
    return n ? idx.slice(0, n) : idx;
  }
  /* A scale bar for a map: the longest "nice" length (1, 2, 5 × 10^k m) that fits in maxPx pixels. */
  function scaleBar(metersPerPixel, maxPx) {
    const maxM = metersPerPixel * maxPx;
    const p = Math.pow(10, Math.floor(Math.log10(maxM)));
    const m = [5, 2, 1].map((k) => k * p).find((x) => x <= maxM) || p;
    return {px: m / metersPerPixel, label: m >= 1000 ? `${fmt(m / 1000)} km` : `${fmt(m)} m`};
  }
  const FORMULA = /^[=+\-@\t\r]/;
  function csvCell(v) {
    if (isMissing(v)) return "";  // never "<NA>", "nan" or "None" (1.1.1)
    const s = typeof v === "string" ? (FORMULA.test(v) ? `'${v}` : v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function csv(rows, cols) {
    const lines = [cols.map(csvCell).join(",")];
    for (const r of rows) lines.push(cols.map((k) => csvCell(r[k])).join(","));
    return lines.join("\n") + "\n";
  }
  function histogram(values, lo, hi, bins) {
    const counts = new Array(bins).fill(0), w = (hi - lo) / bins || 1;
    for (const v of values) {
      if (!isNum(v)) continue;
      counts[Math.max(0, Math.min(bins - 1, Math.floor((v - lo) / w)))] += 1;
    }
    return counts;
  }

  return {isNum, asBool, fmt, withUnit, unitWord, sortedNumbers, compare, comparePhrase, rankPhrase, shareWords,
          boolWords, highestClass, conditionStatus, glance, rank, scaleBar, csv, csvCell, histogram, radiusOf,
          HAZARD_SCALE, conditionStats, universal, presentOf, shortList, packetOrder, findings, UNIVERSAL_SHARE,
          fill, isMissing, glanceWithout, sharedSentence, spread, pick, pctRank, compareWords, sourceRanges, stackFinding, stackCounts, aspectWord, median, cellText, feet, pctTable, pctSentence, cellDistance};
});
