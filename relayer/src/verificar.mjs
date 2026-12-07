// Verificación pública de un reporte: cualquiera puede recalcular, con los datos de FIRMS, la huella (data_hash),
// la cantidad de focos, la hora del dato y la huella del polígono, y compararlas con lo que quedó en la
// cadena. No necesita claves ni confiar en el oráculo.
//
// Definición exacta de la huella (data_hash), para reproducirla en cualquier lenguaje:
//   1. Leer el CSV de FIRMS del sensor (cabecera en la primera línea, valores como texto, sin convertir).
//   2. Quedarse con las filas dentro del polígono de Salta (sample-data/salta-provincia.geojson) y de alta confianza
//      (VIIRS "high" o "h"; MODIS con confianza numérica >= 80), en el mismo orden del CSV.
//   3. Convertir esa lista a JSON sin espacios: cada fila es un objeto con las columnas en el orden de la cabecera.
//   4. data_hash = SHA-256 de ese texto en UTF-8 (32 bytes; acá se muestra en hexadecimal con "0x" adelante).
// Focos del reporte: los de ese satélite que quedan en el incendio más grande después de las capas de detección
//   (src/capas.mjs).
// data_time: la hora (acq_date + acq_time, UTC) de la detección más nueva de ese satélite dentro del incendio
//   elegido. (Hasta diciembre de 2026 era la más nueva de todas las filas de alta confianza de la provincia.)
// polygon_hash: keccak256 del GeoJSON del polígono con saltos de línea LF.
import { Address, TransactionBuilder, inspectAuthEntry } from "@stellar/stellar-sdk";
import { SENSORES, huellaPoligono } from "./firms.mjs";
import { reporteDeScVal } from "./stellar.mjs";

const igual = (a, b) => String(a).replace(/^0x/, "").toLowerCase() === String(b).replace(/^0x/, "").toLowerCase();

/**
 * Saca los dos reportes de una transacción a `report_fire`. `sobre` es el sobre de la transacción en base64
 * (el campo `envelope_xdr` que devuelve Horizon) y `frase` la frase de la red.
 * Devuelve { contrato, reportes: [{ reporte, firmante }] }; `firmante` es la cuenta que autorizó ese reporte.
 */
export function decodificarReportFire(sobre, frase) {
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(sobre, frase);
  } catch {
    throw new Error("No pude leer la transacción: el sobre no es válido.");
  }
  if (tx.innerTransaction) tx = tx.innerTransaction; // alguien más pagó la comisión
  const op = tx.operations.find((o) => o.type === "invokeHostFunction" && o.func?.invokeContract);
  const llamada = op?.func.invokeContract;
  if (!llamada || String(llamada.functionName) !== "report_fire" || llamada.args.length !== 2) {
    throw new Error("La transacción no es una llamada a report_fire.");
  }
  const firmantes = new Map();
  for (const entrada of op.auth ?? []) {
    try {
      const args = entrada.rootInvocation.function.contractFn?.args ?? [];
      if (args.length === 1) firmantes.set(reporteDeScVal(args[0]).sensor, inspectAuthEntry(entrada).address);
    } catch {
      // autorización de otra cosa: no dice quién firmó un reporte
    }
  }
  const reportes = llamada.args.map((a) => {
    const reporte = reporteDeScVal(a);
    return { reporte, firmante: firmantes.get(reporte.sensor) ?? null };
  });
  return { contrato: Address.fromScAddress(llamada.contractAddress).toString(), reportes };
}

/**
 * Compara cada reporte de la cadena con los datos recalculados.
 * `datos` es { [clave del sensor]: resumen } ya pasado por las capas de detección (tiene `incendio`).
 * `poligono` es la huella local del polígono.
 */
export function verificarReportes(reportes, datos, { poligono = huellaPoligono() } = {}) {
  return reportes.map(({ reporte, firmante = null }) => {
    const s = SENSORES.find((x) => x.id === reporte.sensor);
    if (!s) return { sensor: reporte.sensor, nombre: `sensor ${reporte.sensor}`, error: "Sensor desconocido" };
    const r = datos[s.clave];
    if (!r) return { sensor: s.id, nombre: s.nombre, error: `Faltan los datos de ${s.nombre}` };
    if (r.incendio === undefined) return { sensor: s.id, nombre: s.nombre, error: "Faltan los datos del otro satélite para contar el incendio" };
    const huellaOk = igual(r.dataHash, reporte.dataHash);
    const focosOk = r.incendio === reporte.hotspots;
    // Regla vigente: la última vez que el satélite vio el incendio. Los reportes anteriores a diciembre de 2026
    // llevan la detección más nueva de toda la provincia: se aceptan también, y se dice con cuál regla coincidió.
    const vigente = r.horaIncendio !== undefined && r.horaIncendio === reporte.dataTime;
    const anterior = !vigente && r.ultimaDeteccionUtc === reporte.dataTime;
    const hora = anterior || r.horaIncendio === undefined ? r.ultimaDeteccionUtc : r.horaIncendio;
    const horaOk = vigente || anterior;
    const poligonoOk = igual(poligono, reporte.polygonHash);
    return {
      sensor: s.id,
      nombre: s.nombre,
      dataHashCadena: reporte.dataHash,
      dataHashRecalculado: r.dataHash,
      huellaOk,
      focosCadena: reporte.hotspots,
      focosRecalculados: r.incendio,
      focosAltaConfianza: r.altaConfianza,
      focosOk,
      horaCadena: reporte.dataTime,
      horaRecalculada: hora,
      reglaHora: vigente ? "vigente" : anterior ? "anterior" : null,
      horaOk,
      poligonoCadena: reporte.polygonHash,
      poligonoLocal: poligono,
      poligonoOk,
      firmante,
      ok: huellaOk && focosOk && horaOk && poligonoOk,
    };
  });
}
