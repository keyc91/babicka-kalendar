"use strict";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;

/* ---------- Datum ---------- */
const DNY = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
const MESICE = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];
const MESICE_2 = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const keyDate = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => dayKey(new Date());
const MESICE_6 = ["lednu", "únoru", "březnu", "dubnu", "květnu", "červnu", "červenci", "srpnu", "září", "říjnu", "listopadu", "prosinci"];
const inMonth = (d) => `v\u00a0${MESICE_6[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`;
const count = (n, one, few, many) => `${n} ${n === 1 ? one : n < 5 ? few : many}`;
const longDate = (d) => `${DNY[d.getDay()]} ${d.getDate()}. ${MESICE_2[d.getMonth()]}`;
const isRed = (d) => d.getDay() === 0 || !!svatek(d);
function weekday(key) {
  const y = new Date(); y.setDate(y.getDate() - 1);
  const name = DNY[keyDate(key).getDay()];
  return key === today() ? `dnes, ${name}` : key === dayKey(y) ? `včera, ${name}` : name;
}

/* ---------- Uložené fotky (IndexedDB) ---------- */
let db, photos = [];
const urls = new Map();
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDb() {
  const r = indexedDB.open("kalendar", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("photos", { keyPath: "id" });
  return req(r);
}
function write(fn) {
  return new Promise((ok, no) => {
    const t = db.transaction("photos", "readwrite");
    fn(t.objectStore("photos"));
    t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
  });
}
// Fotka se ukládá jako ArrayBuffer: starší Safari má s Bloby v databázi potíže.
const save = (p) => write((s) => s.put(p));
const url = (p) => {
  if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(new Blob([p.data], { type: "image/jpeg" })));
  return urls.get(p.id);
};
const alive = () => photos.filter((p) => !p.deleted);
const ofDay = (key) => alive().filter((p) => p.day === key).sort((a, b) => a.time - b.time);

/* ---------- Místo ---------- */
function placeText(list) {
  const named = list.filter((p) => p.place);
  const full = [...new Set(named.map((p) => p.place.full))];
  if (full.length < 2) return full[0] || "";
  const towns = [...new Set(named.map((p) => p.place.town))];
  return towns.length === 1 ? towns[0] : `${towns.slice(0, -1).join(", ")} a ${towns.at(-1)}`;
}
async function findPlace(p) {
  // Zaokrouhleno asi na 100 metrů: na název čtvrti to stačí a přesná poloha se nikam neposílá.
  const q = new URLSearchParams({ format: "jsonv2", zoom: 16, "accept-language": "cs", lat: p.lat.toFixed(3), lon: p.lon.toFixed(3) });
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${q}`);
  if (!r.ok) throw new Error(r.status);
  const a = (await r.json()).address;
  if (!a) return null;
  const town = a.city || a.town || a.village || a.municipality || a.county || a.state || a.country;
  if (!town) return null;
  const part = [a.suburb, a.quarter, a.neighbourhood, a.hamlet].find((x) => x && !x.startsWith(town));
  const second = a.country_code !== "cz" && a.country !== town ? a.country : part;
  return { town, full: second && second !== town ? `${town}, ${second}` : town };
}
// Napsané místo na mapě. Radši žádný špendlík než špatný ("doma" je i okres v Nigérii).
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const searched = new Map();
async function searchPlace(text) {
  const q = new URLSearchParams({ format: "jsonv2", limit: 5, addressdetails: 1, "accept-language": "cs", q: text });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`);
  if (!r.ok) throw new Error(r.status);
  const want = plain(text), words = want.match(/[a-z0-9]{3,}/g) || [];
  const good = (await r.json()).filter((x) => {
    const near = ["cz", "sk"].includes(x.address?.country_code), full = plain(x.display_name);
    const fits = (x.name && want.includes(plain(x.name))) || (words.length && words.every((w) => full.includes(w)));
    return fits && x.importance >= (near ? 0.2 : 0.5);
  });
  const [a, ...rest] = good;
  if (!a) return null;
  // Víc stejně známých míst téhož jména (Lhota) = nevíme které.
  const unsure = rest.some((b) => b.name === a.name && a.importance - b.importance < 0.05
    && Math.hypot(a.lat - b.lat, (a.lon - b.lon) * 0.65) > 0.2);
  if (unsure) return null;
  // box = jak je místo velké (jih, sever, západ, východ); podle toho se přiblíží mapa.
  return { lat: +a.lat, lon: +a.lon, box: (a.boundingbox || [a.lat, a.lat, a.lon, a.lon]).map(Number) };
}

let naming = false;
async function nameplaces() {
  if (naming || !navigator.onLine) return;
  naming = true;
  try {
    // Hledá se pokaždé znovu, aby se nevynechala fotka přidaná během čekání.
    const tried = new Set();
    let p;
    while ((p = alive().find((x) => x.seek || (x.lat != null && !x.place && !tried.has(x.id))))) {
      if (p.seek) {
        const text = p.seek, known = searched.has(text);
        if (!known) searched.set(text, await searchPlace(text));
        const spot = searched.get(text);
        for (const x of photos.filter((x) => x.seek === text)) {
          delete x.seek;
          // Když je GPS z fotky uvnitř napsaného místa, je přesnější než jeho střed a zůstává.
          const [s, n, w, e] = spot?.box || [], m = 0.02;
          const inside = spot && x.gps && x.gps.lat >= s - m && x.gps.lat <= n + m && x.gps.lon >= w - m && x.gps.lon <= e + m;
          x.area = spot ? spot.box : null;
          if (spot && !inside) Object.assign(x, { lat: spot.lat, lon: spot.lon, guess: true });
          await save(x);
        }
        if (spot) render(true);
        if (known) continue;
      } else {
        tried.add(p.id);
        const place = await findPlace(p);
        if (place) {
          p.found = place;
          p.place ??= place; // co mezitím napsala sama, to platí
          await save(p); render(true);
        }
      }
      await new Promise((r) => setTimeout(r, 1100)); // služba dovoluje jeden dotaz za sekundu
    }
  } catch { /* zkusí se znovu při dalším otevření */ }
  naming = false;
}
const here = () => new Promise((ok) => {
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition((g) => ok(g.coords), () => ok(null), { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
});

// Které dlaždice mapy a kam špendlíky, aby se do W × H vešla všechna místa.
function mapLayout(list, W, H) {
  // Fotky ze stejného místa (asi do 10 metrů) mají jeden společný špendlík.
  const pts = [...new Map(list.filter((p) => p.lat != null).map((p) => [p.lat.toFixed(4) + p.lon.toFixed(4), p])).values()];
  if (!pts.length) return null;
  const at = (p, z) => {
    const n = 256 * 2 ** z, s = Math.sin((p.lat * Math.PI) / 180);
    return [((p.lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  };
  const span = (ps, z) => {
    const c = ps.map((p) => at(p, z)), xs = c.map((i) => i[0]), ys = c.map((i) => i[1]);
    return [[Math.min(...xs), Math.max(...xs)], [Math.min(...ys), Math.max(...ys)]];
  };
  const big = (s, mw, mh) => s[0][1] - s[0][0] > mw || s[1][1] - s[1][0] > mh;
  let z = 15;
  while (z > 1 && big(span(pts, z), W - 80, H - 90)) z--;
  let [w, h] = span(pts, z);
  // Napsala jen "Brno": oddálit, aby bylo vidět celé město, ne jedna ulice.
  const corners = list.filter((p) => p.area && p.lat != null).flatMap((p) => [{ lat: p.area[0], lon: p.area[2] }, { lat: p.area[1], lon: p.area[3] }]);
  if (corners.length) {
    const all = [...pts, ...corners];
    let far = z;
    while (far > 5 && big(span(all, far), W * 1.15, H * 1.15)) far--;
    z = far;
    // Země se zámořím by mapu posunula mimo; tam zůstane uprostřed špendlík.
    [w, h] = span(big(span(all, z), W * 1.15, H * 1.15) ? pts : all, z);
  }
  const left = (w[0] + w[1] - W) / 2, top = (h[0] + h[1] - H) / 2 - 15, tiles = [], n = 2 ** z;
  for (let x = Math.floor(left / 256); x * 256 < left + W; x++)
    for (let y = Math.max(0, Math.floor(top / 256)); y * 256 < top + H && y < n; y++)
      tiles.push({ src: `https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png`, x: x * 256 - left, y: y * 256 - top });
  const project = (p) => { const c = at(p, z); return [c[0] - left, c[1] - top]; };
  return { tiles, project, pins: pts.map(project) };
}
// Se zapnutými počty jsou místo špendlíků kolečka: kolik dní na tom místě byla.
function mapHtml(list, H = 200, counts = false) {
  const m = mapLayout(list, Math.min(innerWidth, 560) - 32, H);
  if (!m) return "";
  const spots = [];
  if (counts) for (const p of list.filter((p) => p.lat != null)) {
    const [x, y] = m.project(p);
    let s = spots.find((s) => Math.hypot(s.x - x, s.y - y) < 46); // blízká místa by se překrývala
    if (!s) spots.push((s = { x, y, days: new Set() }));
    s.days.add(p.day);
  }
  return `<div class="map" style="height:${H}px" role="img" aria-label="Mapa: ${esc(placeText(list) || "místo focení")}">
    ${m.tiles.map((i) => `<img alt="" crossorigin="anonymous" src="${i.src}" style="left:${i.x}px;top:${i.y}px" onerror="this.remove()">`).join("")}
    ${spots.map((s) => `<b class="count" style="left:${s.x}px;top:${s.y}px">${s.days.size}</b>`).join("")}
    ${counts ? "" : m.pins.map((c) => `<svg class="pin" aria-hidden="true" style="left:${c[0]}px;top:${c[1]}px"><use href="#i-pin"/></svg>`).join("")}
    <small>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a></small></div>`;
}

/* ---------- Přidání fotky ---------- */
function loadImage(src, cors) {
  return new Promise((ok, no) => { const i = new Image(); if (cors) i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = src; });
}
const toJpeg = (canvas, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("jpeg"))), "image/jpeg", q));
async function shrink(file) {
  const u = URL.createObjectURL(file);
  try {
    const img = await loadImage(u);
    const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return { data: await (await toJpeg(c, 0.87)).arrayBuffer(), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(u); }
}
async function addFiles(files, fromCamera) {
  files = [...files];
  if (!files.length) return;
  say("Ukládám…");
  const added = [];
  let failed = 0;
  for (const file of files) {
    try {
      const gps = await exifr.gps(file).catch(() => null);
      const meta = await exifr.parse(file, ["DateTimeOriginal", "CreateDate"]).catch(() => null);
      const now = Date.now();
      let taken = +(meta?.DateTimeOriginal || meta?.CreateDate || NaN);
      if (!(taken > Date.UTC(1990, 0) && taken < now + 864e5)) taken = NaN;
      const fresh = fromCamera || Math.abs(now - taken) < 3 * 60e3;
      const time = fromCamera || !taken ? now : taken;
      const p = { id: `${now}-${Math.random().toString(36).slice(2, 8)}`, time, day: dayKey(new Date(time)), ...(await shrink(file)) };
      if (Number.isFinite(gps?.latitude) && Number.isFinite(gps?.longitude) && (gps.latitude || gps.longitude)) { p.lat = gps.latitude; p.lon = gps.longitude; }
      await save(p);
      photos.push(p); added.push({ p, fresh });
    } catch (e) { console.error(e); failed++; }
  }
  const sayFailed = () => say(failed === 1 ? "Jednu fotku se nepodařilo uložit. Zkuste ji přidat znovu." : "Některé fotky se nepodařilo uložit. Zkuste je přidat znovu.", { label: "Rozumím" });
  say("");
  if (!added.length) return sayFailed();
  navigator.storage?.persist?.();

  // Ukázat den, ke kterému fotka patří, ať je hned vidět, kde skončila.
  const days = [...new Set(added.map((a) => a.p.day))].sort();
  await go(days.includes(today()) ? "dnes" : `den/${days.at(-1)}`);
  if (failed) sayFailed();
  const elsewhere = days.filter((d) => d !== today());
  if (elsewhere.length && !failed) {
    say(days.length > 1 ? `Některé fotky jsou z jiných dnů. Najdete je v Moje dny: ${elsewhere.map((d) => {
        const k = keyDate(d), n = added.filter((a) => a.p.day === d).length;
        return `${k.getDate()}. ${MESICE_2[k.getMonth()]} (${count(n, "fotka", "fotky", "fotek")})`;
      }).join(", ")}.`
      : `${added.length === 1 ? "Fotka je uložená" : "Fotky jsou uložené"} u dne, kdy ${added.length === 1 ? "byla vyfocená" : "byly vyfocené"}: ${longDate(keyDate(days[0]))}.`, { label: "Rozumím" });
  }
  setTimeout(() => document.querySelector(`[data-photo="${added[0].p.id}"]`)?.scrollIntoView({ block: "nearest" }), 60);

  const missing = added.filter((a) => a.fresh && a.p.lat == null);
  if (missing.length) {
    const g = await here();
    if (g) {
      for (const { p } of missing) {
        p.gps = { lat: g.latitude, lon: g.longitude };
        if (p.lat == null) Object.assign(p, p.gps);
        await save(p);
      }
      render(true);
    }
  }
  nameplaces();
}

/* ---------- Obrázek dne na poslání ---------- */
let card = { sig: "", file: null, job: null };
function prepareCard(key) {
  const list = ofDay(key);
  const sig = [key, navigator.onLine, ...list.map((p) => [p.id, p.lat, p.place?.full, p.area])].join();
  if (card.sig === sig) return card.job;
  const mine = (card = { sig, file: null, job: null });
  mine.job = drawCard(key, list).then((b) => (mine.file = new File([b], `${key}.jpg`, { type: "image/jpeg" })));
  mine.job.catch(() => { if (card === mine) card.sig = ""; });
  return mine.job;
}
// Rozdělí fotky do řad přes celou šířku tak, aby se žádná neořízla. Hledá řady co nejblíž výšce `ideal`.
function photoRows(list, W, gap, ideal) {
  const best = [{ cost: 0 }];
  for (let end = 1; end <= list.length; end++) {
    let ratio = 0;
    for (let from = end - 1; from >= 0; from--) {
      ratio += list[from].w / list[from].h;
      const h = (W - gap * (end - from - 1)) / ratio, cost = best[from].cost + (h - ideal) ** 2;
      if (!best[end] || cost < best[end].cost) best[end] = { cost, from, h };
    }
  }
  const rows = [];
  for (let end = list.length; end; end = best[end].from) rows.unshift({ items: list.slice(best[end].from, end), h: best[end].h });
  return rows;
}
async function drawMap(list, W, H, zoom) {
  const m = mapLayout(list, W / zoom, H / zoom);
  if (!m) return null;
  const late = new Promise((ok) => setTimeout(ok, 5000));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#dfe6ea"; x.fillRect(0, 0, W, H); x.scale(zoom, zoom);
  const imgs = await Promise.all(m.tiles.map((i) => Promise.race([loadImage(i.src, true).catch(() => null), late])));
  if (!imgs.some(Boolean)) return null; // bez internetu se obejde bez mapy
  imgs.forEach((im, i) => im && x.drawImage(im, m.tiles[i].x, m.tiles[i].y, 256.5, 256.5));
  const pin = new Path2D("M12 21.5C8 17 5.5 13.5 5.5 10a6.500 6.500 0 0 1 13 0c0 3.500-2.500 7-6.500 11.500z");
  for (const [px, py] of m.pins) {
    x.save(); x.translate(px - 24, py - 43); x.scale(2, 2);
    x.fillStyle = "#c4201d"; x.strokeStyle = "#fff"; x.lineWidth = 1.6; x.fill(pin); x.stroke(pin);
    x.fillStyle = "#fff"; x.beginPath(); x.arc(12, 10, 2.4, 0, 7); x.fill(); x.restore();
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.font = "500 22px Text"; const text = "© OpenStreetMap", tw = x.measureText(text).width;
  x.fillStyle = "#fff"; x.fillRect(W - tw - 20, H - 34, tw + 20, 34);
  x.fillStyle = "#16202b"; x.fillText(text, W - tw - 10, H - 10);
  return c;
}
async function drawCard(key, list) {
  await Promise.all([document.fonts.load("700 50px Text", "aě"), document.fonts.load("500 50px Text", "aě")]);
  const W = 1080, G = 10;
  const [map, ...imgs] = await Promise.all([drawMap(list, W, 440, 1.5), ...list.map((p) => loadImage(url(p)))]);
  const place = placeText(list), date = `${longDate(keyDate(key))} ${key.slice(0, 4)}`;
  const mapH = map ? map.height : 0, textH = place ? 190 : 110;
  // Čím víc fotek, tím menší řady, aby obrázek nebyl nekonečný. Vejdou se ale všechny.
  const limit = Math.min(1900, 1150 + 40 * Math.max(0, list.length - 6)), items = imgs.map((im) => ({ im, w: im.naturalWidth, h: im.naturalHeight }));
  let rows, area, ideal = 640;
  do {
    rows = photoRows(items, W, G, ideal).map((r) => ({ ...r, h: Math.min(r.h, limit) }));
    area = rows.reduce((sum, r) => sum + r.h, G * (rows.length - 1));
  } while (area > limit && (ideal -= 20) > 60);
  const c = document.createElement("canvas"); c.width = W; c.height = Math.round(mapH + textH + area);
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, W, c.height);
  if (map) x.drawImage(map, 0, 0);
  const line = (text, weight, size, y) => {
    do x.font = `${weight} ${size}px Text`; while (x.measureText(text).width > W - 80 && (size -= 2) > 40);
    x.fillText(text, 40, y, W - 80);
  };
  x.fillStyle = "#16202b";
  if (place) line(place, 700, 84, mapH + 95);
  line(date, 500, 44, mapH + textH - 36);
  let y = mapH + textH;
  for (const r of rows) {
    const widths = r.items.map((i) => (i.w / i.h) * r.h);
    let bx = (W - widths.reduce((a, b) => a + b, G * (widths.length - 1))) / 2;
    r.items.forEach((i, n) => { x.drawImage(i.im, bx, y, widths[n], r.h); bx += widths[n] + G; });
    y += r.h + G;
  }
  return toJpeg(c, 0.88);
}
async function sendDay(key) {
  try {
    const job = prepareCard(key);
    const file = card.file || (await job);
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = `kalendar-${file.name}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    say("Obrázek je uložený ve stažených souborech. Odtud ho můžete poslat.", { label: "Rozumím" });
  } catch (e) {
    if (e.name === "AbortError") return; // nabídku zavřela sama
    console.error(e);
    say("Nepodařilo se to odeslat. Klepněte znovu na Poslat přes WhatsApp.", { label: "Rozumím" });
  }
}

/* ---------- Obrazovky ---------- */
const route = () => (location.hash.replace(/^#\/?/, "") || "dnes").split("/");
// Hotovo, až když je nová obrazovka vykreslená (teprve pak na ní jde ukázat zpráva).
const go = (r) => new Promise((ok) => {
  if (route().join("/") === r) { render(true); return ok(); }
  addEventListener("hashchange", () => ok(), { once: true });
  location.hash = `/${r}`;
});

const tabs = (now) => `<nav class="tabs" aria-label="Kde jsem">
  <button data-go="dnes" ${now === "dnes" ? 'aria-current="page"' : ""}>Dnes</button>
  <button data-go="dny" ${now === "dny" ? 'aria-current="page"' : ""}>Moje dny</button></nav>`;
const back = (to, text) => `<button class="back" data-go="${to}">${icon("back")}${text}</button>`;
const where = (p) => p.place
  ? `<button class="where" data-do="place" data-id="${p.id}">${icon("pin")}<span>${esc(p.place.full)}</span><u>Opravit</u></button>`
  : `<button class="where ask" data-do="place" data-id="${p.id}">${icon("pin")}<u>Napsat, kde to bylo</u></button>`;
const addBtn = `<button class="btn add" data-do="add">${icon("camera")}Přidat fotku</button>`;
const sendBtn = (key) => `<button class="btn plain" data-do="send" data-key="${key}">${icon("send")}Poslat přes WhatsApp</button>`;

function leaf(key) {
  const d = keyDate(key), s = svatek(d), j = jmeniny(d);
  return `<section class="leaf ${isRed(d) ? "red" : ""}">
    <h1><span class="weekday">${DNY[d.getDay()]}</span><div class="number">${d.getDate()}</div>
    <span class="month">${MESICE_2[d.getMonth()]} ${d.getFullYear()}</span></h1>
    ${s ? `<p class="holiday">${s}</p>` : ""}${j ? `<p class="name">Svátek má ${j}</p>` : ""}</section>`;
}
// Den s fotkami: nahoře kde to bylo, pod tím fotky v mřížce.
function dayView(key) {
  const list = ofDay(key), d = keyDate(key), missing = list.filter((p) => !p.place);
  const place = placeText(list), names = [...new Set(list.filter((p) => p.place).map((p) => p.place.full))];
  const single = names.length === 1 && !missing.length;
  const edit = (ps, text) => `<button class="edit" data-do="place" data-id="${ps.map((p) => p.id).join()}">${text}</button>`;
  return `<section class="spot">${mapHtml(list)}
    ${place ? `<h1 class="where">${icon("pin")}<span>${esc(place)}</span></h1>` : ""}
    <p class="date ${isRed(d) ? "red" : ""}">${longDate(d)}</p>
    ${single ? edit(list, "Opravit místo") : names.map((n) => edit(list.filter((p) => p.place?.full === n), `<span>${esc(n)}</span><u>Opravit</u>`)).join("")}
    ${missing.length ? edit(missing, place ? "Napsat místo u ostatních fotek" : "Napsat, kde to bylo") : ""}</section>
    <div class="grid">${photoRows(list, Math.min(innerWidth, 560) - 32, 10, 180).map((r) => {
      const ratio = r.items.reduce((sum, p) => sum + p.w / p.h, 0);
      return `<div style="max-width:${Math.round(420 * ratio)}px">${r.items.map((p) => `<button class="open" style="flex:${p.w / p.h} 1 0;aspect-ratio:${p.w}/${p.h}" data-photo="${p.id}" data-go="fotka/${p.id}" aria-label="Zvětšit fotku"><img src="${url(p)}" alt=""></button>`).join("")}</div>`;
    }).join("")}</div>`;
}

// Souhrn měsíce: kde všude byla a kolik dní.
const ofMonth = (m) => alive().filter((p) => p.day.startsWith(`${m}-`));
function monthView(m) {
  const list = ofMonth(m).sort((a, b) => a.time - b.time), d = keyDate(`${m}-01`);
  const days = new Set(list.map((p) => p.day)), named = new Set(), towns = new Map();
  for (const p of list) {
    if (!p.place) continue;
    named.add(p.day);
    const town = p.place.town.split(",")[0].trim(), k = plain(town);
    if (!towns.has(k)) towns.set(k, { town, days: new Set() });
    towns.get(k).days.add(p.day);
  }
  const rows = [...towns.values()].sort((a, b) => b.days.size - a.days.size || a.town.localeCompare(b.town, "cs"));
  const dates = (set) => { const n = [...set].sort().map((k) => `${+k.slice(8)}.`); return `${n.length > 1 ? `${n.slice(0, -1).join(", ")} a ` : ""}${n.at(-1)} ${MESICE_2[d.getMonth()]}`; };
  const map = mapHtml(list, 320, true), unnamed = days.size - named.size;
  return `<section class="spot month">${map}
    <h1>Kde jsem byla ${inMonth(d)}</h1>
    <p class="sum">${[count(days.size, "den", "dny", "dní"), rows.length ? count(rows.length, "místo", "místa", "míst") : "", count(list.length, "fotka", "fotky", "fotek")].filter(Boolean).map((t) => `<span>${t.replace(" ", "&nbsp;")}</span>`).join("")}</p>
    ${map ? `<p class="hint">Číslo na mapě říká, kolik dní to bylo.</p>` : ""}
    ${rows.length ? `<ul>${rows.map((r) => `<li><span><strong>${esc(r.town)}</strong>${dates(r.days)}</span><b>${count(r.days.size, "den", "dny", "dní")}</b></li>`).join("")}</ul>` : ""}
    ${unnamed ? `<p class="hint">${unnamed === 1 ? "U jednoho dne" : `U ${unnamed} dnů`} není napsané místo.</p>` : ""}</section>`;
}

function daysList() {
  const keys = [...new Set(alive().map((p) => p.day))].sort().reverse();
  if (!keys.length) return `<p class="empty">Tady se budou ukládat dny s fotkami. První fotku přidáte na stránce Dnes.</p>`;
  let month = "", out = "";
  for (const key of keys) {
    const d = keyDate(key), list = ofDay(key), m = `${MESICE[d.getMonth()]} ${d.getFullYear()}`;
    if (m !== month) out += `<h2 class="monthname">${(month = m)}</h2>
      <button class="btn plain monthbtn" data-go="mesic/${key.slice(0, 7)}">${icon("pin")}Kde jsem byla ${inMonth(d)}</button>`;
    out += `<button class="day ${isRed(d) ? "red" : ""}" data-go="den/${key}"><img src="${url(list[0])}" alt="" loading="lazy">
      <span class="line"><span class="number">${d.getDate()}</span><span><span class="weekday">${weekday(key)}</span>
      <span class="place">${esc(placeText(list))}</span></span></span></button>`;
  }
  return out;
}

let shown = "", shownDay = "";
const scrolls = {};
function render(keep) {
  const [name, arg] = route(), at = scrollY;
  let top, page, dock = "", place = "days", key = null;
  const photo = name === "fotka" && alive().find((p) => p.id === arg);
  if (photo) {
    const isToday = photo.day === today();
    place = isToday ? "today" : "days";
    top = back(isToday ? "dnes" : `den/${photo.day}`, "Zpět");
    page = `<div class="photo"><img src="${url(photo)}" width="${photo.w}" height="${photo.h}" alt="Fotka, ${longDate(keyDate(photo.day))}">${where(photo)}</div>`;
    dock = `<button class="btn plain" data-do="delete" data-id="${photo.id}">${icon("bin")}Smazat fotku</button>`;
  } else if (name === "den" && ofDay(arg).length) {
    key = arg; top = back("dny", "Zpět na Moje dny");
    page = dayView(key); dock = sendBtn(key);
  } else if (name === "mesic" && ofMonth(arg).length) {
    top = back("dny", "Zpět na Moje dny"); page = monthView(arg);
  } else if (["dny", "den", "mesic"].includes(name)) {
    top = tabs("dny"); page = daysList();
  } else {
    key = today(); place = "today"; top = tabs("dnes");
    const list = ofDay(key);
    page = list.length ? dayView(key) : `${leaf(key)}<p class="empty">Dnes tu ještě není žádná fotka.</p>`;
    dock = addBtn + (list.length ? sendBtn(key) : "");
    if (!list.length) key = null;
  }
  document.documentElement.dataset.place = place;
  document.querySelector("meta[name=theme-color]").content = "#16202b";
  $("top").innerHTML = top; $("page").innerHTML = page; $("dock").innerHTML = dock;
  scrollTo(0, keep ? at : name === "dny" ? scrolls.dny || 0 : 0);
  shown = name; shownDay = today();
  if (key) prepareCard(key).catch(console.error);
}

let timer;
function say(text, action) {
  clearTimeout(timer);
  $("message").innerHTML = text ? `<span>${esc(text)}</span>${action ? `<button class="btn">${action.label}</button>` : ""}` : "";
  $("dock").hidden = !!text && !action; // jen během ukládání; jinak musí jít dál přidávat
  const b = $("message").querySelector("button");
  if (b) b.onclick = () => { say(""); action.run?.(); };
}

async function removePhoto(id) {
  const p = photos.find((x) => x.id === id), day = p.day;
  p.deleted = true; await save(p);
  const parent = day === today() ? "dnes" : ofDay(day).length ? `den/${day}` : "dny";
  await go(parent);
  const undo = { label: "Vrátit fotku zpět", run: async () => { delete p.deleted; await save(p); go(day === today() ? "dnes" : `den/${day}`); } };
  say("Fotka je smazaná.", undo);
  timer = setTimeout(() => say(""), 20000);
}

/* ---------- Místo napsané ručně ---------- */
let placeOf = [];
const placeNow = () => placeOf[0].place?.full || "";
function askPlace(ids) {
  placeOf = ids.split(",").map((id) => photos.find((p) => p.id === id));
  $("placeText").value = placeNow();
  $("place").showModal();
  $("placeText").focus();
}
async function savePlace() {
  const text = $("placeText").value.trim().replace(/\s+/g, " ");
  if (text === placeNow()) return;
  for (const p of placeOf) {
    // GPS z fotky se schová stranou, aby se k ní dalo vrátit; špendlík se pak hledá podle napsaného.
    if (p.lat != null && !p.guess) p.gps = { lat: p.lat, lon: p.lon };
    delete p.lat; delete p.lon; delete p.guess; delete p.area;
    if (p.gps) Object.assign(p, p.gps);
    if (text) p.seek = text; else delete p.seek;
    // Prázdné políčko = zpátky na místo zjištěné z fotky, pokud ho má.
    if (text) p.place = { town: text.split(",")[0].trim() || text, full: text };
    else if (p.found) p.place = p.found;
    else delete p.place;
    await save(p);
  }
  render(true);
  nameplaces();
}

/* ---------- Ovládání ---------- */
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-go], button[data-do]");
  if (!b) return;
  if (b.dataset.go) { if (route().join("/") === b.dataset.go) scrollTo(0, 0); else go(b.dataset.go); }
  else if (b.dataset.do === "add") {
    // iPhone po klepnutí sám nabídne foťák i galerii, vlastní nabídka by byla navíc.
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) $("gallery").click(); else $("choose").showModal();
  }
  else if (b.dataset.do === "send") sendDay(b.dataset.key);
  else if (b.dataset.do === "place") askPlace(b.dataset.id);
  else if (b.dataset.do === "delete") removePhoto(b.dataset.id);
});
$("take").onclick = () => { $("choose").close(); $("camera").click(); };
$("pick").onclick = () => { $("choose").close(); $("gallery").click(); };
$("placeForm").onsubmit = (e) => {
  e.preventDefault(); $("place").close();
  savePlace().catch((err) => { console.error(err); say("Místo se nepodařilo uložit. Zkuste to znovu.", { label: "Rozumím" }); });
};
$("placeCancel").onclick = () => $("place").close();
$("cancel").onclick = () => $("choose").close();
$("choose").onclick = (e) => { if (e.target === $("choose")) $("choose").close(); };
for (const id of ["gallery", "camera"]) $(id).onchange = async (e) => { const f = [...e.target.files]; e.target.value = ""; await addFiles(f, id === "camera"); };

addEventListener("scroll", () => { if (shown === "dny" && route()[0] === "dny") scrolls.dny = scrollY; }, { passive: true });
addEventListener("hashchange", () => { say(""); render(); $("page").focus({ preventScroll: true }); });
addEventListener("online", nameplaces);
let left = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { left = Date.now(); return; }
  // Po delší pauze nebo o půlnoci začít zase na dnešku.
  if (shownDay !== today() || Date.now() - left > 30 * 60e3) { if (route()[0] === "dnes") render(); else go("dnes"); }
  nameplaces();
});

(async () => {
  history.scrollRestoration = "manual";
  try {
    db = await openDb();
    const all = await req(db.transaction("photos").objectStore("photos").getAll());
    const gone = all.filter((p) => p.deleted);
    if (gone.length) await write((s) => gone.forEach((p) => s.delete(p.id)));
    photos = all.filter((p) => !p.deleted);
    // Místa napsaná ve starší verzi ještě nemají velikost, dohledá se.
    for (const p of photos) if (p.place && !p.seek && p.area === undefined && (p.guess || (p.found && p.found.full !== p.place.full))) p.seek = p.place.full;
  } catch (e) {
    console.error(e);
    $("page").innerHTML = `<p class="empty">Fotky se nepodařilo načíst. Zavřete aplikaci a otevřete ji znovu.</p>`;
    return;
  }
  render(); nameplaces();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(console.error);
})();
