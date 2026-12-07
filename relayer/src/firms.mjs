// Lectura de focos de calor de NASA FIRMS (CSV) y conteo por sensor.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { distanciaKm, RADIO_KM } from "./incendios.mjs";

// Polígono de la provincia de Salta (geoBoundaries ARG ADM1, CC BY 2.5). Es de baja resolución (límites de 2006):
// para el piloto se reemplaza por el del IGN. Se usa para NO contar focos de Chile, Bolivia, Jujuy o Tucumán
// que caen dentro del rectángulo.
const aqui = dirname(fileURLToPath(import.meta.url));
const ARCHIVO_POLIGONO = resolve(aqui, "..", "sample-data", "salta-provincia.geojson");
export const POLIGONO_SALTA = JSON.parse(readFileSync(ARCHIVO_POLIGONO, "utf8")).geometry;

/**
 * Huella del polígono: keccak256 del GeoJSON con saltos de línea LF (da lo mismo en Windows y en Linux).
 * Es la que guarda la zona en el contrato (`polygon_hash`) y la que lleva cada reporte.
 */
export function huellaPoligono(ruta = ARCHIVO_POLIGONO) {
  const texto = readFileSync(ruta, "utf8").replace(/\r\n/g, "\n");
  return "0x" + Buffer.from(keccak_256(new TextEncoder().encode(texto))).toString("hex");
}

function enAnillo(lon, lat, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/** Punto dentro de un Polygon o MultiPolygon de GeoJSON (el primer anillo es el borde; los demás son huecos). */
export function enPoligono(lon, lat, geom = POLIGONO_SALTA) {
  const polis = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  return polis.some((p) => enAnillo(lon, lat, p[0]) && !p.slice(1).some((h) => enAnillo(lon, lat, h)));
}

// Zona del MVP: provincia de Salta (caja que contiene todo el polígono: oeste, sur, este, norte).
export const BBOX = [-68.6, -26.4, -62.2, -21.9];

// Sensores del MVP. El contrato exige DOS firmas de DOS sensores distintos.
// Aclaración honesta: los dos son VIIRS procesados por NASA FIRMS; son independientes por satélite, no por operador.
export const SENSORES = [
  { id: 0, clave: "noaa20", nombre: "VIIRS NOAA-20", archivo: "firms-viirs-noaa20-salta.csv", fuenteApi: "VIIRS_NOAA20_NRT", publico: "noaa-20-viirs-c2/csv/J1_VIIRS_C2_South_America_48h.csv" },
  { id: 1, clave: "noaa21", nombre: "VIIRS NOAA-21", archivo: "firms-viirs-noaa21-salta.csv", fuenteApi: "VIIRS_NOAA21_NRT", publico: "noaa-21-viirs-c2/csv/J2_VIIRS_C2_South_America_48h.csv" },
];
export const SENSOR_EXTRA = { clave: "modis", nombre: "MODIS", archivo: "firms-modis-salta.csv", fuenteApi: "MODIS_NRT", publico: "modis-c6.1/csv/MODIS_C6_1_South_America_48h.csv" };

/** Columnas de FIRMS que usa el conteo. Si la NASA cambia el formato y falta alguna, el oráculo se frena. */
export const COLUMNAS_FIRMS = ["latitude", "longitude", "acq_date", "acq_time", "confidence"];

/**
 * Lee el CSV de FIRMS. FIRMS no usa comillas ni comas dentro de un valor: si aparece una comilla o una fila con
 * otra cantidad de columnas, el formato cambió y es mejor frenar que contar mal sin avisar.
 * `exigir`: columnas que tienen que estar en el encabezado (para los datos que llegan de la red).
 */
export function parseCsv(texto, exigir = []) {
  const lineas = texto.trim().split(/\r?\n/);
  if (lineas.length < 1 || lineas[0] === "") return [];
  if (texto.includes('"')) throw new Error("CSV de FIRMS con comillas: el formato cambió, no se cuenta nada.");
  const cab = lineas[0].split(",");
  const faltan = exigir.filter((c) => !cab.includes(c));
  if (faltan.length) throw new Error(`CSV de FIRMS sin las columnas ${faltan.join(", ")}: el formato cambió, no se cuenta nada.`);
  return lineas.slice(1).map((l, n) => {
    const c = l.split(",");
    if (c.length !== cab.length) throw new Error(`CSV de FIRMS: la fila ${n + 2} tiene ${c.length} columnas y el encabezado ${cab.length}. No se cuenta nada.`);
    return Object.fromEntries(cab.map((k, i) => [k, c[i]]));
  });
}

export function dentroDeZona(f, bbox = BBOX) {
  const lon = Number(f.longitude);
  const lat = Number(f.latitude);
  if (!(lon >= bbox[0] && lat >= bbox[1] && lon <= bbox[2] && lat <= bbox[3])) return false;
  return enPoligono(lon, lat); // además del rectángulo, tiene que estar dentro de la provincia
}

/** Alta confianza: VIIRS "high" (o "h"); MODIS con confianza numérica >= 80. */
export function esAltaConfianza(f) {
  const c = String(f.confidence).toLowerCase();
  if (c === "high" || c === "h") return true;
  const n = Number(c);
  return Number.isFinite(n) && n >= 80;
}

export function nivelConfianza(f) {
  const c = String(f.confidence).toLowerCase();
  if (c === "high" || c === "h") return "high";
  if (c === "nominal" || c === "n") return "nominal";
  if (c === "low" || c === "l") return "low";
  const n = Number(c);
  if (Number.isFinite(n)) return n >= 80 ? "high" : n >= 30 ? "nominal" : "low";
  return "low";
}

export function cargarCsvLocal(ruta) {
  // Las copias publicadas de un reporte van comprimidas (<archivo>.csv.gz): se leen igual.
  if (!existsSync(ruta) && existsSync(`${ruta}.gz`)) return parseCsv(gunzipSync(readFileSync(`${ruta}.gz`)).toString("utf8"));
  return parseCsv(readFileSync(ruta, "utf8"));
}

/** `fetch` con tiempo límite y un error que dice a quién no se pudo llegar (el de Node es solo "fetch failed"). */
async function traer(url, ms, nombre) {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(ms) });
  } catch (e) {
    throw new Error(`${nombre}: no pude bajar los datos de la NASA (${e.cause?.code ?? e.name}). Probá de nuevo en un rato.`);
  }
}

/** Baja el CSV de la API de FIRMS (necesita MAP_KEY propia, gratis en firms.modaps.eosdis.nasa.gov/api/map_key). */
export async function bajarFirms(fuenteApi, mapKey, dias = 2, bbox = BBOX) {
  return parseCsv(await bajarFirmsTexto(fuenteApi, mapKey, dias, bbox), COLUMNAS_FIRMS);
}

// dias = 2: con 1, FIRMS devuelve solo el día UTC en curso y de madrugada queda vacío (las pasadas de la tarde son del día anterior).
// La frescura la controla el contrato: la detección más nueva no puede tener más de 24 h.
/** Igual que bajarFirms, pero devuelve el CSV tal cual llegó (para guardarlo y que la huella se pueda rehacer). */
export async function bajarFirmsTexto(fuenteApi, mapKey, dias = 2, bbox = BBOX) {
  const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${mapKey}/${fuenteApi}/${bbox.join(",")}/${dias}`;
  const r = await traer(url, 30_000, `FIRMS ${fuenteApi}`);
  if (!r.ok) throw new Error(`FIRMS ${fuenteApi}: HTTP ${r.status}`);
  const t = await r.text();
  if (!t.startsWith("latitude")) throw new Error(`FIRMS ${fuenteApi}: respuesta inesperada`);
  return t;
}

/**
 * Lo mismo sin clave: el archivo público de las últimas 48 h de Sudamérica, recortado al rectángulo de la zona.
 * Devuelve el CSV recortado (encabezado y filas tal cual las publica la NASA), para guardarlo y rehacer la huella.
 */
export async function bajarFirmsPublicoTexto(ruta, bbox = BBOX) {
  const r = await traer(`https://firms.modaps.eosdis.nasa.gov/data/active_fire/${ruta}`, 120_000, `FIRMS ${ruta}`);
  if (!r.ok) throw new Error(`FIRMS ${ruta}: HTTP ${r.status}`);
  const lineas = (await r.text()).trim().split(/\r?\n/);
  if (!lineas[0]?.startsWith("latitude")) throw new Error(`FIRMS ${ruta}: respuesta inesperada`);
  const adentro = lineas.slice(1).filter((l) => {
    const [lat, lon] = l.split(",").map(Number);
    return lon >= bbox[0] && lat >= bbox[1] && lon <= bbox[2] && lat <= bbox[3];
  });
  return [lineas[0], ...adentro].join("\n") + "\n";
}

/** Resume los focos de un sensor dentro de la zona: total, alta confianza, hora de la última detección y huella. */
export function resumir(filas) {
  const enZona = filas.filter((f) => dentroDeZona(f));
  const altas = enZona.filter(esAltaConfianza);
  const huella = "0x" + createHash("sha256").update(JSON.stringify(altas)).digest("hex");
  let ultima = 0;
  for (const f of altas) {
    const hh = String(f.acq_time).padStart(4, "0");
    const t = Date.parse(`${f.acq_date}T${hh.slice(0, 2)}:${hh.slice(2)}:00Z`);
    if (Number.isFinite(t) && t > ultima) ultima = t;
  }
  return {
    total: enZona.length,
    altaConfianza: altas.length,
    ultimaDeteccionUtc: ultima ? Math.floor(ultima / 1000) : 0,
    dataHash: huella,
    focos: enZona,
  };
}

/**
 * Cruce de los dos satélites: de cada sensor VIIRS cuenta solo los focos de alta confianza que el OTRO satélite
 * también vio a menos de `radioKm` (por defecto 2 km, el mismo radio que agrupa incendios en el mapa).
 * Así "dos satélites confirman" quiere decir el mismo fuego, no solo fuego en algún lugar de la provincia.
 * Agrega `confirmados` a cada resumen y devuelve el mismo objeto.
 * Ojo: para contar, cada oráculo necesita también los datos públicos del otro sensor (los dos son CSV de NASA FIRMS).
 */
export function cruzarSensores(datos, radioKm = RADIO_KM) {
  const [s0, s1] = SENSORES.map((s) => datos[s.clave]);
  const altas = (r) => r.focos.filter(esAltaConfianza).map((f) => [Number(f.latitude), Number(f.longitude)]);
  const a = altas(s0);
  const b = altas(s1);
  const vistoPorElOtro = (p, otros) => otros.some((q) => distanciaKm(p[0], p[1], q[0], q[1]) <= radioKm);
  s0.confirmados = a.filter((p) => vistoPorElOtro(p, b)).length;
  s1.confirmados = b.filter((p) => vistoPorElOtro(p, a)).length;
  return datos;
}
