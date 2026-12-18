/* Wildfire Parcel Profile results site (2.1.0; modal 1.0.1; 1.1.0: legend panel, palettes, attribute table,
   Inspection Priority Packet and Study Area Overview redesign): the map view and the printable reports.
   Data: site.json (inlined), the GeoJSON layers (window.WPP_DATA), and lazily loaded parcel rows, links and
   footprints. Values are inserted with textContent only. Measured attributes, condition flags, percentiles and
   summaries only: no model, no scores. */
(function () {
  "use strict";
  const W = window.WPP;
  const SITE = JSON.parse(document.getElementById("site-data").textContent);
  const DATA = (window.WPP_DATA = window.WPP_DATA || {});
  const $ = (id) => document.getElementById(id);
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v);
    for (const k of kids) {
      if (k === null || k === undefined || k === false) continue;
      // 1.1.1: a missing value ("<NA>", "nan", "None", NaN…) is never printed: "—" in its place.
      e.append(k instanceof Node ? k : document.createTextNode(W.isMissing(k) && typeof k !== "string" ? "—"
        : typeof k === "string" && k.trim() !== "" && W.isMissing(k) ? "—" : String(k)));
    }
    return e;
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  /* Sequential palettes for numeric measures (1.1.0), light to dark; the viewer picks one (remembered in this
     browser only). Flags and classes are not colored by a ramp. */
  const PALETTES = {
    orange: {label: "Orange–Red", colors: ["#fde7c8", "#f9bd7e", "#ef8a47", "#cf5425", "#8f2a10"]},
    blue: {label: "Blue", colors: ["#deebf7", "#9ecae1", "#6baed6", "#3182bd", "#08519c"]},
    green: {label: "Green", colors: ["#e5f5e0", "#a1d99b", "#74c476", "#31a354", "#006d2c"]},
    purple: {label: "Purple", colors: ["#efedf5", "#bcbddc", "#9e9ac8", "#756bb1", "#54278f"]},
    grey: {label: "Grey", colors: ["#f0f0f0", "#bdbdbd", "#969696", "#636363", "#252525"]},
  };
  let palette = "orange";
  try { const v = window.localStorage.getItem("wpp.palette"); if (v && PALETTES[v]) palette = v; } catch (e) { /* storage blocked */ }
  const rampColor = (i) => PALETTES[palette].colors[Math.max(0, Math.min(4, i))];
  const P = SITE.parameters || {};
  const minN = Number(P.min_parcels_per_unit) || 0;
  const HAS_MAP = typeof window.maplibregl !== "undefined";
  const PARCELS = "parcel_profile";
  const LAYERS = Object.keys(SITE.layers);
  const UNIT_LAYERS = LAYERS.filter((n) => n !== PARCELS);
  const NOUN = {parcel_profile: "parcels", cluster_summary: "clusters"};
  const ONE = {parcel_profile: "Parcel", cluster_summary: "Cluster"};
  const ROLES = SITE.roles || {};
  const CONDS = SITE.conditions || [];
  const runDate = (SITE.finished_at || "").slice(0, 10);
  const FIELDS = {};
  for (const n of LAYERS) FIELDS[n] = Object.fromEntries((SITE.layers[n].fields || []).map((d) => [d.name, d]));
  const docOf = (layer, name) => (FIELDS[layer] || {})[name];
  const labelOf = (layer, name) => (docOf(layer, name) || {}).label || name;
  const keyOf = (layer) => (SITE.layers[layer] || {}).key;
  const isSuppressed = (layer, r) => layer !== PARCELS && minN > 0 && W.isNum(r.n_profiled) && r.n_profiled < minN;
  // Parcel columns' docs, also when the site has no parcel layer (the summaries name them <column>_mean).
  const parcelDoc = (name) => docOf(PARCELS, name) || UNIT_LAYERS.map((l) => docOf(l, `${name}_mean`)).find(Boolean);
  const titleOf = (name) => (parcelDoc(name) || {}).entry_title || "";

  // ---------------------------------------------------------------- tooltips behind info icons
  const tip = $("tip");
  function info(text) { const b = el("button", {class: "info", type: "button", "aria-label": text}, "i"); b.dataset.tip = text; return b; }
  function showTipAt(x, y, text) {
    if (!text) return;
    tip.textContent = text; tip.style.display = "block";
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(6, Math.min(window.innerWidth - w - 6, x - w / 2))}px`;
    tip.style.top = `${y - h - 10 > 4 ? y - h - 10 : y + 14}px`;
  }
  const hideTip = () => { tip.style.display = "none"; };
  for (const ev of ["mouseover", "focusin"]) {
    document.addEventListener(ev, (e) => {
      const t = e.target.closest && e.target.closest("[data-tip]");
      if (t) { const r = t.getBoundingClientRect(); showTipAt(r.left + r.width / 2, r.top, t.dataset.tip); }
    });
  }
  for (const ev of ["mouseout", "focusout"]) document.addEventListener(ev, (e) => { if (e.target.closest && e.target.closest("[data-tip]")) hideTip(); });

  // ---------------------------------------------------------------- data
  const scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src; s.onload = () => resolve(); s.onerror = () => reject(new Error(`Could not load ${src}`));
        document.head.appendChild(s);
      });
    }
    return scripts[src];
  }
  const store = {rows: {}, index: {}, sorted: {}, members: {}, bbox: {}, fc: {}};
  // A vector layer arrives column by column with one geometry per row (data/<layer>.js); the map needs features.
  function collection(name) {
    if (store.fc[name]) return store.fc[name];
    const d = DATA[name];
    if (!d) return (store.fc[name] = {type: "FeatureCollection", features: []});
    if (d.type === "FeatureCollection") return (store.fc[name] = d);
    const n = d.geometry.length, feats = new Array(n), cols = d.columns, vals = d.values;
    for (let i = 0; i < n; i++) {
      const p = {};
      for (let j = 0; j < cols.length; j++) p[cols[j]] = vals[j][i];
      feats[i] = {type: "Feature", geometry: d.geometry[i], properties: p};
    }
    return (store.fc[name] = {type: "FeatureCollection", features: feats});
  }
  async function rowsOf(layer) {
    if (store.rows[layer]) return store.rows[layer];
    const L = SITE.layers[layer];
    if (!L) return [];
    if (L.kind === "pmtiles") {
      await loadScript(`data/${layer}.rows.js`);
      const d = DATA[`${layer}_rows`], n = d.values.length ? d.values[0].length : 0, rows = new Array(n);
      for (let i = 0; i < n; i++) { const r = {}; for (let j = 0; j < d.columns.length; j++) r[d.columns[j]] = d.values[j][i]; rows[i] = r; }
      store.rows[layer] = rows;
    } else store.rows[layer] = collection(layer).features.map((f) => f.properties);
    return store.rows[layer];
  }
  function indexOf(layer) {
    if (!store.index[layer]) {
      const k = keyOf(layer), m = new Map();
      (store.rows[layer] || []).forEach((r, i) => m.set(String(r[k]), i));
      store.index[layer] = m;
    }
    return store.index[layer];
  }
  let linksP = null;
  function links() {
    if (!SITE.layers[PARCELS]) return Promise.resolve(null);
    if (!linksP) linksP = loadScript(`data/${PARCELS}.links.js`).then(() => DATA[`${PARCELS}_links`]).catch(() => null);
    return linksP;
  }
  // The sorted values of a column among the layer's profiled parcels (or its units that are not suppressed).
  function sortedOf(layer, field) {
    const k = `${layer}|${field}`;
    if (!store.sorted[k]) {
      const rows = store.rows[layer] || [];
      store.sorted[k] = W.sortedNumbers(rows.filter((r) => (layer === PARCELS ? W.asBool(r.scored) !== false : !isSuppressed(layer, r)))
        .map((r) => r[field]));
    }
    return store.sorted[k];
  }
  const valuesOf = (layer, field) => (store.rows[layer] || []).filter((r) => (layer === PARCELS ? W.asBool(r.scored) !== false : !isSuppressed(layer, r))).map((r) => r[field]);
  async function membersOf(unitLayer) {
    if (store.members[unitLayer]) return store.members[unitLayer];
    const lk = await links(), m = new Map();
    ((lk && lk.units && lk.units[unitLayer]) || []).forEach((key, i) => { if (key === null) return; if (!m.has(key)) m.set(key, []); m.get(key).push(i); });
    store.members[unitLayer] = m;
    return m;
  }
  function geomBbox(geom) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const walk = (c) => { if (typeof c[0] === "number") { x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]); } else for (const cc of c) walk(cc); };
    if (geom && geom.coordinates) walk(geom.coordinates);
    return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
  }
  async function bboxesOf(layer) {
    if (store.bbox[layer]) return store.bbox[layer];
    if (layer === PARCELS) { const lk = await links(); if (lk && lk.bbox) return (store.bbox[layer] = lk.bbox); }
    return (store.bbox[layer] = collection(layer).features.map((f) => geomBbox(f.geometry)));
  }
  const unionBox = (boxes) => {
    const ok = boxes.filter(Boolean);
    if (!ok.length) return null;
    return [Math.min(...ok.map((b) => b[0])), Math.min(...ok.map((b) => b[1])), Math.max(...ok.map((b) => b[2])), Math.max(...ok.map((b) => b[3]))];
  };
  function padBox(b, minMeters, factor) {
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, k = 111320 * Math.cos(cy * Math.PI / 180);
    const half = Math.max(minMeters, factor * Math.max((b[2] - b[0]) * k, (b[3] - b[1]) * 111320) / 2);
    return [cx - half / k, cy - half / 111320, cx + half / k, cy + half / 111320];
  }

  // ---------------------------------------------------------------- left panel
  let current = SITE.default_layer || LAYERS[0];
  let field = "";
  let selected = null;  // {layer, row}
  const choices = (layer) => (SITE.layers[layer] ? SITE.layers[layer].numeric.filter((f) => !f.endsWith("_pctile")) : []);
  const defaultField = (layer) => SITE.layers[layer].default_field || choices(layer)[0] || "";
  const seg = $("layers");
  for (const name of LAYERS) {
    const b = el("button", {type: "button", "data-layer": name, "aria-pressed": String(name === current)}, SITE.layers[name].label);
    b.addEventListener("click", () => switchLayer(name, true));
    seg.appendChild(b);
  }
  function switchLayer(name, fit) {
    if (name === current) return;
    current = name; field = defaultField(name); clearSelected(); fillFields(); render(fit);
  }
  const fieldSel = $("field");
  function fillFields() {
    fieldSel.replaceChildren();
    const byTheme = new Map();
    for (const f of choices(current)) {
      const t = (docOf(current, f) || {}).theme || "Other Layers";
      if (!byTheme.has(t)) byTheme.set(t, []);
      byTheme.get(t).push(f);
    }
    for (const t of [...SITE.themes, ...byTheme.keys()]) {
      if (!byTheme.has(t)) continue;
      const g = el("optgroup", {label: t});
      for (const f of byTheme.get(t)) g.appendChild(el("option", {value: f}, labelOf(current, f)));
      fieldSel.appendChild(g);
      byTheme.delete(t);
    }
    if (!field || !choices(current).includes(field)) field = defaultField(current);
    fieldSel.value = field;
    for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.layer === current));
  }
  fieldSel.addEventListener("change", () => { field = fieldSel.value; render(false); });
  const classLabel = (k, units) => (k.lo === k.hi ? W.withUnit(k.lo, units) : `${W.withUnit(k.lo, units)} – ${W.withUnit(k.hi, units)}`);
  /* The legend panel on the map (1.1.0): the measure and its units, one swatch per class with its range and count,
     No Value and, for clusters, Suppressed. It follows Color By and the palette. */
  function legendRows(layer, f, opts) {
    const L = SITE.layers[layer], d = docOf(layer, f) || {}, c = (L.classes || {})[f], out = [];
    if (c) c.classes.forEach((k, i) => out.push({color: rampColor(c.colors[i]), label: classLabel(k, d.units), n: k.n}));
    if (opts && opts.openSpace) out.push({color: css("--open"), label: "No structure (open space)", n: null});
    out.push({color: css("--null"), label: "No Value", n: null});
    if (L.summary && minN > 0) out.push({supp: true, label: "Suppressed", n: null});
    const note = c && c.classes.length === 1 ? (c.note === "barely_varies" ? "One class: the values barely vary."
      : `One class: every ${ONE[layer].toLowerCase()} with a value has the same value.`) : "";
    return {title: d.label || f, units: W.unitWord(d.units), rows: out, note};
  }
  function swatch(color, supp) {
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 16 11"); svg.setAttribute("width", "16"); svg.setAttribute("height", "11");
    svg.setAttribute("class", "sw"); svg.setAttribute("aria-hidden", "true");
    const r = document.createElementNS(ns, "rect");
    r.setAttribute("x", "0.5"); r.setAttribute("y", "0.5"); r.setAttribute("width", "15"); r.setAttribute("height", "10");
    r.setAttribute("rx", "2"); r.setAttribute("fill", supp ? css("--supp") : color); r.setAttribute("stroke", "rgba(21,25,26,0.35)");
    if (supp) r.setAttribute("stroke-dasharray", "2 1.5");
    svg.append(r);
    return svg;
  }
  function legendBox(spec) {
    const box = el("div", {class: "legend"});
    box.append(el("div", {class: "title"}, spec.title, spec.units ? el("span", {class: "u"}, ` (${spec.units})`) : null));
    for (const r of spec.rows) box.append(el("div", {class: "row"}, swatch(r.color, r.supp), el("span", {class: "grow"}, r.label),
      r.n === null || r.n === undefined ? null : el("span", {class: "n"}, r.n.toLocaleString("en-US"))));
    if (spec.note) box.append(el("div", {class: "note"}, spec.note));
    return box;
  }
  function renderLegend() {
    const d = docOf(current, field) || {};
    $("field-info").dataset.tip = d.description || "";
    $("field-info").setAttribute("aria-label", d.description || "About this measure");
    const spec = legendRows(current, field);
    const panel = $("legend");
    panel.replaceChildren(legendBox(spec));
    if (current !== PARCELS && minN > 0) panel.firstChild.append(el("div", {class: "note"}, `Suppressed: fewer than ${minN} profiled parcels; statistics withheld.`));
  }
  const palSel = $("palette");
  for (const [k, v] of Object.entries(PALETTES)) palSel.append(el("option", {value: k}, v.label));
  palSel.value = palette;
  palSel.addEventListener("change", () => {
    palette = palSel.value;
    try { window.localStorage.setItem("wpp.palette", palette); } catch (e) { /* storage blocked */ }
    render(false);
  });
  $("foot").textContent = `Wildfire Parcel Profile ${SITE.plugin_version || ""}${runDate ? ` · ${runDate}` : ""}${SITE.mock ? " · synthetic values" : ""}`;
  if (!SITE.layers[PARCELS]) {
    $("find-blk").hidden = true;
    $("packet").disabled = true;
    $("packet").dataset.tip = SITE.public_mode ? "Public site: no parcel-level data." : "This run has no parcel layer.";
  }

  // ---------------------------------------------------------------- map
  /* Basemap: OpenFreeMap's positron style (a style URL). The data layers go below its first label layer. If the
     style cannot load (blocked host, offline, a slow server), the map switches to a plain light background, quietly. */
  const bm = SITE.basemap || {};
  const STYLE_TIMEOUT_MS = 8000;
  const plainStyle = () => ({version: 8, sources: {}, layers: [{id: "bg", type: "background", paint: {"background-color": css("--bg")}}]});
  const firstStyle = () => bm.style || plainStyle();
  // Calls ready(remote) once the map has a style: the basemap's (remote = true) or the plain fallback.
  function withBasemap(m, ready) {
    let done = false, t = null;
    const finish = (remote) => { if (done) return; done = true; clearTimeout(t); ready(remote); };
    const fallback = () => {
      if (done) return;
      done = true; clearTimeout(t);
      m.once("style.load", () => ready(false));
      m.setStyle(plainStyle());
    };
    if (!bm.style) { m.once("style.load", () => finish(false)); return; }
    t = setTimeout(fallback, STYLE_TIMEOUT_MS);
    m.once("style.load", () => finish(true));
    // The style itself failed (not a sprite, glyph or tile: those leave the basemap without them, quietly).
    const styleFailed = (e) => { const u = e && e.error && e.error.url; return !u || String(u).split("?")[0] === bm.style; };
    m.on("error", (e) => { if (!done && styleFailed(e)) fallback(); });
  }
  // The first label layer of the basemap: data layers are inserted below it (undefined = on top).
  const labelLayer = (m) => ((m.getStyle() || {}).layers || []).find((l) => l.type === "symbol" && !/^s-|^(parcel_profile|cluster_summary)-/.test(l.id));
  let protocolReady = false;
  function ensureProtocol() {
    if (protocolReady || !HAS_MAP || typeof window.pmtiles === "undefined") return;
    const p = new pmtiles.Protocol(); maplibregl.addProtocol("pmtiles", p.tile); protocolReady = true;
  }
  const tilesUrl = (name) => `pmtiles://${new URL(`data/${name}.pmtiles`, window.location.href).href}`;
  function sourceFor(name) {
    const L = SITE.layers[name], key = L.key;
    return L.kind === "pmtiles"
      ? {type: "vector", url: tilesUrl(name), promoteId: key ? {[name]: key} : undefined}
      : {type: "geojson", data: collection(name), promoteId: key || undefined};
  }
  // Only our own data sources report errors; the basemap's (style, tiles, glyphs, sprites) fall back quietly.
  const ownSource = (id) => typeof id === "string" && (LAYERS.includes(id) || id.startsWith("s-"));
  const quietError = (e) => { if (e && ownSource(e.sourceId)) console.error(e.error || e); };
  let map = null, basemapLoaded = false, styleReady = false;
  if (HAS_MAP) {
    ensureProtocol();
    map = new maplibregl.Map({container: "map", style: firstStyle(), attributionControl: false, scrollZoom: true, maxZoom: 19, fadeDuration: 0});
    map.on("error", quietError);
    map.addControl(new maplibregl.NavigationControl({showCompass: false}), "top-right");
    // 1.2.0: the scale bar sits bottom right, stacked above the attribution; the legend has the bottom-left corner.
    map.addControl(new maplibregl.ScaleControl({unit: "metric"}), "bottom-right");
  } else {
    $("map").append(el("div", {class: "nomap"}, "The map library could not load. Reports, search and exports still work."));
  }
  function fitData(animate) {
    const b = SITE.bounds;
    if (!b || !map) return;
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {padding: window.innerWidth > 760 ? 40 : 16, maxZoom: 16, duration: animate ? 300 : 0});
  }
  fitData(false);
  function colorExpr(layer, f, openSpace) {
    const L = SITE.layers[layer], c = (L.classes || {})[f];
    let paint = css("--null");
    if (c && c.classes.length) {
      const cols = c.colors.map((i) => rampColor(i));
      const value = ["to-number", ["get", f]];
      const steps = c.breaks.length ? ["step", value, cols[0], ...c.breaks.flatMap((b, i) => [b, cols[i + 1]])] : cols[0];
      paint = ["case", ["==", ["get", f], null], css("--null"), steps];
    }
    if (L.summary && minN > 0) paint = ["case", ["<", ["coalesce", ["get", "n_profiled"], 0], minN], css("--supp"), paint];
    // Open space (no structure) as a light neutral, so built parcels dominate (the overview map).
    if (openSpace && layer === PARCELS && docOf(PARCELS, "bldg_present")) {
      paint = ["case", ["==", ["to-string", ["get", "bldg_present"]], "false"], css("--open"), paint];
    }
    return paint;
  }
  function ensureLayer(name) {
    if (!map || map.getSource(name)) return;
    const L = SITE.layers[name];
    map.addSource(name, sourceFor(name));
    const extra = L.kind === "pmtiles" ? {"source-layer": name} : {};
    const below = (labelLayer(map) || {}).id;  // under the basemap's labels
    map.addLayer({id: `${name}-fill`, type: "fill", source: name, ...extra, paint: {"fill-opacity": 0.75, "fill-color": css("--null")}}, below);
    map.addLayer({id: `${name}-line`, type: "line", source: name, ...extra,
                  paint: {"line-color": css("--outline"), "line-width": name === PARCELS ? 0.5 : 0.8}}, below);
    if (L.summary && minN > 0) {
      map.addLayer({id: `${name}-supp`, type: "line", source: name, ...extra, filter: ["<", ["coalesce", ["get", "n_profiled"], 0], minN],
                    paint: {"line-color": "#8c8a84", "line-width": 1, "line-dasharray": [2, 2]}}, below);
    }
    map.addLayer({id: `${name}-sel`, type: "line", source: name, ...extra,
                  paint: {"line-color": css("--select"), "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 2.8, 0]}}, below);
    map.on("mouseenter", `${name}-fill`, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", `${name}-fill`, () => { map.getCanvas().style.cursor = ""; hideTip(); });
    map.on("mousemove", `${name}-fill`, (e) => {
      if (name !== current || !e.features || !e.features.length) return;
      const p = e.features[0].properties, k = keyOf(name), d = docOf(name, field) || {};
      const v = isSuppressed(name, p) ? "suppressed" : W.withUnit(p[field], d.units);
      showTipAt(e.originalEvent.clientX, e.originalEvent.clientY, `${ONE[name]} ${p[k] !== undefined ? p[k] : ""}\n${d.label || field}: ${v}`);
    });
  }
  function render(fit) {
    renderLegend();
    if (!map || !current || !styleReady) return;  // isStyleLoaded() also waits for the basemap's sources
    ensureLayer(current);
    for (const name of LAYERS) {
      for (const s of ["fill", "line", "supp", "sel"]) {
        if (map.getLayer(`${name}-${s}`)) map.setLayoutProperty(`${name}-${s}`, "visibility", name === current ? "visible" : "none");
      }
    }
    if (field) map.setPaintProperty(`${current}-fill`, "fill-color", colorExpr(current, field));
    if (fit) fitData(true);
  }
  function setSelectedState(on) {
    if (!map || !selected || !map.getSource(selected.layer)) return;
    const L = SITE.layers[selected.layer], id = selected.row[L.key];
    try { map.setFeatureState({source: selected.layer, sourceLayer: L.kind === "pmtiles" ? selected.layer : undefined, id}, {selected: on}); } catch (e) { /* not loaded */ }
  }
  function clearSelected() { setSelectedState(false); selected = null; $("dl-feature").disabled = true; }
  function select(layer, row) { clearSelected(); selected = {layer, row}; setSelectedState(true); $("dl-feature").disabled = false; }
  if (map) {
    map.on("click", (e) => {
      const hit = map.getLayer(`${current}-fill`) ? map.queryRenderedFeatures(e.point, {layers: [`${current}-fill`]}) : [];
      if (!hit.length) { clearSelected(); return; }
      openFeature(current, hit[0].properties[keyOf(current)]);
    });
    withBasemap(map, (remote) => {
      basemapLoaded = remote; styleReady = true;
      map.addControl(new maplibregl.AttributionControl(remote ? {compact: true, customAttribution: bm.attribution_html} : {compact: true}), "bottom-right");
      render(false); fitData(false);
    });
  }

  // ---------------------------------------------------------------- find a parcel
  const findIn = $("find"), finds = $("finds");
  async function runFind() {
    const q = findIn.value.trim().toLowerCase();
    finds.replaceChildren();
    if (!q) return;
    const rows = await rowsOf(PARCELS);
    const hits = [];
    for (let i = 0; i < rows.length && hits.length < 8; i++) if (String(rows[i].parcel_id).toLowerCase().startsWith(q)) hits.push(i);
    for (let i = 0; i < rows.length && hits.length < 8; i++) {
      const s = String(rows[i].parcel_id).toLowerCase();
      if (!s.startsWith(q) && s.includes(q)) hits.push(i);
    }
    if (!hits.length) { finds.append(el("div", {class: "none"}, "No parcel with this ID.")); return; }
    for (const i of hits) {
      const b = el("button", {type: "button"}, String(rows[i].parcel_id));
      b.addEventListener("click", () => goParcel(i));
      finds.append(b);
    }
  }
  findIn.addEventListener("input", () => { runFind(); });
  findIn.addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return;
    const rows = await rowsOf(PARCELS), q = findIn.value.trim();
    const i = indexOf(PARCELS).get(q);
    if (i !== undefined) goParcel(i); else if (finds.firstChild && finds.firstChild.tagName === "BUTTON") finds.firstChild.click();
  });
  async function goParcel(i) {
    if (current !== PARCELS) switchLayer(PARCELS, false);
    const boxes = await bboxesOf(PARCELS), b = boxes[i];
    if (map && b) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {padding: 80, maxZoom: 18, duration: 0});
    parcelReport(i);
  }
  async function openFeature(layer, key) {
    const rows = await rowsOf(layer), i = indexOf(layer).get(String(key));
    if (i === undefined) return;
    if (layer === PARCELS) parcelReport(i); else unitReport(layer, String(key));
  }

  // ---------------------------------------------------------------- export (CSV, in the browser)
  function save(href, name) { const a = el("a", {href, download: name}); document.body.appendChild(a); a.click(); a.remove(); }
  function downloadCsv(rows, layer, what) {
    const cols = SITE.layers[layer].fields.map((d) => d.name);
    const url = URL.createObjectURL(new Blob(["﻿" + W.csv(rows, cols)], {type: "text/csv;charset=utf-8"}));
    save(url, `${SITE.run_id}_${layer}_${what}.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const menu = $("export-menu"), btn = $("export");
  function toggleMenu(open) { menu.hidden = !open; btn.setAttribute("aria-expanded", String(open)); }
  btn.addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(menu.hidden); });
  document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) toggleMenu(false); });
  $("dl-layer").addEventListener("click", async () => { toggleMenu(false); downloadCsv(await rowsOf(current), current, "layer"); });
  $("dl-view").addEventListener("click", async () => {
    toggleMenu(false);
    const rows = await rowsOf(current), boxes = await bboxesOf(current);
    let keep = rows;
    if (map) {
      const b = map.getBounds(), w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
      keep = rows.filter((r, i) => { const x = boxes[i]; return x && x[2] >= w && x[0] <= e && x[3] >= s && x[1] <= n; });
    }
    downloadCsv(keep, current, "in_view");
  });
  $("dl-feature").addEventListener("click", () => { toggleMenu(false); if (selected) downloadCsv([selected.row], selected.layer, "feature"); });

  // ---------------------------------------------------------------- report maps (static images)
  /* One hidden map renders every report map in turn and hands back an image, so a packet of 50 parcels needs one
     WebGL context and the maps print exactly as they show. */
  let snap = null, snapQueue = Promise.resolve();
  const NONE = ["boolean", false];  // a filter that matches nothing
  const SNAP_W = 720, SNAP_H = 420;
  function snapMap() {
    if (snap) return snap.ready;
    ensureProtocol();
    const m = new maplibregl.Map({container: "snap", style: firstStyle(), interactive: false, attributionControl: false,
                                  preserveDrawingBuffer: true, fadeDuration: 0, pixelRatio: 2});
    snap = {map: m, remote: false, ready: new Promise((resolve) => withBasemap(m, async (remote) => {
      snap.remote = remote;
      try { await setupSnap(m); } catch (e) { console.warn("report maps: setup", e); }
      resolve(m);
    }))};
    return snap.ready;
  }
  async function setupSnap(m) {
    const below = (labelLayer(m) || {}).id, add = (layer) => m.addLayer(layer, below);  // under the basemap's labels
    for (const name of UNIT_LAYERS) {
      m.addSource(`s-${name}`, sourceFor(name));
      add({id: `s-${name}-fill`, type: "fill", source: `s-${name}`, paint: {"fill-color": css("--q2"), "fill-opacity": 0}});
      add({id: `s-${name}-line`, type: "line", source: `s-${name}`, paint: {"line-color": "#6b7280", "line-width": 0.8}});
    }
    if (SITE.layers[PARCELS]) {
      const extra = SITE.layers[PARCELS].kind === "pmtiles" ? {"source-layer": PARCELS} : {};
      m.addSource("s-parcels", sourceFor(PARCELS));
      add({id: "s-parcels-fill", type: "fill", source: "s-parcels", ...extra, paint: {"fill-color": "#ffffff", "fill-opacity": 0}});
      add({id: "s-parcels-line", type: "line", source: "s-parcels", ...extra, paint: {"line-color": "#8c9196", "line-width": 0.7}});
      if (SITE.footprints) {
        if (SITE.footprints === "pmtiles") m.addSource("s-fp", {type: "vector", url: tilesUrl("footprints")});
        else { await loadScript("data/footprints.js").catch(() => null); m.addSource("s-fp", {type: "geojson", data: DATA.footprints || {type: "FeatureCollection", features: []}}); }
        add({id: "s-fp", type: "fill", source: "s-fp", ...(SITE.footprints === "pmtiles" ? {"source-layer": "footprints"} : {}),
                    paint: {"fill-color": "#5b6168", "fill-opacity": 0.75}});
      }
      add({id: "s-parcels-hit", type: "fill", source: "s-parcels", ...extra, filter: NONE, paint: {"fill-color": css("--accent"), "fill-opacity": 0.16}});
      add({id: "s-parcels-focus", type: "line", source: "s-parcels", ...extra, filter: NONE, paint: {"line-color": css("--accent"), "line-width": 2.6}});
    }
    for (const name of UNIT_LAYERS) {
      add({id: `s-${name}-focus`, type: "line", source: `s-${name}`, filter: NONE, paint: {"line-color": "#15191a", "line-width": 2.4}});
    }
  }
  const idle = (m, ms) => new Promise((resolve) => {
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(() => { m.once("idle", fin); m.triggerRepaint(); });
    setTimeout(fin, ms);
  });
  /* spec: {bounds, parcel (id to outline), parcels (ids to tint), unit: {layer, key}, color: {layer, field},
     showUnits: [layers]} → {src, scale: {pct, label}} or null. */
  function snapshot(spec) {
    const job = snapQueue.then(async () => {
      if (!HAS_MAP || !spec.bounds) return null;
      const m = await snapMap();
      const has = (id) => m.getLayer(id);
      const vis = (id, on) => { if (has(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none"); };
      for (const name of UNIT_LAYERS) {
        const show = (spec.showUnits || []).includes(name) || (spec.unit && spec.unit.layer === name) || (spec.color && spec.color.layer === name);
        vis(`s-${name}-fill`, show); vis(`s-${name}-line`, show);
        m.setPaintProperty(`s-${name}-fill`, "fill-opacity", spec.color && spec.color.layer === name ? 0.75 : 0);
        if (spec.color && spec.color.layer === name) m.setPaintProperty(`s-${name}-fill`, "fill-color", colorExpr(name, spec.color.field));
        m.setPaintProperty(`s-${name}-line`, "line-width", spec.unitLine || 0.8);
        const k = keyOf(name);
        m.setFilter(`s-${name}-focus`, spec.unit && spec.unit.layer === name ? ["==", ["to-string", ["get", k]], String(spec.unit.key)] : NONE);
      }
      if (has("s-parcels-line")) {
        const coloring = spec.color && spec.color.layer === PARCELS;
        vis("s-parcels-line", spec.showParcels !== false); vis("s-parcels-fill", coloring);
        vis("s-fp", spec.footprints !== false);
        m.setPaintProperty("s-parcels-fill", "fill-opacity", coloring ? 0.78 : 0);
        if (coloring) m.setPaintProperty("s-parcels-fill", "fill-color", colorExpr(PARCELS, spec.color.field, spec.color.openSpace));
        const ids = spec.parcels && spec.parcels.length ? spec.parcels.map(String) : null;
        m.setFilter("s-parcels-hit", ids ? ["in", ["to-string", ["get", "parcel_id"]], ["literal", ids]] : NONE);
        m.setFilter("s-parcels-focus", spec.parcel !== undefined ? ["==", ["to-string", ["get", "parcel_id"]], String(spec.parcel)]
          : ids ? ["in", ["to-string", ["get", "parcel_id"]], ["literal", ids]] : NONE);
        m.setPaintProperty("s-parcels-focus", "line-width", spec.parcel !== undefined ? 2.8 : 1.2);
      }
      const b = spec.bounds;
      m.fitBounds([[b[0], b[1]], [b[2], b[3]]], {padding: 24, duration: 0, maxZoom: spec.maxZoom || 18.5});
      await idle(m, 8000);
      let src;
      try { src = m.getCanvas().toDataURL("image/jpeg", 0.88); } catch (e) { return null; }
      const c = m.getCenter(), mpp = 40075016.686 * Math.cos(c.lat * Math.PI / 180) / (512 * Math.pow(2, m.getZoom()));
      const sb = W.scaleBar(mpp, SNAP_W * 0.22);
      // Numbered markers (the overview's top neighborhoods), placed over the image in percent of its size.
      const markers = (spec.markers || []).map((mk) => { const pt = m.project([mk.lng, mk.lat]); return {label: mk.label, x: 100 * pt.x / SNAP_W, y: 100 * pt.y / SNAP_H}; })
        .filter((mk) => mk.x >= 0 && mk.x <= 100 && mk.y >= 0 && mk.y <= 100);
      return {src, scale: {pct: 100 * sb.px / SNAP_W, label: sb.label}, markers};
    });
    snapQueue = job.catch(() => null);
    return job;
  }

  // ---------------------------------------------------------------- documents
  const doc = {pending: [], title: "", token: 0};
  const sheets = $("sheets");
  function setStatus() {
    const n = doc.pending.length;
    $("doc-status").textContent = n ? `Rendering ${n} map${n === 1 ? "" : "s"}…` : "";
  }
  // The modal (1.0.1): a fixed overlay; the page behind it is locked (html.doc-open) and inert, and the report
  // scrolls inside #sheets. Its native scrollbar is hidden; a thin thumb over the page's right margin shows the
  // position and can be dragged. Wheel, trackpad and keyboard scrolling are the browser's own on #sheets.
  const docEl = $("doc"), rail = $("doc-rail"), thumb = $("doc-thumb"), app = document.querySelector(".app");
  let lastFocus = null, railIdle = 0;
  const isOpen = () => docEl.classList.contains("open");
  function syncRail() {
    const sh = sheets.scrollHeight, ch = sheets.clientHeight, range = sh - ch;
    rail.hidden = !isOpen() || range <= 1;
    if (rail.hidden) return;
    const track = rail.clientHeight, h = Math.max(32, Math.round(track * ch / sh));
    thumb.style.height = `${h}px`;
    thumb.style.top = `${Math.round((track - h) * Math.min(1, Math.max(0, sheets.scrollTop / range)))}px`;
  }
  sheets.addEventListener("scroll", () => {
    syncRail();
    rail.classList.add("active"); clearTimeout(railIdle);
    railIdle = setTimeout(() => rail.classList.remove("active"), 700);
  }, {passive: true});
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(syncRail).observe(sheets);
  new MutationObserver(syncRail).observe(sheets, {childList: true, subtree: true});
  sheets.addEventListener("load", syncRail, true);  // images (report maps) change the height
  window.addEventListener("resize", syncRail);
  rail.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const range = sheets.scrollHeight - sheets.clientHeight, free = rail.clientHeight - thumb.offsetHeight;
    if (e.target !== thumb) {  // a click on the track pages toward it
      const up = e.clientY < thumb.getBoundingClientRect().top;
      sheets.scrollBy({top: (up ? -1 : 1) * sheets.clientHeight * 0.9});
      return;
    }
    const y0 = e.clientY, top0 = sheets.scrollTop;
    rail.setPointerCapture(e.pointerId); rail.classList.add("drag");
    const move = (ev) => { if (free > 0) sheets.scrollTop = top0 + (ev.clientY - y0) * range / free; };
    const up = () => { rail.classList.remove("drag"); rail.removeEventListener("pointermove", move); };
    rail.addEventListener("pointermove", move);
    rail.addEventListener("pointerup", up, {once: true});
    rail.addEventListener("pointercancel", up, {once: true});
  });
  function openDoc(title) {
    doc.token += 1; doc.pending = []; doc.title = title; doc.cited = new Set();  // 1.2.2: the sources this document cites
    if (!isOpen()) {
      lastFocus = document.activeElement;
      document.documentElement.classList.add("doc-open");
      if (app) app.inert = true;
      docEl.classList.add("open");
    }
    sheets.replaceChildren();
    $("doc-title").textContent = title;
    sheets.scrollTop = 0;
    sheets.focus({preventScroll: true});
    hideTip();
    setStatus();
    syncRail();
    return doc.token;
  }
  function closeDoc() {
    docEl.classList.remove("open"); sheets.replaceChildren(); doc.token += 1; doc.pending = []; syncRail();
    document.documentElement.classList.remove("doc-open");
    if (app) app.inert = false;
    clearSelected();
    if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === "function") lastFocus.focus({preventScroll: true});
    lastFocus = null;
  }
  $("doc-close").addEventListener("click", closeDoc);
  $("doc-pdf").addEventListener("click", async () => {
    await Promise.all(doc.pending.map((p) => p.catch(() => null)));
    const before = document.title;
    document.title = `${doc.title} — Wildfire Parcel Profile`;
    window.print();
    setTimeout(() => { document.title = before; }, 500);
  });
  // Keys scroll the report also while focus is on the title bar (inside #sheets the browser scrolls it itself).
  const SCROLL_KEYS = {PageDown: 0.9, PageUp: -0.9, ArrowDown: 40, ArrowUp: -40, Home: -Infinity, End: Infinity};
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!menu.hidden) toggleMenu(false); else if (isOpen()) closeDoc(); else clearSelected();
      return;
    }
    if (!isOpen() || !(e.key in SCROLL_KEYS) || e.altKey || e.ctrlKey || e.metaKey || sheets.contains(e.target)) return;
    if (e.target.closest && e.target.closest("input, select, textarea, [contenteditable]")) return;
    const k = SCROLL_KEYS[e.key];
    e.preventDefault();
    if (!Number.isFinite(k)) sheets.scrollTop = k > 0 ? sheets.scrollHeight : 0;
    else sheets.scrollBy({top: Math.abs(k) < 1 ? k * sheets.clientHeight : k});
  });
  const page = (cls) => { const p = el("section", {class: `page${cls ? ` ${cls}` : ""}`}); sheets.append(p); return p; };
  function track(p) {
    doc.pending.push(p); setStatus();
    p.finally(() => { doc.pending = doc.pending.filter((x) => x !== p); setStatus(); });
    return p;
  }
  function mapFigure(spec, caption, alt, size) {
    const ph = el("div", {class: "ph"}, HAS_MAP ? "Rendering map…" : "Map unavailable: the map library did not load.");
    const fig = el("figure", {class: `locator${size ? ` ${size}` : ""}`}, ph);
    if (caption) fig.append(el("figcaption", {}, caption));
    if (HAS_MAP && spec.bounds) {
      track(snapshot(spec).then((r) => {
        if (!r) { ph.textContent = "Map unavailable."; return; }
        const img = el("img", {src: r.src, alt: alt || "Map", width: String(SNAP_W), height: String(SNAP_H)});
        const bar = el("i");
        const sc = el("div", {class: "scale"}, r.scale.label, bar);
        sc.style.width = `calc(${r.scale.pct}% + 12px)`;
        const marks = (r.markers || []).map((mk) => { const s = el("span", {class: "mk"}, mk.label); s.style.left = `${mk.x}%`; s.style.top = `${mk.y}%`; return s; });
        ph.replaceWith(el("div", {class: "mapimg"}, img, ...marks, sc, snap && snap.remote ? el("div", {class: "attr"}, bm.attribution || "") : null));
      }).catch(() => { ph.textContent = "Map unavailable."; }));
    } else if (HAS_MAP) ph.textContent = "No map extent.";
    return fig;
  }
  const kicker = (text) => el("div", {class: "kicker"}, text, SITE.mock ? el("span", {class: "tag"}, "Synthetic values (mock mode)") : null);
  function facts(items) {
    const box = el("div", {class: "facts"});
    for (const [k, v] of items) box.append(el("div", {class: "fact"}, el("div", {class: "v"}, v), el("div", {class: "k"}, k)));
    return box;
  }
  function table(head, rows, numCols) {
    const t = el("table", {class: "t"}), tr = el("tr");
    head.forEach((h, i) => tr.append(el("th", {class: (numCols || []).includes(i) ? "num" : null}, h)));
    t.append(el("thead", {}, tr));
    const body = el("tbody");
    for (const r of rows) {
      const row = el("tr");
      r.forEach((c, i) => {
        const td = el("td", {class: (numCols || []).includes(i) ? "num" : null});
        const show = (v) => (v instanceof Node ? v : W.isMissing(v) ? "—" : String(v));
        if (c && c.cls) { td.className = `${td.className} ${c.cls}`.trim(); td.append(c.node !== undefined ? c.node : show(c.text)); } else td.append(show(c));
        row.append(td);
      });
      body.append(row);
    }
    t.append(body);
    return t;
  }
  function statusChip(v) {
    const s = W.conditionStatus(v);
    return el("span", {class: `status ${s === "Present" ? "present" : s === "Not present" ? "absent" : "na"}`}, s);
  }
  /* Who each document is for and what it answers: one line under its title (1.2.0). */
  const AUDIENCE = {
    overview: "For fire officials and planners: where measured wildfire-relevant conditions concentrate in this area, beyond the official hazard zone.",
    packet: "For fire prevention inspectors: which homes to visit first, and why each one.",
    parcel: "For the property owner: the measured conditions at this property and what official standards say about them.",
  };
  function audience(kind) {
    return el("p", {class: "audience"}, AUDIENCE[kind]);
  }
  function compareText(layer, name, v, noun) {
    const d = docOf(layer, name) || {};
    if (d.type === "boolean") return W.boolWords(valuesOf(layer, name), W.asBool(v), noun);
    if (d.type === "string") return W.shareWords(valuesOf(layer, name), v, noun);
    return W.comparePhrase(W.compare(sortedOf(layer, name), v), {noun});
  }
  const valueText = (d, v) => (d && d.type === "boolean" ? (W.asBool(v) === null ? "—" : W.asBool(v) ? "Yes" : "No")
    : d && /_aspect_sw$/.test(d.name || "") && W.isNum(v) ? W.aspectWord(v).replace(/^./, (c) => c.toUpperCase())
    : W.withUnit(v, d && d.units));
  /* The appendix also shows the aspect's number (1.2.0); everywhere else it reads as a direction. */
  const valueFull = (d, v) => (d && /_aspect_sw$/.test(d.name || "") && W.isNum(v) ? `${valueText(d, v)} (${W.fmt(v)})` : valueText(d, v));
  function miniChart(values, lo, hi, marks) {
    const ns = "http://www.w3.org/2000/svg", Wd = 180, H = 34, bins = 16;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${Wd} ${H}`); svg.setAttribute("width", String(Wd)); svg.setAttribute("height", String(H));
    svg.setAttribute("class", "mini"); svg.setAttribute("role", "img");
    if (!(hi > lo)) { hi = lo + 1; }
    const counts = W.histogram(values, lo, hi, bins), max = Math.max(1, ...counts), bw = Wd / bins;
    counts.forEach((c, i) => {
      const h = c ? Math.max(1.5, (H - 6) * c / max) : 0, r = document.createElementNS(ns, "rect");
      r.setAttribute("x", String(i * bw + 0.5)); r.setAttribute("width", String(Math.max(bw - 1, 1)));
      r.setAttribute("y", String(H - 2 - h)); r.setAttribute("height", String(h)); r.setAttribute("fill", "#c9ced3");
      svg.append(r);
    });
    for (const mk of marks || []) {
      if (!W.isNum(mk.v)) continue;
      const x = Math.max(1, Math.min(Wd - 1, Wd * (mk.v - lo) / (hi - lo))), ln = document.createElementNS(ns, "line");
      ln.setAttribute("x1", String(x)); ln.setAttribute("x2", String(x)); ln.setAttribute("y1", "0"); ln.setAttribute("y2", String(H));
      ln.setAttribute("stroke", mk.color || "#15191a"); ln.setAttribute("stroke-width", "2");
      if (mk.dash) ln.setAttribute("stroke-dasharray", "3 2");
      svg.append(ln);
    }
    return svg;
  }
  /* A share bar as inline SVG (1.1.0): browsers drop CSS backgrounds when printing, SVG fills print. */
  function shareBar(v, ref, color, width) {
    const ns = "http://www.w3.org/2000/svg", Wd = width || 120, H = 10, svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${Wd} ${H}`); svg.setAttribute("width", String(Wd)); svg.setAttribute("height", String(H));
    svg.setAttribute("class", "bar"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", W.isNum(v) ? `${Math.round(v * 100)}%` : "no value");
    const rect = (x, w, fill, stroke) => { const r = document.createElementNS(ns, "rect"); r.setAttribute("x", String(x)); r.setAttribute("y", "1");
      r.setAttribute("width", String(Math.max(0, w))); r.setAttribute("height", String(H - 2)); r.setAttribute("rx", "3"); r.setAttribute("fill", fill);
      if (stroke) r.setAttribute("stroke", stroke); svg.append(r); };
    rect(0.5, Wd - 1, "#f5f6f4", "#e2e3df");
    if (W.isNum(v)) rect(0.5, (Wd - 1) * Math.max(0, Math.min(1, v)), color || rampColor(2));
    if (W.isNum(ref)) {
      const x = 0.5 + (Wd - 1) * Math.max(0, Math.min(1, ref)), ln = document.createElementNS(ns, "line");
      ln.setAttribute("x1", String(x)); ln.setAttribute("x2", String(x)); ln.setAttribute("y1", "0"); ln.setAttribute("y2", String(H));
      ln.setAttribute("stroke", "#15191a"); ln.setAttribute("stroke-width", "2"); svg.append(ln);
    }
    return svg;
  }
  const pctText = W.pctTable;  // one rounding rule for shares everywhere (1.1.1)
  /* Data sources (1.1.0): numbered references in one format (service/site/sources.py); pages cite them as [n]. */
  const SOURCES = SITE.sources || [];
  const sourceByKey = Object.fromEntries(SOURCES.map((x) => [x.key, x.n]));
  const LEGACY_SLOT = {elev: "elevation", canopy: "tree_canopy", lc: "land_cover", fuel: "fuel_model", cbh: "canopy_base",
                       cbd: "canopy_density", bp: "burn_probability", flame: "flame_length", fire: "fire_history",
                       treat: "treatments", ign: "ignitions", road: "roads", station: "stations"};
  function sourceOf(col) {
    const d = parcelDoc(col) || {};
    if (d.entry && sourceByKey[d.entry]) return sourceByKey[d.entry];
    if (/^bldg_|^cond_neighbor/.test(col)) return sourceByKey.buildings || null;
    if (col === "year_built" || col === "pre_2008" || col === "land_use") return sourceByKey.parcels || null;
    if (col === "hazard_class") return sourceByKey.hazard_zones || null;
    if (col === "wui_class") return sourceByKey.wui || null;
    const pre = col.split("_")[0];
    return sourceByKey[LEGACY_SLOT[pre]] || null;
  }
  const noteCited = (nums) => { if (doc.cited) for (const n of nums) if (n) doc.cited.add(n); return nums; };
  const cite = (cols) => noteCited([...new Set((cols || []).map(sourceOf).filter(Boolean))].sort((a, b) => a - b));
  const citeText = (nums) => (nums.length ? ` [${nums.join(", ")}]` : "");
  const SRC_N = Object.fromEntries(SOURCES.map((x) => [x.n, x]));
  /* "[2]", linked to the source's URL when it has one (1.2.0). */
  function srcRef(n) {
    const x = SRC_N[n];
    if (!n || !x) return "";
    noteCited([n]);
    return x.url ? el("a", {href: x.url, target: "_blank", rel: "noopener"}, `[${n}]`) : `[${n}]`;
  }
  /* A figure's caption (1.2.1): "Sources: [1–5, 7, 8, 11]", the numbers linked to the Data Sources, from the columns
     the figure shows and the inputs it draws (source keys). */
  function sourceCaption(cols, keys) {
    const nums = noteCited([...new Set([...cite(cols || []), ...(keys || []).map((k) => sourceByKey[k]).filter(Boolean)])].sort((a, b) => a - b));
    if (!nums.length) return null;
    return el("span", {class: "srccap"}, nums.length === 1 ? "Source: " : "Sources: ", el("a", {href: "#data-sources"}, W.sourceRanges(nums)), ".");
  }
  const caption = (text, cols, keys) => el("span", {}, text || "", text ? " " : "", sourceCaption(cols, keys));
  function figure(title, body, cols, keys, note, foot) {
    const f = el("figure", {class: "fig"});
    if (title) f.append(el("div", {class: "fig-title"}, title));
    f.append(body);
    if (foot) f.append(foot);
    f.append(el("figcaption", {}, caption(note, cols, keys)));
    return f;
  }
  /* The numbered sources (1.2.2: with onlyCited, only those this document cites, keeping the overview's numbers). */
  function sourcesList(onlyCited) {
    const ol = el("ol", {class: "refs"});
    const keep = onlyCited && doc.cited && doc.cited.size ? (x) => doc.cited.has(x.n) : () => true;
    for (const x of SOURCES.filter(keep)) {
      const li = el("li", {value: String(x.n)});
      for (const [t, href] of x.parts || [[x.text, null]]) li.append(href ? el("a", {href, target: "_blank", rel: "noopener"}, t) : t);
      if (!x.standard && !x.text.toLowerCase().includes(String(x.title).toLowerCase())) li.append(el("span", {class: "muted"}, ` Used as: ${x.title}.`));
      ol.append(li);
    }
    if (!SOURCES.length) ol.append(el("li", {}, "No input layers recorded."));
    return ol;
  }
  /* The small footer line: run, date, the run label, version (1.2.0: the run label is shown here only). */
  function runLine() {
    return el("p", {class: "summary-line footer"}, [`Run ${SITE.run_id || ""}`, runDate || "", SITE.run_label || "",
      P.reference_date ? `reference date ${P.reference_date}` : "", `Wildfire Parcel Profile ${SITE.plugin_version || ""}`,
      SITE.mock ? "mock mode: every value is synthetic" : ""].filter(Boolean).join(" · "));
  }
  /* The standard each condition's Related Guidance paraphrases: its source number (1.1.1). */
  const STD_OF = Object.fromEntries(SOURCES.filter((x) => x.standard).flatMap((x) => (x.conditions || []).map((c) => [c, x.n])));
  /* Data Coverage (1.1.1): one compact list, once, on the Data Sources page. */
  const COVERAGE = SITE.coverage_notes || [];
  function coverageList(notes) {
    const ul = el("ul", {class: "notes compact"});
    for (const c of notes) ul.append(el("li", {}, c.text));
    return ul;
  }
  function dataSourcesPage(extraNotes, onlyCited) {
    const p = page("sources");
    p.append(kicker("Data Sources"), el("h2", {id: "data-sources"}, "Data Sources"), sourcesList(onlyCited));
    if (COVERAGE.length) p.append(el("h2", {}, "Data Coverage"), coverageList(COVERAGE));
    p.append(el("h2", {}, "Notes"), notesList(extraNotes), runLine());
    return p;
  }
  /* Validation messages without internal names: "Layer 4 (lra): …" becomes the layer's plain title. */
  const ENTRY_TITLE = Object.fromEntries((SITE.entries || []).map((e) => [e.prefix, e.title]));
  const plainMessage = (m) => String(m || "").replace(/\bLayers? (\d+) \(([a-z][a-z0-9_]*)\)/g, (_, i, pre) => ENTRY_TITLE[pre] || "A layer")
    .replace(/\bLayer (\d+)\b/g, "A layer").replace(/\b(are|is) null\b/g, "$1 empty").replace(/\bnull\b/g, "empty");
  function notesList(extra) {
    const ul = el("ul", {class: "notes compact"});
    // 1.2.0: the notes once, briefly.
    for (const t of [...(extra || []),
      "Comparisons describe a position among this run's parcels only, not risk. Conditions check one measured value against a published criterion or a demo threshold; they are not compliance determinations, and their count is not a score.",
      SITE.limitations || ""]) if (t) ul.append(el("li", {}, t));
    for (const w of SITE.warnings || []) if (!(w.code === "COVERAGE" && COVERAGE.length)) ul.append(el("li", {}, plainMessage(w.message)));
    return ul;
  }
  const measuredOf = (c, row) => {
    const reads = (c.reads || []).filter((x) => x in row);
    if (!reads.length) return "—";
    if (reads.length > 1 || (parcelDoc(reads[0]) || {}).type === "string") return W.highestClass(reads.map((x) => row[x])) || "Not in a zone";
    return valueText(parcelDoc(reads[0]), row[reads[0]]);
  };
  /* The measured value in words (1.1.1): a distance between raster cell centers reads "on the parcel's land-cover
     cell" (0) or "in the adjacent 30 m land-cover cell" (one cell), from the condition's templates. */
  const measureSentence = (c, row) => {
    const col = (c.reads || []).find((x) => x in row), v = col ? row[col] : null;
    if ((c.measure_zero || c.measure_adjacent) && W.isNum(v)) {
      const cell = ((SITE.cells || {})[(parcelDoc(col) || {}).entry]) || 30;
      return W.cellDistance(v, cell, {zero: c.measure_zero, adjacent: c.measure_adjacent, text: c.measure || "{value}"});
    }
    return W.fill(c.measure || "{value}", measuredOf(c, row));
  };
  /* A column header with its length unit (1.1.1): "Nearest Structure (Edge to Edge), ft (m)". */
  const COND_COLS = CONDS.flatMap((c) => c.reads || []);
  /* "homes" when the parcels' land use is mapped (the residential filter applies), else "parcels" (1.2.1). */
  const HOMES = ROLES.land_use ? "homes" : "parcels";
  /* This home's position among the area's parcels, per measure (1.2.1): a 0–100 percentile strip with a dot for this
     home and a tick for the median, and the comparison in words ("closer neighbors than 85% of homes here"). Never a
     raw-scale bar. */
  function percentStrip(r, cols, noun) {
    const ns = "http://www.w3.org/2000/svg", box = el("div", {class: "pstrips"});
    for (const c of cols) {
      const d = parcelDoc(c), s = sortedOf(PARCELS, c);
      if (!d || !s.length) continue;
      const v = r[c], pr = W.pctRank(s, v), Wd = 160, H = 22;  // 1.2.2: thicker track, larger dot, legible in print
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", `0 0 ${Wd} ${H}`); svg.setAttribute("width", String(Wd)); svg.setAttribute("height", String(H));
      svg.setAttribute("class", "pstrip"); svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", W.isNum(pr) ? `percentile ${Math.round(pr)}` : "no value");
      const add = (tag, at) => { const e = document.createElementNS(ns, tag); for (const [k, x] of Object.entries(at)) e.setAttribute(k, String(x)); svg.append(e); };
      const X = (q) => 9 + (Wd - 18) * q / 100;
      add("rect", {x: 4, y: 7, width: Wd - 8, height: 8, rx: 4, fill: "#d5d8d3"});
      add("line", {x1: X(50), x2: X(50), y1: 1, y2: 21, stroke: "#5f655f", "stroke-width": 2.5});
      if (W.isNum(pr)) add("circle", {cx: X(pr), cy: 11, r: 7, fill: "#15191a", stroke: "#fff", "stroke-width": 1.5});
      const words = W.isNum(v) ? W.comparePhrase(W.compare(s, v), {...W.compareWords(d), noun}) : "no value";
      box.append(el("div", {class: "ps"}, el("div", {class: "ps-l"}, el("b", {}, d.label), " ", el("span", {class: "muted"}, valueText(d, v))),
        svg, el("div", {class: "ps-w"}, words)));
    }
    return box;
  }
  const STRIP_NOTE = "Dot: this home's position among the area's parcels (0 to 100th percentile); tick: the median.";
  /* The measures a page compares (1.2.0): what the conditions read (nearest structure, year built, distance to a road),
     then the run's key measures. */
  function compareColumns(max) {
    const want = [...(((CONDS.find((c) => c.name === "cond_neighbor_30ft") || {}).reads) || []), ROLES.year,
      ...(((CONDS.find((c) => c.name === "cond_far_from_road") || {}).reads) || []),
      ...(ROLES.key_measures || []).filter((k) => k !== "conditions_present")];
    return want.filter((n, k, a) => n && docOf(PARCELS, n) && a.indexOf(n) === k
      && ["number", "integer"].includes(docOf(PARCELS, n).type)).slice(0, max);
  }
  const headOf = (layer, n, short) => { const d = docOf(layer, n) || {}, l = d.label || labelOf(layer, n);
    return `${short ? l.replace(/ \([^)]*\)$/, "") : l}${d.units === "m" ? ", ft (m)" : ""}`; };

  // ---------------------------------------------------------------- parcel report
  function parcelHeader(p, r, title) {
    p.append(kicker(title));
    p.append(el("h1", {}, `Parcel ${r.parcel_id}`), audience("parcel"));
    const meta = el("div", {class: "meta"});
    for (const c of ROLES.places || []) if (c in r && !W.isMissing(r[c])) meta.append(el("span", {}, `${titleOf(c) || labelOf(PARCELS, c)}: `, el("b", {}, String(r[c]))));
    for (const c of ROLES.hazard || []) if (c in r) meta.append(el("span", {}, `${titleOf(c) || "Hazard class"}: `, el("b", {}, W.isMissing(r[c]) ? "Not in a zone" : String(r[c]))));
    if (ROLES.street && !W.isMissing(r[ROLES.street])) meta.append(el("span", {}, "Nearest street: ", el("b", {}, String(r[ROLES.street]))));
    p.append(meta);
    if (W.asBool(r.scored) === false) p.append(el("div", {class: "notice"}, `Not profiled: ${r.skip_reason === "no_geometry" ? "the parcel has no geometry" : "no point to measure from"}.`));
  }
  /* The criterion a condition is compared with, and the standard's source number (or "demo threshold"). */
  function criterionCell(c) {
    const n = STD_OF[c.name], demo = /^demo threshold/i.test(c.source || "");
    return {cls: "what", node: el("span", {}, c.criterion, demo ? " (demo threshold)" : "", n ? " " : "", srcRef(n))};
  }
  /* Homeowner page 1 (1.2.0): each condition in plain words: present / not present / not checked. 1.2.1: conditions
     that apply to the whole area are listed apart and not counted, as in the packet. */
  function conditionsAtProperty(p, r, uni) {
    p.append(el("h2", {}, "Conditions at Your Property"));
    const shared = new Set((uni || []).map((u) => u.name)), own = CONDS.filter((c) => !shared.has(c.name));
    const present = own.filter((c) => W.asBool(r[c.name]) === true).length;
    const checked = own.filter((c) => W.asBool(r[c.name]) !== null).length;
    p.append(el("p", {class: "summary-line"}, `${present === 0 ? "No conditions" : present === 1 ? "1 condition" : `${present} conditions`} present out of the ${checked} this report could check${own.length > checked ? ` (${own.length - checked} not checked: no data)` : ""}. A count of conditions to review, not a score.`));
    p.append(table(["Condition", "At Your Property", "Measured", "Compared With"], own.map((c) => {
      const st = W.asBool(r[c.name]);
      return [c.label, statusChip(r[c.name]), st === null ? "—" : measureSentence(c, r), criterionCell(c)];
    })));
    p.append(el("p", {class: "figcap"}, sourceCaption(own.flatMap((c) => c.reads || []), ["parcels"])));
    if (shared.size) {
      p.append(el("p", {class: "summary-line shared-line"}, el("b", {}, "Applies to the whole area: "),
        (uni || []).map((u) => `${u.label} (${W.pctTable(u.share)} of parcels)`).join("; "), ". Not counted above."));
    }
  }
  /* What the cited standards cover, one line each (1.2.1), never instructions. */
  function guidanceList(conds) {
    const ul = el("ul", {class: "guidance-list"});
    for (const c of conds) ul.append(el("li", {}, el("b", {}, `${c.label}: `), c.guidance_short || c.guidance, STD_OF[c.name] ? " " : "", srcRef(STD_OF[c.name])));
    return ul;
  }
  function standardsSection(p, conds) {
    const list = conds.filter((c) => c.guidance);
    if (!list.length) return;
    p.append(el("h2", {}, "What the Standards Cover"), guidanceList(list));
  }
  const INTERNAL = new Set(["parcel_id", "scored", "skip_reason", "point_source", "plugin_version", "run_id", "conditions_assessed"]);
  function measurementTables(p, r) {
    const byTheme = new Map();
    for (const d of SITE.layers[PARCELS].fields) {
      if (!d.theme || d.theme === "Conditions" || d.name.endsWith("_pctile") || INTERNAL.has(d.name)) continue;
      if (!byTheme.has(d.theme)) byTheme.set(d.theme, []);
      byTheme.get(d.theme).push(d);
    }
    for (const t of SITE.themes) {
      const list = byTheme.get(t);
      if (!list) continue;
      p.append(el("h3", {}, t));
      p.append(table(["Measure", "Value", "Compared With This Area", "What It Measures"], list.map((d) => [
        d.label, valueFull(d, r[d.name]), {cls: "cmp", text: r[d.name] === null || r[d.name] === undefined ? "" : compareText(PARCELS, d.name, r[d.name], "parcels")},
        {cls: "what", text: d.what || ""}]), [1]));
    }
  }
  const UNIT_MEASURES = ["n_parcels", "n_buildings", "bldg_density_per_km2", "conditions_present_mean"];
  async function neighborhoodSection(p, i, lk) {
    if (!UNIT_LAYERS.length) return;
    p.append(el("h2", {}, "Your Neighborhood"));
    let any = false;
    for (const layer of UNIT_LAYERS) {
      const key = lk && lk.units && lk.units[layer] ? lk.units[layer][i] : null;
      if (key === null || key === undefined) continue;
      const rows = await rowsOf(layer), j = indexOf(layer).get(String(key));
      if (j === undefined) continue;
      any = true;
      const u = rows[j];
      // 1.2.1: a withheld cluster is one sentence, so the report stays on two pages
      if (isSuppressed(layer, u)) { p.append(el("p", {class: "summary-line"}, "This home's building cluster is too small to summarize.")); continue; }
      const open = el("button", {class: "linkbtn no-print", type: "button"}, `Open ${ONE[layer].toLowerCase()} report`);
      open.addEventListener("click", () => unitReport(layer, String(key)));
      p.append(el("h3", {}, `${ONE[layer]} ${key} `, open));
      const names = [...UNIT_MEASURES, ...(ROLES.key_measures || []).filter((k) => k !== "conditions_present").map((k) => `${k}_mean`)]
        .filter((n, k, a) => docOf(layer, n) && a.indexOf(n) === k);
      p.append(table(["Measure", `This ${ONE[layer]}`, `Compared With Other ${ONE[layer]}s`], names.map((n) => [
        labelOf(layer, n), valueText(docOf(layer, n), u[n]), {cls: "cmp", text: compareText(layer, n, u[n], NOUN[layer])}]), [1]));
    }
    if (!any) p.append(el("p", {class: "summary-line"}, "This parcel is in no neighborhood unit of this run."));
  }
  function locatorSpec(i, r, boxes) {
    const b = boxes && boxes[i];
    return {bounds: b ? padBox(b, 70, 3.2) : null, parcel: r.parcel_id, showUnits: [], footprints: true};
  }
  async function parcelReport(i) {
    const rows = await rowsOf(PARCELS), r = rows[i], lk = await links(), boxes = await bboxesOf(PARCELS);
    const tok = openDoc(`Parcel ${r.parcel_id}`);
    select(PARCELS, r);
    renderParcel(i, r, lk, boxes, tok);
  }
  /* 1.2.0: a two-page homeowner summary (the map, the conditions, what the standards cover; then key measures, the
     neighborhood and the sources), and the full measurements as an appendix when asked for. */
  function renderParcel(i, r, lk, boxes, tok) {
    const p1 = page();
    parcelHeader(p1, r, "Parcel Report");
    p1.append(mapFigure(locatorSpec(i, r, boxes), caption(`The property outlined in blue; neighboring parcels in grey${SITE.footprints ? "; structures in dark grey" : ""}.`, [], ["parcels", "buildings"]), `Map of parcel ${r.parcel_id}`, "medium"));
    const uni = W.universal(W.conditionStats(store.rows[PARCELS] || [], CONDS));
    conditionsAtProperty(p1, r, uni);
    standardsSection(p1, CONDS);
    const p2 = page();
    p2.append(kicker(`Parcel ${r.parcel_id}`));
    const cols = compareColumns(5);
    if (cols.length) {
      p2.append(el("h2", {}, "Key Measures Compared With This Area"));
      p2.append(figure(null, percentStrip(r, cols, HOMES), cols, [], STRIP_NOTE));
    }
    neighborhoodSection(p2, i, lk).then(() => {
      if (tok !== doc.token) return;
      p2.append(el("h2", {id: "data-sources"}, "Sources"), sourcesList(true), notesList(), runLine());
      const cb = el("input", {type: "checkbox", id: "appx"});
      let appx = [];
      cb.addEventListener("change", () => {
        appx.forEach((x) => x.remove()); appx = [];
        if (!cb.checked) return;
        const pa = page("appendix");
        pa.append(kicker(`Parcel ${r.parcel_id} · Appendix`), el("h2", {}, "Full Measurements"));
        measurementTables(pa, r);
        appx = [pa];
        syncRail();
      });
      p2.append(el("label", {class: "appx-toggle no-print"}, cb, " Include full measurements (appendix)"));
    });
  }

  // ---------------------------------------------------------------- neighborhood unit report
  async function unitReport(layer, key) {
    const rows = await rowsOf(layer), j = indexOf(layer).get(String(key));
    if (j === undefined) return;
    const u = rows[j], boxes = await bboxesOf(layer);
    const parcelRows = SITE.layers[PARCELS] ? await rowsOf(PARCELS) : null;
    const members = parcelRows ? ((await membersOf(layer)).get(String(key)) || []) : [];
    const tok = openDoc(`${ONE[layer]} ${key}`);
    select(layer, u);
    const supp = isSuppressed(layer, u);
    const p1 = page();
    p1.append(kicker(`${ONE[layer]} Report`), el("h1", {}, `${ONE[layer]} ${key}`));
    p1.append(el("div", {class: "meta"}, el("span", {}, "Run date: ", el("b", {}, runDate || "—"))));
    const items = [["Parcels", W.fmt(u.n_parcels)], ["Profiled", W.fmt(u.n_profiled)]];
    if ("n_buildings" in u) items.push(["Structures", W.fmt(u.n_buildings)]);
    if ("bldg_density_per_km2" in u) items.push(["Structures per km²", supp ? "—" : W.fmt(u.bldg_density_per_km2)]);
    p1.append(facts(items));
    if (supp) p1.append(el("div", {class: "notice"}, `Fewer than ${minN} profiled parcels: the statistics of this ${ONE[layer].toLowerCase()} are withheld (noise and privacy). Counts and outline are kept.`));
    const b = boxes[j];
    p1.append(mapFigure({bounds: b ? padBox(b, 120, 1.15) : null, unit: {layer, key}, parcels: members.map((m) => parcelRows[m].parcel_id), showUnits: [layer], footprints: true},
      `${ONE[layer]} outlined in black${members.length ? "; its parcels tinted blue" : ""}.`, `Map of ${ONE[layer].toLowerCase()} ${key}`));
    if (!supp && CONDS.length) {
      p1.append(el("h2", {}, "Share of Parcels With Each Condition"));
      const all = parcelRows ? parcelRows.filter((r) => W.asBool(r.scored) !== false) : null;
      p1.append(table(["Condition", `This ${ONE[layer]}`, "", "Study Area"], CONDS.map((c) => {
        const v = u[`${c.name}_share`];
        const ref = all ? (() => { const a = all.map((r) => W.asBool(r[c.name])).filter((x) => x !== null); return a.length ? a.filter(Boolean).length / a.length : null; })() : null;
        return [c.label, pctText(v), shareBar(v, ref), pctText(ref)];
      }), [1, 3]));
    }
    const shares = Object.entries(SITE.layers[layer].class_shares || {});
    if (!supp && shares.length) {
      const colors = ["--c1", "--c2", "--c3", "--c4", "--c5", "--c6"].map(css);
      p1.append(el("h3", {}, "Designations"));
      for (const [base, parts] of shares) {
        const st = el("div", {class: "stack", role: "img"}), keys = el("div", {class: "keys"});
        parts.forEach((pt, k) => {
          const v = u[pt.field], s = el("span"); s.style.width = `${W.isNum(v) ? v * 100 : 0}%`; s.style.background = colors[k % colors.length]; st.append(s);
          const sw = el("i"); sw.style.background = colors[k % colors.length]; keys.append(el("span", {}, sw, `${pt.label} ${pctText(v)}`));
        });
        p1.append(el("div", {class: "summary-line"}, labelOf(layer, `${base}_dominant`).replace(/ \(Most Common\)$/, "")), st, keys);
      }
    }
    const p2 = page();
    p2.append(kicker(`${ONE[layer]} ${key}`));
    if (!supp) {
      p2.append(el("h2", {}, "Key Measures"));
      const names = (ROLES.key_measures || []).filter((k) => docOf(layer, `${k}_mean`));
      p2.append(table(["Measure", `${ONE[layer]} Mean`, `Compared With Other ${ONE[layer]}s`, "Distribution"], names.map((k) => {
        const n = `${k}_mean`, all = parcelRows ? sortedOf(PARCELS, k) : sortedOf(layer, n);
        const mine = parcelRows ? members.map((m) => parcelRows[m][k]) : [];
        const lo = all.length ? all[0] : 0, hi = all.length ? all[all.length - 1] : 1, med = all.length ? all[Math.floor(all.length / 2)] : null;
        const chart = parcelRows ? miniChart(mine, lo, hi, [{v: med, dash: true}, {v: u[n], color: css("--present")}])
          : miniChart(Array.from(all), lo, hi, [{v: u[n], color: css("--present")}]);
        return [labelOf(layer, n).replace(/ \(Mean\)$/, ""), valueText(docOf(layer, n), u[n]), {cls: "cmp", text: compareText(layer, n, u[n], NOUN[layer])}, chart];
      }), [1]));
      p2.append(el("p", {class: "summary-line"}, parcelRows ? `Distribution: this ${ONE[layer].toLowerCase()}'s parcels (bars) on the study area's range; dashed line: study area median; solid line: this ${ONE[layer].toLowerCase()}'s mean.`
        : `Distribution: the means of all ${NOUN[layer]} (bars); solid line: this ${ONE[layer].toLowerCase()}.`));
    }
    if (parcelRows && members.length && CONDS.length) {
      p2.append(el("h2", {}, "Parcels Ranked by Conditions Present"));
      const ranked = W.rank(members.map((m) => parcelRows[m]), "conditions_present", "desc", null, 20, (x) => String(parcelRows[members[x]].parcel_id));
      p2.append(table(["#", "Parcel", "Present", "Assessed", "Conditions Present"], ranked.map((x, k) => {
        const r = parcelRows[members[x]], link = el("button", {class: "linkbtn", type: "button"}, String(r.parcel_id));
        link.addEventListener("click", () => parcelReport(members[x]));
        return [String(k + 1), link, W.fmt(r.conditions_present), W.fmt(r.conditions_assessed),
                {cls: "what", text: CONDS.filter((c) => W.asBool(r[c.name]) === true).map((c) => c.label).join(", ") || "No conditions"}];
      }), [0, 2, 3]));
      if (members.length > 20) p2.append(el("p", {class: "summary-line"}, `Top 20 of ${members.length} parcels; ties by parcel ID.`));
    }
    p2.append(el("h2", {}, "Sources & Notes"), sourcesList(), notesList());
    return tok;
  }

  // ---------------------------------------------------------------- study area overview (1.1.0)
  const CLUSTERS = "cluster_summary";
  const known = (v) => (W.isMissing(v) ? null : v);
  const streetOfUnit = (layer, r) => (ROLES.street && known(r[`${ROLES.street}_dominant`])) || null;
  /* Condition shares for a site without the parcel layer: the clusters' shares weighted by profiled parcels. */
  function unitConditionStats(layer) {
    const rows = (store.rows[layer] || []).filter((r) => !isSuppressed(layer, r));
    const total = rows.reduce((a, r) => a + (W.isNum(r.n_profiled) ? r.n_profiled : 0), 0);
    return CONDS.map((c) => {
      let s = 0, w = 0;
      for (const r of rows) if (W.isNum(r[`${c.name}_share`]) && W.isNum(r.n_profiled)) { s += r[`${c.name}_share`] * r.n_profiled; w += r.n_profiled; }
      return {...c, present: Math.round(s), assessed: w, profiled: total, share: total ? s / total : null};
    });
  }
  /* Share of parcels with each condition (1.2.1): a standard horizontal bar chart, the label on the left on one line, a
     wide bar, the value ("89% (6,978)") at the bar's end; conditions on (nearly) all parcels greyed, "applies to the
     whole area". The criteria are a footnote below (conditionCriteria). */
  function conditionChart(stats, uni) {
    const ns = "http://www.w3.org/2000/svg", shared = new Set(uni.map((u) => u.name));
    const rowH = 22, labW = 170, barW = 330, valW = 220, Wd = labW + barW + valW, H = stats.length * rowH + 4;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${Wd} ${H}`); svg.setAttribute("width", String(Wd)); svg.setAttribute("height", String(H));
    svg.setAttribute("class", "cond-chart"); svg.setAttribute("role", "img");
    const add = (tag, at, text) => { const e = document.createElementNS(ns, tag); for (const [k, x] of Object.entries(at)) e.setAttribute(k, String(x));
      if (text !== undefined) e.textContent = text; svg.append(e); return e; };
    stats.forEach((st, k) => {
      const y = 2 + k * rowH, sh = shared.has(st.name), na = !st.assessed, w = na ? 0 : barW * Math.max(0, Math.min(1, st.share || 0));
      add("text", {x: 0, y: y + 15, class: `l${sh || na ? " m" : ""}`}, st.label);
      add("rect", {x: labW, y: y + 4, width: barW, height: 13, fill: "#f2f3f0"});
      if (w > 0) add("rect", {x: labW, y: y + 4, width: Math.max(1.5, w), height: 13, fill: sh ? "#c5c8c4" : rampColor(2)});
      const val = na ? "not checked (no data)" : `${W.pctTable(st.share)} (${W.fmt(st.present)})${sh ? " · applies to the whole area" : ""}`;
      add("text", {x: labW + w + 6, y: y + 15, class: `v${sh || na ? " m" : ""}`}, val);
    });
    return svg;
  }
  function conditionCriteria(stats) {
    return el("p", {class: "fig-note"}, stats.map((st) => `${st.label}: ${st.criterion.charAt(0).toLowerCase()}${st.criterion.slice(1)}`).join("; ") + ".");
  }
  /* Parcels by the number of conditions present, 0 to 4+, as columns (1.2.0). */
  function stackChart(counts) {
    const ns = "http://www.w3.org/2000/svg", Wd = 420, H = 150, base = 120, bw = 54, gap = (Wd - 5 * bw) / 6, max = Math.max(1, ...counts);
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${Wd} ${H}`); svg.setAttribute("width", String(Wd)); svg.setAttribute("height", String(H));
    svg.setAttribute("class", "stack-chart"); svg.setAttribute("role", "img");
    const txt = (x, y, t, cls) => { const e = document.createElementNS(ns, "text"); e.setAttribute("x", String(x)); e.setAttribute("y", String(y));
      e.setAttribute("text-anchor", "middle"); if (cls) e.setAttribute("class", cls); e.textContent = t; svg.append(e); };
    counts.forEach((c, k) => {
      const x = gap + k * (bw + gap), h = c ? Math.max(2, (base - 18) * c / max) : 0, r = document.createElementNS(ns, "rect");
      r.setAttribute("x", String(x)); r.setAttribute("width", String(bw)); r.setAttribute("y", String(base - h)); r.setAttribute("height", String(h));
      r.setAttribute("fill", rampColor(Math.min(4, k))); r.setAttribute("stroke", "#9aa09a"); r.setAttribute("stroke-width", "0.5"); svg.append(r);
      txt(x + bw / 2, base - h - 4, W.fmt(c), "v");
      txt(x + bw / 2, base + 14, k === 4 ? "4+" : String(k), "k");
    });
    txt(Wd / 2, H - 2, "conditions present", "k");
    const ln = document.createElementNS(ns, "line"); ln.setAttribute("x1", "0"); ln.setAttribute("x2", String(Wd)); ln.setAttribute("y1", String(base)); ln.setAttribute("y2", String(base));
    ln.setAttribute("stroke", "#15191a"); svg.append(ln);
    return svg;
  }
  async function overview() {
    const parcelRows = SITE.layers[PARCELS] ? await rowsOf(PARCELS) : null;
    for (const l of UNIT_LAYERS) await rowsOf(l);
    openDoc("Study Area Overview");
    const c = SITE.counts || {};
    const stats = parcelRows ? W.conditionStats(parcelRows, CONDS) : (UNIT_LAYERS.length ? unitConditionStats(UNIT_LAYERS[0]) : []);
    const profiled = parcelRows ? parcelRows.filter((r) => W.asBool(r.scored) !== false).length : (stats[0] || {}).profiled || 0;
    const uni = W.universal(stats);
    const p1 = page();
    p1.append(kicker("Study Area Overview"), el("h1", {}, SITE.study_area || "Study Area"), audience("overview"));
    const kf = W.findings(stats, profiled);
    // 1.2.2: one basis for How Conditions Stack (Figure 3) and its Key Findings line: whole-area conditions not counted;
    // homes (residential parcels) when the land use is mapped.
    let stack = null;
    if (parcelRows && CONDS.length) {
      const res = ROLES.land_use ? parcelRows.filter((r) => r[ROLES.land_use] === "Residential") : [];
      const homes = res.length > 0, base = homes ? res : parcelRows;
      const counts = W.stackCounts(base, CONDS, uni.map((u) => u.name));
      stack = {counts, noun: homes ? "homes" : "parcels", n: counts.reduce((a, b) => a + b, 0), homes};
      const line = W.stackFinding(counts, stack.noun);
      if (line) kf.splice(kf.length && /^Within this area/.test(kf[0]) ? 1 : 0, 0, line);
    }
    const ul = el("ul");
    for (const t of kf.length ? kf : ["No conditions could be checked in this run."]) ul.append(el("li", {}, t));
    p1.append(el("div", {class: "keyfindings"}, el("h2", {}, "Key Findings"), ul));
    const items = [["Parcels", W.fmt(c.targets)], ["Profiled", W.fmt(c.scored)]];
    if (SITE.structures !== null && SITE.structures !== undefined) items.push(["Structures", W.fmt(SITE.structures)]);
    if (SITE.layers[CLUSTERS]) items.push(["Neighborhoods", W.fmt(SITE.layers[CLUSTERS].features)]);
    p1.append(facts(items));
    // 1.2.0: figures first, each captioned with its numbered sources; tables only where a figure can't carry it.
    let k = 0;
    const colorLayer = SITE.layers[PARCELS] ? PARCELS : UNIT_LAYERS[0];
    if (colorLayer && SITE.bounds) {
      const f = colorLayer === PARCELS ? (docOf(PARCELS, "conditions_present") ? "conditions_present" : SITE.layers[PARCELS].default_field)
        : (docOf(colorLayer, "conditions_present_mean") ? "conditions_present_mean" : SITE.layers[colorLayer].default_field);
      const open = colorLayer === PARCELS && !!docOf(PARCELS, "bldg_present");
      const blk = el("div", {class: "keep"}, el("div", {class: "fig-title"}, `Figure ${++k}. ${f ? labelOf(colorLayer, f) : "Study Area"}`));
      blk.append(mapFigure({bounds: SITE.bounds, color: f ? {layer: colorLayer, field: f, openSpace: open} : null,
                            showUnits: colorLayer === PARCELS ? [] : [colorLayer], footprints: false, maxZoom: 16},
        caption(`${open ? "Parcels with a structure colored; open space in light grey." : ""}${uni.length && /^conditions_present/.test(f || "") ? `${open ? " " : ""}Not counting the conditions that apply to the whole area (${uni.map((u) => u.label).join(", ")}).` : ""}`,
          /^conditions_present/.test(f || "") ? COND_COLS : [f], ["parcels"]), "Map of the study area"));
      if (f) blk.append(legendBox(legendRows(colorLayer, f, {openSpace: open})));
      p1.append(blk);
    }
    if (CONDS.length) {
      p1.append(figure(`Figure ${++k}. Share of Parcels With Each Condition`, conditionChart(stats, uni), COND_COLS, ["parcels"],
        parcelRows ? `Share of the ${W.fmt(profiled)} profiled parcels${uni.length ? "; grey: applies to (nearly) all parcels, so it doesn't distinguish them" : ""}.`
          : "From the neighborhoods that are not suppressed, weighted by profiled parcels.", conditionCriteria(stats)));
    }
    if (stack) {
      p1.append(figure(`Figure ${++k}. How Conditions Stack`, stackChart(stack.counts), COND_COLS, [...(stack.homes ? ["parcels"] : ["parcels"])],
        `${stack.homes ? "Homes" : "Profiled parcels"} by the number of conditions present${uni.length ? `, not counting those that apply to the whole area (${uni.map((u) => u.label).join(", ")})` : ""}.`,
        stack.homes ? el("p", {class: "fig-note"}, `Homes: the ${W.fmt(stack.n)} residential parcels, of ${W.fmt(profiled)} profiled parcels.`) : null));
    }
    if (SITE.layers[CLUSTERS]) {
      const blk = el("div", {class: "keep"});
      p1.append(blk);
      await neighborhoodsRanked(blk, `Figure ${++k}. `);
    }
    dataSourcesPage(SITE.notes);
  }
  /* The top 10 neighborhoods (building clusters), numbered on a small map, named "Neighborhood 1…10" with where they
     are (the most common nearest street of their parcels) and their parcel count; the cluster id stays small. */
  async function neighborhoodsRanked(p, fig) {
    const l = CLUSTERS, rows = store.rows[l] || [];
    p.append(el("h2", {}, `${fig || ""}Neighborhoods Ranked`));
    const ctl = el("div", {class: "controls no-print"});
    const measSel = el("select", {"aria-label": "Rank by"}), dirSel = el("select", {"aria-label": "Order"});
    for (const f of choices(l)) if (f !== "n_profiled") measSel.append(el("option", {value: f}, labelOf(l, f)));
    measSel.value = docOf(l, "conditions_present_mean") ? "conditions_present_mean" : SITE.layers[l].default_field;
    dirSel.append(el("option", {value: "desc"}, "Highest First"), el("option", {value: "asc"}, "Lowest First"));
    ctl.append("Rank By ", measSel, " ", dirSel);
    const caption = el("p", {class: "summary-line"}), out = el("div"), mapBox = el("div");
    p.append(ctl, caption, mapBox, out,
      el("p", {class: "figcap"}, sourceCaption([ROLES.street].filter(Boolean), ["parcels", "buildings"])));
    const boxes = await bboxesOf(l);
    const draw = () => {
      const f = measSel.value;
      const ranked = W.rank(rows, f, dirSel.value, (r) => !isSuppressed(l, r), 10, (x) => String(rows[x][keyOf(l)]));
      caption.textContent = ranked.length
        ? `Top ${ranked.length} neighborhoods (building clusters) by ${labelOf(l, f)}, ${dirSel.value === "asc" ? "lowest" : "highest"} first; clusters with fewer than ${minN} profiled parcels are left out.`
        : `No neighborhoods to rank: every one has fewer than ${minN} profiled parcels or no value.`;
      const markers = ranked.map((x, k) => { const b = boxes[x]; return b ? {lng: (b[0] + b[2]) / 2, lat: (b[1] + b[3]) / 2, label: String(k + 1)} : null; }).filter(Boolean);
      const tb = unionBox(ranked.map((x) => boxes[x]));
      mapBox.replaceChildren(ranked.length && tb ? mapFigure({bounds: padBox(tb, 300, 1.2), showUnits: [l], unitLine: 0.5, markers, footprints: false, showParcels: false, maxZoom: 16},
        "The ranked neighborhoods, numbered as in the table.", "Map of the ranked neighborhoods", "small") : el("div"));
      if (!ranked.length) { out.replaceChildren(); return; }
      out.replaceChildren(table(["#", "Neighborhood", "Location", "Parcels", labelOf(l, f), "Compared With Others"], ranked.map((x, k) => {
        const r = rows[x], key = String(r[keyOf(l)]);
        const link = el("button", {class: "linkbtn", type: "button"}, `Neighborhood ${k + 1}`);
        link.addEventListener("click", () => unitReport(l, key));
        const street = streetOfUnit(l, r);
        return [String(k + 1), {cls: "nb", node: el("span", {}, link, el("span", {class: "id"}, ` ${key}`))},
                street ? `near ${street}` : "—", W.fmt(r.n_parcels), valueText(docOf(l, f), r[f]), {cls: "cmp", text: compareText(l, f, r[f], NOUN[l])}];
      }), [0, 3, 4]));
    };
    measSel.addEventListener("change", draw); dirSel.addEventListener("change", draw);
    draw();
  }
  $("overview").addEventListener("click", () => { overview(); });

  // ---------------------------------------------------------------- inspection priority packet (1.1.0)
  const EDGE = "bldg_nearest_edge_m";
  const PURPOSE = "Parcels ranked by how many measured conditions to review are present, to help prioritize defensible-space inspections. Each condition compares one measured attribute with a published criterion or a demo threshold; the list supports inspection planning; it does not rate risk and is not a compliance determination.";
  async function packet() {
    if (!SITE.layers[PARCELS]) return;
    const rows = await rowsOf(PARCELS), lk = await links();
    const stats = W.conditionStats(rows, CONDS), uni = W.universal(stats), skip = uni.map((u) => u.name);
    openDoc("Inspection Priority Packet");
    const p = page("no-print");
    p.append(kicker("Inspection Priority Packet"), el("h1", {}, "Inspection Priority Packet"), audience("packet"),
      el("p", {class: "sub"}, "Choose how parcels are selected and ranked, then generate: a cover, a summary table, one page per parcel and the data sources."));
    const form = el("div", {class: "pkt-form"});
    const rankSel = el("select", {id: "pkt-rank"}), dirSel = el("select", {id: "pkt-dir"}), nIn = el("input", {id: "pkt-n", type: "number", min: "1", max: "50", value: "10"}), only = el("select", {id: "pkt-only"});
    if (docOf(PARCELS, "conditions_present")) rankSel.append(el("option", {value: "conditions_present"}, docOf(PARCELS, EDGE) ? "Conditions Present, Then Nearest Structure" : "Conditions Present"));
    for (const f of choices(PARCELS)) if (f !== "conditions_present" && f !== "conditions_assessed") rankSel.append(el("option", {value: f}, labelOf(PARCELS, f)));
    dirSel.append(el("option", {value: "desc"}, "Highest First"), el("option", {value: "asc"}, "Lowest First"));
    only.append(el("option", {value: ""}, "All Profiled Parcels"), el("option", {value: "*"}, "Parcels With at Least One Condition"));
    for (const c of CONDS) if (!skip.includes(c.name)) only.append(el("option", {value: c.name}, `Only: ${c.label}`));
    const fields = [el("label", {}, "Rank By", rankSel), el("div", {class: "row2"}, el("label", {}, "Order", dirSel), el("label", {}, "How Many (Max 50)", nIn)),
      el("label", {}, "Parcels", only)];
    // 1.2.0: residential parcels by default when the parcels' land use is mapped; at most 2 per neighborhood.
    const lu = el("select", {id: "pkt-lu"});
    if (ROLES.land_use) {
      lu.append(el("option", {value: "res"}, "Residential Only"), el("option", {value: ""}, "All Land Uses"));
      fields.push(el("label", {}, "Land Use", lu));
    }
    const spread = el("input", {type: "checkbox", id: "pkt-spread"});
    const groups = lk && lk.units ? lk.units[CLUSTERS] : null;
    if (groups) { spread.checked = true; fields.push(el("label", {class: "check"}, spread, " At Most 2 per Neighborhood")); }
    const go = el("button", {class: "btn primary", type: "button", id: "pkt-go"}, "Generate Packet");
    form.append(...fields, go);
    p.append(form);
    if (uni.length) p.append(el("p", {class: "summary-line"}, `Shared by (nearly) every parcel, so stated once on the cover and not counted: ${uni.map((u) => u.label).join(", ")}.`));
    go.addEventListener("click", () => renderPacket(rows, stats, uni, {field: rankSel.value, dir: dirSel.value,
      n: Math.max(1, Math.min(50, Math.round(Number(nIn.value) || 10))), only: only.value,
      res: !!ROLES.land_use && lu.value === "res", spread: !!groups && spread.checked}));
  }
  function rankingWords(o, uni) {
    const cond = o.only === "*" ? "parcels with at least one condition present" : o.only ? `parcels where "${(CONDS.find((c) => c.name === o.only) || {}).label}" is present` : "every profiled parcel";
    const by = o.field === "conditions_present"
      ? `by the number of conditions present, ${o.dir === "asc" ? "fewest" : "most"} first${docOf(PARCELS, EDGE) ? ", then by the distance to the nearest structure (edge to edge), closest first" : ""}, then by parcel ID`
      : `by ${labelOf(PARCELS, o.field)}, ${o.dir === "asc" ? "lowest" : "highest"} first, then by parcel ID`;
    const skip = uni.length ? ` Conditions shared by 95% or more of the parcels (${uni.map((u) => u.label).join(", ")}) are not counted.` : "";
    return `Ranked ${by}, among ${cond}.${skip}`;
  }
  /* A condition shared by (nearly) every parcel, for the packet's cover: the overview's wording (core.js). */
  const sharedSentence = (u) => `${W.sharedSentence(u)}.`;
  /* How the packet's parcels were chosen, in plain sentences for the cover (1.2.0). */
  function selectionWords(o, uni, rows, groups, picked) {
    const out = [rankingWords(o, uni)];
    const LU = ROLES.land_use;
    if (!LU) out.push("No land use field was mapped for the parcels, so parcels of every land use are included.");
    else if (o.res) {
      const non = rows.filter((r) => W.asBool(r.scored) !== false && r[LU] !== "Residential").length;
      out.push(`Residential parcels only, from the parcels' land use${non ? ` (${W.fmt(non)} non-residential or unclassified parcels left out)` : ""}.`);
    } else out.push("Parcels of every land use are included (residential and non-residential).");
    if (groups) out.push(o.spread ? "At most 2 parcels per neighborhood (building cluster), so the packet covers the whole area rather than one street."
      : "No limit per neighborhood: several parcels can come from the same building cluster.");
    if (picked && picked.dup) out.push(`${W.fmt(picked.dup)} parcel${picked.dup === 1 ? " was" : "s were"} skipped because ${picked.dup === 1 ? "its" : "their"} structure is already listed through another parcel (a footprint shared across parcel lines).`);
    return out;
  }
  async function renderPacket(rows, stats, uni, o) {
    const skip = uni.map((u) => u.name), LU = ROLES.land_use;
    const keep = (r) => W.asBool(r.scored) !== false && (!o.res || !LU || r[LU] === "Residential")
      && (!o.only || (o.only === "*" ? W.presentOf(r, CONDS, skip).length > 0 : W.asBool(r[o.only]) === true));
    const lk = await links(), boxes = await bboxesOf(PARCELS);
    const groups = lk && lk.units ? lk.units[CLUSTERS] : null;
    const order = W.packetOrder(rows, CONDS, skip, {field: o.field, dir: o.dir, n: rows.length, keep, tie: EDGE, idOf: (i) => String(rows[i].parcel_id)});
    const structs = lk && lk.structure ? lk.structure : null;
    const picked = W.pick(order, {n: o.n, max: o.spread && groups ? 2 : 0, groupOf: groups ? (i) => groups[i] : null,
                                  structureOf: structs ? (i) => structs[i] : null});
    const idx = picked.idx;
    const tok = openDoc(`Inspection Priority Packet (${idx.length} Parcels)`);
    const street = (r) => (ROLES.street && known(r[ROLES.street])) || null;
    // Cover
    const cv = page("cover summary");  // 1.2.0: the summary table follows the cover's few lines
    cv.append(kicker("Inspection Priority Packet"), el("h1", {}, "Inspection Priority Packet"), audience("packet"));
    cv.append(el("div", {class: "meta"}, el("span", {}, "Study area: ", el("b", {}, SITE.study_area || "Study Area")),
      el("span", {}, "Run date: ", el("b", {}, runDate || "—")), el("span", {}, "Parcels in this packet: ", el("b", {}, String(idx.length)))));
    const sel = el("ul", {class: "area-facts"});
    for (const t of selectionWords(o, uni, rows, groups, picked)) sel.append(el("li", {}, t));
    cv.append(el("h2", {}, "How Parcels Were Selected"), sel);
    // Coverage notes on the cover only for layers the ranking reads (the conditions counted, or the ranking measure).
    const rankKeys = new Set([...CONDS.filter((c) => !skip.includes(c.name)).flatMap((c) => c.reads || []), o.field]
      .map((col) => (parcelDoc(col) || {}).entry).filter(Boolean));
    const covers = COVERAGE.filter((c) => rankKeys.has(c.key));
    if (uni.length || covers.length) {
      const ul = el("ul", {class: "area-facts"});
      for (const u of uni) ul.append(el("li", {}, sharedSentence(u)));
      for (const c of covers) ul.append(el("li", {}, c.text));
      cv.append(el("h2", {}, "About This Area"), ul);
    }
    // Summary table: no duplicated or constant columns
    const sum = cv;
    sum.append(el("h2", {}, "Summary"));
    const key = o.field === "conditions_present" ? (docOf(PARCELS, EDGE) ? EDGE : null) : o.field;
    const cols = [
      {h: "#", v: (r, k) => String(k + 1), num: true, core: true},
      {h: "Parcel", v: (r) => String(r.parcel_id), cls: "nowrap", core: true},
      {h: "Nearest Street", v: (r) => street(r) || "—", cls: "nowrap"},
      {h: "Conditions Present", v: (r) => W.shortList(r, CONDS, skip) || "No conditions", cls: "what", core: true},
      docOf(PARCELS, EDGE) && key !== EDGE ? {h: headOf(PARCELS, EDGE, true), v: (r) => valueText(docOf(PARCELS, EDGE), r[EDGE]), num: true} : null,
      key ? {h: headOf(PARCELS, key, true), v: (r) => valueText(docOf(PARCELS, key), r[key]), num: true} : null,
    ].filter(Boolean);
    const data = idx.map((i, k) => cols.map((c) => c.v(rows[i], k)));
    // No constant columns: a column with one value for every listed parcel (or none) is left out, from 3 parcels on.
    const keepCol = cols.map((c, j) => { const vals = new Set(data.map((d) => d[j]));
      return c.core || (!(vals.size === 1 && vals.has("—")) && (idx.length < 3 || vals.size > 1)); });
    const shown = cols.filter((_, j) => keepCol[j]);
    sum.append(table(shown.map((c) => c.h), data.map((d) => d.filter((_, j) => keepCol[j]).map((v, j) => (shown[j].cls ? {cls: shown[j].cls, text: v} : v))),
      shown.map((c, j) => (c.num ? j : -1)).filter((j) => j >= 0)));
    if (!idx.length) sum.append(el("p", {class: "summary-line"}, "No parcel matches these choices."));
    const dropped = cols.filter((_, j) => !keepCol[j]).map((c) => c.h);
    if (dropped.length) sum.append(el("p", {class: "summary-line"}, `Same for every parcel listed, so not shown: ${dropped.join(", ")}${dropped.includes("Nearest Street") ? " (or no street data)" : ""}.`));
    // One page per parcel
    idx.forEach((i, k) => { if (tok === doc.token) packetPage(k + 1, idx.length, i, rows[i], boxes, uni, o); });
    if (tok === doc.token) dataSourcesPage(null, true);
  }
  /* 1.2.0: one page per parcel: a larger map, the conditions present as chips, one line per condition (measured
     value against the criterion, with its source), this parcel against the area's median, and Related Guidance. */
  function packetPage(rank, total, i, r, boxes, uni, o) {
    const skip = uni.map((u) => u.name), p = page("pkt-parcel");
    const st = (ROLES.street && known(r[ROLES.street])) || null;
    p.append(kicker(`Inspection Priority Packet · ${rank} of ${total}`));
    p.append(el("h1", {}, `#${rank} · Parcel ${r.parcel_id}`));
    if (st) p.append(el("div", {class: "meta"}, el("span", {}, "Nearest street: ", el("b", {}, st))));
    p.append(mapFigure(locatorSpec(i, r, boxes), caption("", [], ["parcels", "buildings"]), `Map of parcel ${r.parcel_id}`, "medium pkt"));
    const present = W.presentOf(r, CONDS, skip);
    const chips = el("div", {class: "chips"});
    for (const c of present) chips.append(el("span", {class: "chip"}, c.label));
    if (!present.length) chips.append(el("span", {class: "chip none"}, "No conditions beyond those shared by the whole area"));
    p.append(chips);
    p.append(el("h2", {}, "Why It's Ranked Here"));
    const ul = el("ul", {class: "why"});
    for (const c of present) {
      ul.append(el("li", {}, el("b", {}, c.label), ` — ${measureSentence(c, r)}; criterion: ${c.criterion.charAt(0).toLowerCase()}${c.criterion.slice(1)}.${citeText(cite(c.reads))}`));
    }
    if (o.field !== "conditions_present") ul.append(el("li", {}, el("b", {}, labelOf(PARCELS, o.field)), `: ${valueText(docOf(PARCELS, o.field), r[o.field])} (the ranking measure).${citeText(cite([o.field]))}`));
    if (!present.length && o.field === "conditions_present") ul.append(el("li", {}, "No condition present among those checked, apart from those shared by the whole area."));
    p.append(ul);
    const cols = compareColumns(3);
    if (cols.length) p.append(el("h2", {}, "Compared With This Area"),
      figure(null, percentStrip(r, cols, o.res ? "homes" : HOMES), cols, [], STRIP_NOTE));
    const g = present.filter((c) => c.guidance);
    if (g.length) p.append(el("h2", {}, "Related Guidance"), guidanceList(g));
    const notPresent = CONDS.filter((c) => !skip.includes(c.name) && W.asBool(r[c.name]) === false).map((c) => c.label);
    const notChecked = CONDS.filter((c) => !skip.includes(c.name) && W.asBool(r[c.name]) === null).map((c) => c.label);
    const parts = [notPresent.length ? `not present: ${notPresent.join(", ")}` : "", notChecked.length ? `not checked (no data): ${notChecked.join(", ")}` : ""].filter(Boolean);
    if (parts.length) p.append(el("p", {class: "other"}, el("b", {}, "Other conditions checked — "), `${parts.join("; ")}.`));
    if (uni.length) p.append(el("p", {class: "muted small"}, `Shared by the whole area: ${uni.map((u) => u.label).join(", ")}.`));
  }
  $("packet").addEventListener("click", () => { packet(); });

  // ---------------------------------------------------------------- attribute table (1.1.0)
  /* A table of the current layer's features: sortable columns (short labels), search by ID, a column chooser
     (default: the ID, conditions present and the key measures), 100 rows per page, a click on a row zooms to the
     feature and opens its report, and the current view (search, sort, columns) downloads as CSV. */
  const TBL_PAGE = 100;
  const tbl = {layer: null, cols: [], sort: null, dir: -1, q: "", page: 0, view: []};
  const tblEl = $("tbl");
  function defaultColumns(layer) {
    const k = keyOf(layer), summary = layer !== PARCELS;
    const want = [k, ...(summary ? ["n_parcels"] : []), summary ? "conditions_present_mean" : "conditions_present",
                  ...(ROLES.street ? [summary ? `${ROLES.street}_dominant` : ROLES.street] : []),
                  ...(ROLES.key_measures || []).filter((m) => m !== "conditions_present").map((m) => (summary ? `${m}_mean` : m))];
    return want.filter((n, i, a) => n && docOf(layer, n) && a.indexOf(n) === i).slice(0, 9);
  }
  async function openTable() {
    const layer = current, rows = await rowsOf(layer);
    if (tbl.layer !== layer) Object.assign(tbl, {layer, cols: defaultColumns(layer), sort: null, dir: -1, q: "", page: 0});
    $("tbl-title").textContent = `Attribute Table · ${SITE.layers[layer].label} (${rows.length.toLocaleString("en-US")})`;
    $("tbl-q").value = tbl.q;
    $("tbl-q").placeholder = `Search ${layer === PARCELS ? "parcel" : "cluster"} ID`;
    fillChooser(layer);
    tblEl.hidden = false;
    document.documentElement.classList.add("tbl-open");
    drawTable();
    $("tbl-q").focus({preventScroll: true});
  }
  function closeTable() { tblEl.hidden = true; document.documentElement.classList.remove("tbl-open"); }
  function fillChooser(layer) {
    const box = $("tbl-cols"); box.replaceChildren();
    for (const d of SITE.layers[layer].fields) {
      const cb = el("input", {type: "checkbox", value: d.name});
      cb.checked = tbl.cols.includes(d.name);
      cb.addEventListener("change", () => {
        tbl.cols = SITE.layers[layer].fields.map((x) => x.name).filter((n) => (n === d.name ? cb.checked : tbl.cols.includes(n)));
        if (!tbl.cols.length) tbl.cols = [keyOf(layer)];
        drawTable();
      });
      box.append(el("label", {title: d.description || ""}, cb, ` ${d.label}`));
    }
  }
  function tableView() {
    const layer = tbl.layer, rows = store.rows[layer] || [], k = keyOf(layer), q = tbl.q.trim().toLowerCase();
    let idx = rows.map((_, i) => i);
    if (q) idx = idx.filter((i) => String(rows[i][k]).toLowerCase().includes(q));
    if (tbl.sort) {
      const f = tbl.sort, d = tbl.dir;
      idx.sort((a, b) => {
        const x = rows[a][f], y = rows[b][f], nx = x === null || x === undefined || x === "", ny = y === null || y === undefined || y === "";
        if (nx || ny) return nx === ny ? 0 : nx ? 1 : -1;  // empty values last
        if (typeof x === "number" && typeof y === "number") return (x - y) * d || (String(rows[a][k]) < String(rows[b][k]) ? -1 : 1);
        return String(x).localeCompare(String(y)) * d;
      });
    }
    return idx;
  }
  function drawTable() {
    const layer = tbl.layer, rows = store.rows[layer] || [];
    tbl.view = tableView();
    const pages = Math.max(1, Math.ceil(tbl.view.length / TBL_PAGE));
    tbl.page = Math.max(0, Math.min(tbl.page, pages - 1));
    const t = el("table", {class: "t grid"}), tr = el("tr");
    for (const n of tbl.cols) {
      const d = docOf(layer, n) || {}, num = d.type === "number" || d.type === "integer";
      const arrow = tbl.sort === n ? (tbl.dir > 0 ? " ▲" : " ▼") : "";
      const th = el("th", {class: num ? "num" : null, "aria-sort": tbl.sort === n ? (tbl.dir > 0 ? "ascending" : "descending") : "none"},
        el("button", {type: "button", class: "sortbtn", title: d.description || n}, `${d.label || n}${d.units === "m" ? " · ft (m)" : ""}${arrow}`));
      th.firstChild.addEventListener("click", () => { if (tbl.sort === n) tbl.dir = -tbl.dir; else { tbl.sort = n; tbl.dir = num ? -1 : 1; } tbl.page = 0; drawTable(); });
      tr.append(th);
    }
    t.append(el("thead", {}, tr));
    const body = el("tbody");
    for (const i of tbl.view.slice(tbl.page * TBL_PAGE, (tbl.page + 1) * TBL_PAGE)) {
      const r = rows[i], row = el("tr", {tabindex: "0"});
      for (const n of tbl.cols) {
        const d = docOf(layer, n) || {}, num = d.type === "number" || d.type === "integer";
        row.append(el("td", {class: num ? "num" : null}, layer !== PARCELS && isSuppressed(layer, r) && num && !["n_parcels", "n_profiled", "n_buildings"].includes(n) ? "suppressed" : valueText(d, r[n])));
      }
      const open = () => { closeTable(); openRow(layer, i); };
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
      body.append(row);
    }
    t.append(body);
    $("tbl-body").replaceChildren(t);
    $("tbl-page").textContent = tbl.view.length ? `${(tbl.page * TBL_PAGE + 1).toLocaleString("en-US")}–${Math.min(tbl.view.length, (tbl.page + 1) * TBL_PAGE).toLocaleString("en-US")} of ${tbl.view.length.toLocaleString("en-US")}` : "No rows";
    $("tbl-prev").disabled = tbl.page <= 0;
    $("tbl-next").disabled = tbl.page >= pages - 1;
  }
  async function openRow(layer, i) {
    if (current !== layer) switchLayer(layer, false);
    const boxes = await bboxesOf(layer), b = boxes[i];
    if (map && b) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {padding: 80, maxZoom: layer === PARCELS ? 18 : 16, duration: 0});
    const r = (store.rows[layer] || [])[i];
    if (layer === PARCELS) parcelReport(i); else if (r) unitReport(layer, String(r[keyOf(layer)]));
  }
  $("table-btn").addEventListener("click", () => { openTable(); });
  $("tbl-close").addEventListener("click", closeTable);
  $("tbl-q").addEventListener("input", () => { tbl.q = $("tbl-q").value; tbl.page = 0; drawTable(); });
  $("tbl-prev").addEventListener("click", () => { tbl.page -= 1; drawTable(); });
  $("tbl-next").addEventListener("click", () => { tbl.page += 1; drawTable(); });
  $("tbl-csv").addEventListener("click", () => {
    const rows = store.rows[tbl.layer] || [];
    const url = URL.createObjectURL(new Blob(["﻿" + W.csv(tbl.view.map((i) => rows[i]), tbl.cols)], {type: "text/csv;charset=utf-8"}));
    save(url, `${SITE.run_id}_${tbl.layer}_table.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !tblEl.hidden && !isOpen()) closeTable(); });

  // ---------------------------------------------------------------- start
  field = defaultField(current);
  fillFields();
  renderLegend();
  if (SITE.layers[PARCELS]) setTimeout(() => { links(); }, 50);
  window.WPP_APP = {map, snapMap: () => (snap ? snap.map : null), basemap: () => basemapLoaded, site: SITE, rowsOf, links, parcelReport, unitReport, overview, packet, snapshot, pending: () => doc.pending.length,
                    openTable, closeTable, table: tbl, renderPacket: async (o) => { const rows = await rowsOf(PARCELS); const st = W.conditionStats(rows, CONDS); return renderPacket(rows, st, W.universal(st), {field: "conditions_present", dir: "desc", n: 10, only: "", ...(o || {})}); },
                    get palette() { return palette; },
                    get field() { return field; }, get layer() { return current; }};
})();
