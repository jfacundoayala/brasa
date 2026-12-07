import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Account, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { resumir, cargarCsvLocal, dentroDeZona, esAltaConfianza, huellaPoligono } from "../src/firms.mjs";
import { autorizarReporte, despliegue, leerFirma, reporteScVal } from "../src/stellar.mjs";
import { decodificarReportFire, verificarReportes } from "../src/verificar.mjs";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const muestras = resolve(raiz, "relayer", "sample-data");
const json = (...ruta) => JSON.parse(readFileSync(resolve(raiz, ...ruta), "utf8"));
const dep = despliegue(json("web", "public", "deployment.stellar.json"));
// Los datos guardados, con un conteo por capas de ejemplo (14 y 11 focos en el incendio más grande).
const datos = {
  noaa20: { ...resumir(cargarCsvLocal(resolve(muestras, "firms-viirs-noaa20-salta.csv"))), incendio: 14 },
  noaa21: { ...resumir(cargarCsvLocal(resolve(muestras, "firms-viirs-noaa21-salta.csv"))), incendio: 11 },
};
const POLIGONO = huellaPoligono();
const construir = (op) =>
  new TransactionBuilder(new Account(Keypair.random().publicKey(), "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(0).build().toXDR();

/** El sobre de una transacción a report_fire como la arma `enviar`, con cada reporte autorizado por su oráculo. */
async function sobre({ hash0 = datos.noaa20.dataHash, focos0 = datos.noaa20.incendio, hora0 = datos.noaa20.ultimaDeteccionUtc, poligono = POLIGONO } = {}) {
  const oraculos = [Keypair.random(), Keypair.random()];
  const base = { zoneId: dep.zona.id, polygonHash: poligono, observedAt: 1_800_000_000 };
  const reportes = [
    { ...base, sensor: 0, hotspots: focos0, dataTime: hora0, dataHash: hash0 },
    { ...base, sensor: 1, hotspots: datos.noaa21.incendio, dataTime: datos.noaa21.ultimaDeteccionUtc, dataHash: datos.noaa21.dataHash },
  ];
  const op = new Contract(dep.contrato).call("report_fire", ...reportes.map(reporteScVal));
  op.body.invokeHostFunctionOp.auth = [];
  for (const [i, r] of reportes.entries()) {
    op.body.invokeHostFunctionOp.auth.push(leerFirma(dep, await autorizarReporte(dep, r, oraculos[i].secret(), 5_000_000)).entrada);
  }
  return { xdr: construir(op), oraculos: oraculos.map((k) => k.publicKey()) };
}
const leer = (x) => decodificarReportFire(x, Networks.TESTNET).reportes;

test("la huella se reproduce con la definición publicada, sin usar resumir()", () => {
  // Misma receta que en verificar.mjs: filas de alta confianza dentro de Salta, en orden, JSON sin espacios, SHA-256.
  const filas = cargarCsvLocal(resolve(muestras, "firms-viirs-noaa20-salta.csv"));
  const altas = filas.filter((f) => dentroDeZona(f) && esAltaConfianza(f));
  const huella = "0x" + createHash("sha256").update(JSON.stringify(altas)).digest("hex");
  assert.equal(huella, datos.noaa20.dataHash);
  assert.equal(datos.noaa20.dataHash, "0xc04a666376add584c36d9f7708a7db13899fc462221009b1614b419ac46d6ba9");
  assert.equal(datos.noaa21.dataHash, "0x521385e262109b043b935bf952aeb79a4a92f1cf3f0379a259cb55205080bfe8");
});

test("verificar-hash: un report_fire armado con los datos guardados coincide (huella, focos, hora y polígono)", async () => {
  const { xdr, oraculos } = await sobre();
  const { contrato, reportes } = decodificarReportFire(xdr, Networks.TESTNET);
  assert.equal(contrato, dep.contrato);
  assert.equal(reportes.length, 2);
  const res = verificarReportes(reportes, datos);
  assert.ok(res.every((r) => r.ok));
  assert.deepEqual(res.map((r) => r.firmante), oraculos);
  assert.deepEqual(res.map((r) => r.focosCadena), [14, 11]);
});

test("verificar-hash: una huella cambiada no coincide", async () => {
  const { xdr } = await sobre({ hash0: "ab".repeat(32) });
  const [r0, r1] = verificarReportes(leer(xdr), datos);
  assert.equal(r0.ok, false);
  assert.equal(r0.huellaOk, false);
  assert.equal(r1.ok, true);
});

test("verificar-hash: más focos que los del incendio no coincide aunque la huella sea la real", async () => {
  const { xdr } = await sobre({ focos0: datos.noaa20.altaConfianza });
  const [r0] = verificarReportes(leer(xdr), datos);
  assert.equal(r0.huellaOk, true);
  assert.equal(r0.focosOk, false);
  assert.equal(r0.ok, false);
});

test("verificar-hash: una hora del dato inventada no coincide", async () => {
  const { xdr } = await sobre({ hora0: datos.noaa20.ultimaDeteccionUtc + 3600 });
  const [r0] = verificarReportes(leer(xdr), datos);
  assert.equal(r0.horaOk, false);
  assert.equal(r0.ok, false);
});

test("verificar-hash: otro polígono no coincide", async () => {
  const { xdr } = await sobre({ poligono: "44".repeat(32) });
  const res = verificarReportes(leer(xdr), datos);
  assert.ok(res.every((r) => !r.poligonoOk && !r.ok));
});

test("verificar-hash: sin el conteo por capas avisa que faltan datos en vez de dar por bueno el reporte", async () => {
  const { xdr } = await sobre();
  const sinCapas = { noaa20: { ...datos.noaa20, incendio: undefined }, noaa21: datos.noaa21 };
  const [r0, r1] = verificarReportes(leer(xdr), sinCapas);
  assert.match(r0.error, /Faltan los datos/);
  assert.equal(r1.ok, true);
});

test("verificar-hash: rechaza una transacción que no es report_fire", () => {
  const pago = construir(Operation.payment({ destination: Keypair.random().publicKey(), asset: Asset.native(), amount: "1" }));
  assert.throws(() => decodificarReportFire(pago, Networks.TESTNET), /no es una llamada a report_fire/);
  const otra = construir(new Contract(dep.contrato).call("event_count"));
  assert.throws(() => decodificarReportFire(otra, Networks.TESTNET), /no es una llamada a report_fire/);
  assert.throws(() => decodificarReportFire("esto no es un sobre", Networks.TESTNET), /no es válido/);
});

test("verificar-hash: lee el pago real del 19/11 de la copia guardada", () => {
  const tx = json("docs", "img", "evidencia", "tx.json");
  const { contrato, reportes } = decodificarReportFire(tx.envelope_xdr, Networks.TESTNET);
  assert.equal(contrato, dep.contrato);
  assert.deepEqual(reportes.map((r) => r.reporte.hotspots), [6, 5]);
  assert.deepEqual(reportes.map((r) => r.reporte.sensor), [0, 1]);
  assert.deepEqual(reportes.map((r) => r.firmante), ["GBDNND5J2OPIFHQT6RHH5L3EBZ7KA6WJDAABM53TIKATDXY4LRHZV6KF", "GA3LGHTBATEO5ZPNUIUBPF7UYEQXKIN7FZ6PODL7WF2O3HLX5TOCOQRQ"]);
  // Se contó con el polígono de la zona. Los focos de ese día se cargaron a mano (README, "Real vs simulado"):
  // por eso la huella no es la de ningún archivo de FIRMS y la verificación contra los datos guardados no coincide.
  const res = verificarReportes(reportes, datos);
  assert.ok(res.every((r) => r.poligonoOk && !r.huellaOk && !r.ok));
});

test("verificar-hash: acepta la hora del dato con la regla vigente y con la anterior, y dice cuál", async () => {
  // Reporte viejo: lleva la detección más nueva de la provincia. Datos con el conteo nuevo (otra hora de incendio).
  const { xdr } = await sobre();
  const conRegla = { noaa20: { ...datos.noaa20, horaIncendio: datos.noaa20.ultimaDeteccionUtc - 7200 }, noaa21: { ...datos.noaa21, horaIncendio: datos.noaa21.ultimaDeteccionUtc } };
  const res = verificarReportes(leer(xdr), conRegla);
  assert.ok(res.every((r) => r.ok));
  assert.deepEqual(res.map((r) => r.reglaHora), ["anterior", "vigente"]);
  // Una hora que no es ninguna de las dos no coincide.
  const { xdr: otra } = await sobre({ hora0: datos.noaa20.ultimaDeteccionUtc - 5 });
  assert.equal(verificarReportes(leer(otra), conRegla)[0].horaOk, false);
});
