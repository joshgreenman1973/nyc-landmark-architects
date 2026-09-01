/* NYC landmark architects — map app
   Data: window.LPC_BUILDINGS, window.LPC_STATS (from data.js) */

const B = window.LPC_BUILDINGS;
const STATS = window.LPC_STATS;

// ---- era color ramp ----
const ERAS = [
  { max: 1849, label: "Before 1850", c: "#394882" },
  { max: 1879, label: "1850–1879", c: "#217ebe" },
  { max: 1899, label: "1880–1899", c: "#2fae9b" },
  { max: 1919, label: "1900–1919", c: "#dde44c" },
  { max: 1939, label: "1920–1939", c: "#ff7c53" },
  { max: 9999, label: "1940 and later", c: "#e7466d" },
];
const UNKNOWN_C = "#b8b8bd";
function eraColor(yr) {
  if (!yr) return UNKNOWN_C;
  for (const e of ERAS) if (yr <= e.max) return e.c;
  return UNKNOWN_C;
}

// ---- state ----
const state = {
  q: "",
  boros: new Set(),
  yrMin: 1650,
  yrMax: 2016,
  style: "",
  use: "",
  arch: "",
  wd: false,
};

// ---- map ----
const map = L.map("map", { preferCanvas: true, zoomControl: true }).setView([40.715, -73.96], 11);
L.tileLayer("https://cartodb-basemaps-{s}.global.ssl.fastly.net/light_all/{z}/{x}/{y}.png?key=cb1_2r82_1_ae4e70b6166057bc41b89638", {
  attribution: '&copy; OpenStreetMap, &copy; CARTO',
  subdomains: "abcd", maxZoom: 19,
}).addTo(map);

const cluster = L.markerClusterGroup({
  chunkedLoading: true,
  maxClusterRadius: 50,
  spiderfyOnMaxZoom: true,
  iconCreateFunction(c) {
    const n = c.getChildCount();
    const size = n < 50 ? 34 : n < 500 ? 42 : 52;
    return L.divIcon({
      html: `<div style="background:rgba(57,72,130,0.85);color:#fff;border:2px solid #fff;border-radius:50%;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,0.3)"><span class="markercluster-count">${n}</span></div>`,
      className: "", iconSize: [size, size],
    });
  },
});
map.addLayer(cluster);

// ---- Wikidata "beyond landmarks" overlay ----
const WD = window.WD_BUILDINGS || [];
const wdCluster = L.markerClusterGroup({
  chunkedLoading: true, maxClusterRadius: 45,
  iconCreateFunction(c) {
    const n = c.getChildCount();
    const size = n < 25 ? 30 : 38;
    return L.divIcon({
      html: `<div style="background:rgba(231,70,109,0.88);color:#fff;border:2px solid #fff;border-radius:50%;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center"><span class="markercluster-count">${n}</span></div>`,
      className: "", iconSize: [size, size],
    });
  },
});

function wdPopup(b) {
  const rows = [];
  if (b.st) rows.push(["Style", b.st]);
  if (b.yr) rows.push(["Built", b.yr]);
  const dl = rows.map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join("");
  const archLinkHtml = b.awp
    ? `<a href="${b.awp}" target="_blank" rel="noopener" style="font-size:11px;font-weight:700;color:#217ebe;text-transform:uppercase;letter-spacing:0.04em;display:inline-block;margin-top:4px">Architect on Wikipedia →</a>`
    : "";
  const bLink = b.wp ? `<a class="more" href="${b.wp}" target="_blank" rel="noopener">This building on Wikipedia →</a>` : "";
  return `<div class="pop"><div class="pad">
    <h3>${esc(b.nm)}</h3>
    <div class="arch"><div class="role">Architect</div><div class="who">${esc(b.ar)}</div>${archLinkHtml}</div>
    ${dl ? `<dl>${dl}</dl>` : ""}
    <span class="tag" style="border-color:#e7466d;color:#e7466d">Beyond LPC landmarks · source: Wikidata</span>
    ${bLink}
  </div></div>`;
}

function makeWdMarker(b) {
  const m = L.circleMarker([b.lat, b.lon], {
    radius: 6, weight: 2.5, color: "#e7466d", fillColor: "#fff", fillOpacity: 1,
  });
  m.bindPopup(() => wdPopup(b), { maxWidth: 300 });
  return m;
}

function renderWd() {
  wdCluster.clearLayers();
  buildLegend();
  if (!state.wd) { if (map.hasLayer(wdCluster)) map.removeLayer(wdCluster); return; }
  if (!map.hasLayer(wdCluster)) map.addLayer(wdCluster);
  const archKey = state.arch ? nkey(state.arch) : "";
  const qn = state.q ? state.q.replace(/\s+and\s+/g, " & ") : "";
  const ms = [];
  for (const b of WD) {
    if (qn) { const hay = (b.nm + " " + b.ar).toLowerCase().replace(/\s+and\s+/g, " & "); if (!hay.includes(qn)) continue; }
    if (archKey) {
      const hit = b.ar.split(";").some((a) => nkey(a) === archKey);
      if (!hit) continue;
    }
    ms.push(makeWdMarker(b));
  }
  wdCluster.addLayers(ms);
}

function esc(s) {
  return (s || "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

// canonical architect name (collapsed variants) used for grouping/search/links;
// b.ar keeps the full original attribution for display.
function canonOf(b) { return b.arc || b.ar || ""; }

const ARCH_LINKS = window.ARCH_LINKS || {};
// light normalization key so LPC "Warren & Wetmore" matches Wikidata "Warren and Wetmore"
function nkey(s) {
  return (s || "").toLowerCase().replace(/\s+and\s+/g, " & ").replace(/[^a-z0-9& ]/g, "").replace(/\s+/g, " ").trim();
}
// index links by normalization key too, to bridge &/and and punctuation differences
const ARCH_LINKS_NK = {};
for (const k in ARCH_LINKS) { const nk = nkey(k); if (!(nk in ARCH_LINKS_NK)) ARCH_LINKS_NK[nk] = ARCH_LINKS[k]; }
function archLink(name) {
  if (!name) return "";
  const v = ARCH_LINKS[name] || ARCH_LINKS_NK[nkey(name)];
  if (v) return { url: v, verified: true };
  return { url: "https://en.wikipedia.org/w/index.php?search=" + encodeURIComponent(name + " architect"), verified: false };
}

const UNKNOWN_VALS = new Set(["not determined", "undetermined", "unknown", "none", "n/a"]);
function known(v) { return v && !UNKNOWN_VALS.has(v.toLowerCase()) ? v : ""; }

function popupHtml(b) {
  const st = known(b.st), st2 = known(b.st2), us = known(b.us), bt = known(b.bt), mt = known(b.mt), ow = known(b.ow);
  const rows = [];
  if (st) rows.push(["Style", st + (st2 ? `, ${st2}` : "")]);
  if (us) rows.push(["Original use", us]);
  if (bt && bt !== us) rows.push(["Type", bt]);
  if (mt) rows.push(["Material", mt]);
  if (ow) rows.push(["Owner / developer", ow]);
  if (b.bo) rows.push(["Borough", b.bo]);
  const dl = rows.map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join("");
  let archBlock;
  if (b.ar) {
    const cn = canonOf(b);
    const lk = archLink(cn);
    const linkHtml = `<a href="${lk.url}" target="_blank" rel="noopener" style="font-size:11px;font-weight:700;color:#217ebe;text-transform:uppercase;letter-spacing:0.04em;display:inline-block;margin-top:4px">${lk.verified ? "Wikipedia →" : "Search Wikipedia →"}</a>`;
    archBlock = `<div class="arch"><div class="role">Architect / builder</div><div class="who">${esc(b.ar)}</div>${linkHtml}${
      b.aa && b.aa.length ? `<div class="role" style="margin-top:6px">Later alterations</div><div style="font-size:13px;font-weight:700">${esc(b.aa.join("; "))}</div>` : ""
    }</div>`;
  } else {
    archBlock = `<div class="arch"><div class="role">Architect / builder</div><div style="font-size:13px;color:#707175">Not attributed in LPC records</div></div>`;
  }
  const tag = b.lm ? `<span class="tag">Individual landmark</span>` : (b.hd ? `<span class="tag">${esc(b.hd)}</span>` : "");
  const search = encodeURIComponent((b.ad || "") + " New York");
  return `<div class="pop"><div class="pad">
    <h3>${esc(b.nm || b.lm || b.ad || "Designated building")}</h3>
    <div class="yr">${esc(b.dt || (b.yr ? String(b.yr) : "Date undetermined"))}${b.ad && (b.nm || b.lm) ? " · " + esc(b.ad) : ""}</div>
    ${archBlock}
    ${dl ? `<dl>${dl}</dl>` : ""}
    ${tag}
    <a class="more" href="https://www.google.com/search?q=${search}" target="_blank" rel="noopener">Look up this building →</a>
  </div></div>`;
}

function makeMarker(b) {
  const m = L.circleMarker([b.lat, b.lon], {
    radius: 5, weight: 1, color: "#fff", fillColor: eraColor(b.yr), fillOpacity: 0.9,
  });
  m.bindPopup(() => popupHtml(b), { maxWidth: 300 });
  m._b = b;
  return m;
}

// ---- filtering ----
function matches(b) {
  if (state.boros.size && !state.boros.has(b.bo)) return false;
  if (b.yr) { if (b.yr < state.yrMin || b.yr > state.yrMax) return false; }
  else if (state.yrMin > 1650 || state.yrMax < 2016) return false; // hide unknown-year when range narrowed
  if (state.style && b.st !== state.style) return false;
  if (state.use && b.us !== state.us) return false;
  if (state.arch && canonOf(b) !== state.arch) return false;
  if (state.q) {
    const q = state.q;
    const hay = [b.ar, b.arc, (b.aa || []).join(" "), b.ad, b.nm, b.lm, b.ow, b.hd].join(" ").toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

let lastFiltered = [];
function refresh() {
  const filtered = B.filter(matches);
  lastFiltered = filtered;
  cluster.clearLayers();
  const markers = filtered.map(makeMarker);
  cluster.addLayers(markers);

  // stats
  const archSet = new Set();
  let ymin = 9999, ymax = 0;
  for (const b of filtered) {
    if (b.ar) archSet.add(canonOf(b));
    if (b.yr) { if (b.yr < ymin) ymin = b.yr; if (b.yr > ymax) ymax = b.yr; }
  }
  document.getElementById("s-buildings").textContent = filtered.length.toLocaleString();
  document.getElementById("s-arch").textContent = archSet.size.toLocaleString();
  document.getElementById("s-span").textContent = ymax ? `${ymin}–${ymax}` : "—";

  renderArchList(filtered);
  renderWd();
}

// ---- architect spotlight ----
function renderArchList(filtered) {
  // when an architect is selected, keep showing the full ranking (not just that one)
  const base = state.arch ? B.filter((b) => matchesExceptArch(b)) : filtered;
  const counts = {};
  for (const b of base) if (b.ar) { const k = canonOf(b); counts[k] = (counts[k] || 0) + 1; }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30);
  const maxN = top.length ? top[0][1] : 1;
  const el = document.getElementById("arch-list");
  el.innerHTML = top.map(([nm, n]) =>
    `<div class="arch-row ${state.arch === nm ? "on" : ""}" data-arch="${esc(nm)}">
       <div style="flex:1;min-width:0"><div class="nm">${esc(nm)}</div><div class="bar" style="width:${Math.max(8, (n / maxN) * 100)}%"></div></div>
       <div class="ct">${n}</div>
     </div>`).join("") || `<div style="padding:10px;font-size:12px;color:#707175">No named architects in this selection.</div>`;
  el.querySelectorAll(".arch-row").forEach((row) => {
    row.onclick = () => {
      const a = row.getAttribute("data-arch");
      state.arch = state.arch === a ? "" : a;
      afterArchChange();
    };
  });
}
function matchesExceptArch(b) {
  const saved = state.arch; state.arch = ""; const r = matches(b); state.arch = saved; return r;
}
function afterArchChange() {
  refresh();
  renderSpotInfo();
  if (state.arch && lastFiltered.length) fitTo(lastFiltered);
}

function renderSpotInfo() {
  const el = document.getElementById("spot-info");
  if (!state.arch) { el.style.display = "none"; return; }
  const works = B.filter((b) => canonOf(b) === state.arch);
  const yrs = works.map((b) => b.yr).filter(Boolean).sort((a, b) => a - b);
  const styles = [...new Set(works.map((b) => b.st).filter((s) => s && s !== "Not determined"))].slice(0, 4);
  const boros = [...new Set(works.map((b) => b.bo).filter(Boolean))];
  const lk = archLink(state.arch);
  el.style.display = "block";
  el.innerHTML = `<span class="x" id="spot-x">×</span>
    <div class="nm">${esc(state.arch)}</div>
    <div class="det">${works.length} designated building${works.length !== 1 ? "s" : ""}${yrs.length ? ` · ${yrs[0]}–${yrs[yrs.length - 1]}` : ""}<br>
    ${boros.join(", ")}${styles.length ? `<br>${styles.join(" · ")}` : ""}
    <br><a href="${lk.url}" target="_blank" rel="noopener" style="color:#dde44c;font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:0.04em">${lk.verified ? "Wikipedia →" : "Search Wikipedia →"}</a></div>`;
  document.getElementById("spot-x").onclick = () => { state.arch = ""; afterArchChange(); };
}

function fitTo(list) {
  if (!list.length) return;
  const b = L.latLngBounds(list.map((d) => [d.lat, d.lon]));
  map.fitBounds(b.pad(0.15), { maxZoom: 15 });
}

// ---- controls wiring ----
function buildBoroChips() {
  const el = document.getElementById("boro-chips");
  const order = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
  el.innerHTML = order.map((b) => `<div class="chip" data-boro="${b}">${b}</div>`).join("");
  el.querySelectorAll(".chip").forEach((c) => {
    c.onclick = () => {
      const b = c.getAttribute("data-boro");
      if (state.boros.has(b)) { state.boros.delete(b); c.classList.remove("on"); }
      else { state.boros.add(b); c.classList.add("on"); }
      refresh();
    };
  });
}

function buildSelect(id, items) {
  const sel = document.getElementById(id);
  items.forEach(([v, n]) => {
    const o = document.createElement("option");
    o.value = v; o.textContent = `${v} (${n.toLocaleString()})`;
    sel.appendChild(o);
  });
}

function buildLegend() {
  const el = document.getElementById("legend");
  let html = `<div class="lt">Landmark era (LPC)</div>` +
    ERAS.map((e) => `<div class="row"><span class="sw" style="background:${e.c}"></span>${e.label}</div>`).join("") +
    `<div class="row"><span class="sw" style="background:${UNKNOWN_C}"></span>Undetermined</div>`;
  if (state.wd) {
    html += `<div class="lt" style="margin-top:8px">Beyond landmarks</div>` +
      `<div class="row"><span class="sw" style="background:#fff;border:2.5px solid #e7466d"></span>Wikidata building</div>`;
  }
  el.innerHTML = html;
}

function init() {
  buildBoroChips();
  buildLegend();

  // style + use dropdowns from data
  const styleCount = {}, useCount = {};
  for (const b of B) {
    if (b.st && b.st !== "Not determined" && b.st !== "None") styleCount[b.st] = (styleCount[b.st] || 0) + 1;
    if (b.us) useCount[b.us] = (useCount[b.us] || 0) + 1;
  }
  buildSelect("style-sel", Object.entries(styleCount).sort((a, b) => b[1] - a[1]).slice(0, 40));
  buildSelect("use-sel", Object.entries(useCount).sort((a, b) => b[1] - a[1]).slice(0, 30));

  document.getElementById("style-sel").onchange = (e) => { state.style = e.target.value; refresh(); };
  document.getElementById("use-sel").onchange = (e) => { state.use = e.target.value; refresh(); };

  const sIn = document.getElementById("search");
  let t;
  sIn.oninput = (e) => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim().toLowerCase(); refresh(); }, 200); };

  const yMin = document.getElementById("yr-min"), yMax = document.getElementById("yr-max"), yOut = document.getElementById("yr-out");
  function syncYears() {
    let lo = +yMin.value, hi = +yMax.value;
    if (lo > hi) { [lo, hi] = [hi, lo]; }
    state.yrMin = lo; state.yrMax = hi;
    yOut.textContent = `${lo}–${hi}`;
  }
  let yt;
  [yMin, yMax].forEach((s) => s.oninput = () => { syncYears(); clearTimeout(yt); yt = setTimeout(refresh, 120); });

  document.getElementById("arch-clear").onclick = () => { state.arch = ""; afterArchChange(); };

  document.getElementById("wd-count").textContent = `(${WD.length.toLocaleString()})`;
  document.getElementById("wd-toggle").onchange = (e) => { state.wd = e.target.checked; renderWd(); };

  document.getElementById("btn-reset").onclick = () => {
    state.q = ""; state.boros.clear(); state.style = ""; state.use = ""; state.arch = ""; state.wd = false;
    state.yrMin = 1650; state.yrMax = 2016;
    document.getElementById("wd-toggle").checked = false;
    sIn.value = ""; yMin.value = 1650; yMax.value = 2016; yOut.textContent = "1650–2016";
    document.getElementById("style-sel").value = ""; document.getElementById("use-sel").value = "";
    document.querySelectorAll("#boro-chips .chip").forEach((c) => c.classList.remove("on"));
    renderSpotInfo();
    map.setView([40.715, -73.96], 11);
    refresh();
  };

  document.getElementById("btn-random").onclick = () => {
    const pool = lastFiltered.length ? lastFiltered : B;
    const b = pool[Math.floor(Math.random() * pool.length)];
    map.setView([b.lat, b.lon], 17, { animate: true });
    const m = makeMarker(b);
    setTimeout(() => { cluster.addLayer(m); m.openPopup(); }, 350);
  };

  refresh();
}

init();
