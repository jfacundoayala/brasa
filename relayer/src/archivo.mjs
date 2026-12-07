// Guarda los CSV de NASA FIRMS que se usaron en un reporte en vivo.
//
// La huella (dataHash) que va a la cadena se calcula con esos CSV. FIRMS no guarda el mismo archivo para
// siempre (la ventana de "últimas 24 h" se mueve), así que sin una copia nadie podría rehacer la huella.
// Cada reporte deja una carpeta datos-reportes/<fecha UTC>/ con los CSV (mismos nombres que sample-data/)
// y huellas.json. Cualquiera la verifica con:  node src/index.mjs verificar-hash --tx <hash> --datos <carpeta>
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { gzipSync } from "node:zlib";

/** Nombre de carpeta seguro para Windows a partir de una fecha: 2026-11-12T03-15-00Z. */
export function sello(fecha = new Date()) {
  return fecha.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/:/g, "-");
}

/**
 * @param {string} base      carpeta raíz (datos-reportes/)
 * @param {string} nombre    subcarpeta (ver `sello`)
 * @param {{archivo:string, clave:string, nombre:string}[]} sensores
 * @param {Record<string,string>} crudos  CSV tal cual llegó, por clave de sensor
 * @param {Record<string,{dataHash:string, altaConfianza:number, total:number}>} datos  resumen por clave
 * @returns {string} la carpeta escrita
 */
export function guardarDatosDelReporte(base, nombre, sensores, crudos, datos) {
  const carpeta = resolve(base, nombre);
  mkdirSync(carpeta, { recursive: true });
  const huellas = {};
  for (const s of sensores) {
    if (crudos[s.clave] === undefined) continue;
    writeFileSync(resolve(carpeta, s.archivo), crudos[s.clave]);
    huellas[s.clave] = { sensor: s.nombre, archivo: s.archivo, dataHash: datos[s.clave].dataHash, altaConfianza: datos[s.clave].altaConfianza, total: datos[s.clave].total };
  }
  writeFileSync(resolve(carpeta, "huellas.json"), JSON.stringify({ fuente: "NASA FIRMS (API de área, últimas 24 h)", huellas }, null, 2) + "\n");
  return carpeta;
}

/**
 * Lo que se sube para que cualquiera pueda rehacer la huella de un reporte: los CSV comprimidos y huellas.json,
 * bajo reportes/<nombre de la carpeta>/. Los CSV van con gzip porque el archivo público de 48 h pesa varios megas;
 * `verificar-hash --datos` los lee comprimidos, sin pasos de más.
 * @param {string} carpeta  una carpeta de datos-reportes/
 * @returns {{ruta:string, contenido:Buffer}[]}
 */
export function archivosParaPublicar(carpeta) {
  const nombre = basename(resolve(carpeta));
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/.test(nombre)) throw new Error(`"${nombre}" no parece una carpeta de datos-reportes/ (se esperaba algo como 2026-11-12T03-15-00Z).`);
  const archivos = readdirSync(carpeta).filter((a) => a === "huellas.json" || a.endsWith(".csv")).sort();
  if (!archivos.includes("huellas.json") || archivos.length < 2) throw new Error(`En ${carpeta} faltan los CSV o huellas.json.`);
  return archivos.map((a) => {
    const crudo = readFileSync(resolve(carpeta, a));
    return a.endsWith(".csv")
      ? { ruta: `reportes/${nombre}/${a}.gz`, contenido: gzipSync(crudo, { level: 9 }) }
      : { ruta: `reportes/${nombre}/${a}`, contenido: crudo };
  });
}
