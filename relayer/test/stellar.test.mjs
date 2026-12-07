import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { idIncendio } from "../src/capas.mjs";
import { MAX_FOCOS, esperarTransaccion, autorizarReporte, despliegue, errorDelContrato, invocacionDeReporte, leerFirma, reporteDeScVal, reporteScVal } from "../src/stellar.mjs";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const json = (...ruta) => JSON.parse(readFileSync(resolve(raiz, ...ruta), "utf8"));
const dep = despliegue(json("web", "public", "deployment.stellar.json"));
const base64 = (x) => Buffer.from(x.toXDR()).toString("base64");
const reporte = (cambios = {}) => ({ zoneId: dep.zona.id, polygonHash: "33".repeat(32), sensor: 0, hotspots: 22, observedAt: 1_800_000_000, dataTime: 1_799_990_000, dataHash: "22".repeat(32), ...cambios });

test("el despliegue de la web y el del oráculo se leen igual", () => {
  assert.equal(dep.red, "testnet");
  assert.equal(dep.contrato, "CAE23TYOONXIZEHOYY4GZARITWVOFQBENRWHK7MCFM4Q7NRUJSVGVQR6");
  assert.equal(dep.zona.id, "c48e22d109fbdc9ea9d09115591b16133717abf8f0faad86b3656f23f0a8de5b");
  assert.equal(dep.horizon, "https://horizon-testnet.stellar.org");
  const propio = despliegue({ red: "testnet", rpc: dep.rpc, contrato: dep.contrato, zona: { id: "0x" + dep.zona.id.toUpperCase() }, federacion: dep.federacion });
  assert.deepEqual(propio, dep);
  assert.throws(() => despliegue({ network: "fuji", rpc: "x", fund: "0x1", zoneId: "0x2" }), /Red de Stellar desconocida/);
  assert.throws(() => despliegue({ red: "testnet", rpc: dep.rpc }), /le falta/);
});

test("el reporte va y vuelve del formato del contrato sin cambiar", () => {
  const r = reporte({ dataHash: "0x" + "AB".repeat(32) });
  assert.deepEqual(reporteDeScVal(reporteScVal(r)), { ...r, dataHash: "ab".repeat(32) });
});

test("desde la versión 4 el reporte lleva el identificador del incendio, y la firma lo cubre", async () => {
  const incidentId = idIncendio(dep.zona.id, -24.63, -64.52);
  const r = reporte({ incidentId });
  assert.deepEqual(reporteDeScVal(reporteScVal(r)), r);
  // Un contrato anterior no conoce el campo: sin identificador, el reporte queda como antes.
  assert.equal("incidentId" in reporteDeScVal(reporteScVal(reporte())), false);
  assert.equal(despliegue({ red: "testnet", rpc: dep.rpc, contrato: dep.contrato, zona: { id: dep.zona.id }, version: 4 }).version, 4);
  assert.equal(dep.version, 3);
  const f = await autorizarReporte(dep, r, Keypair.random().secret(), 5_000_000);
  assert.equal(f.reporte.incidentId, incidentId);
  leerFirma(dep, f);
  // Cambiar el incendio después de firmar invalida la firma.
  assert.throws(() => leerFirma(dep, { ...f, reporte: { ...f.reporte, incidentId: idIncendio(dep.zona.id, -23.1, -64.5) } }), /no corresponde al reporte/);
});

test("el identificador del incendio es el mismo para dos centros de la misma celda y cambia con la celda o la zona", () => {
  const id = idIncendio(dep.zona.id, -24.63, -64.52);
  assert.match(id, /^[0-9a-f]{64}$/);
  // Dos oráculos que bajaron los datos con minutos de diferencia calculan centros apenas distintos.
  assert.equal(idIncendio("0x" + dep.zona.id.toUpperCase(), -24.6041, -64.5907), id);
  assert.notEqual(idIncendio(dep.zona.id, -24.73, -64.52), id);
  assert.notEqual(idIncendio(dep.zona.id, -24.63, -64.42), id);
  assert.notEqual(idIncendio("11".repeat(32), -24.63, -64.52), id);
});

test("la autorización de un oráculo es para su reporte y nada más, y se recupera al firmante correcto", async () => {
  const oraculo = Keypair.random();
  const f = await autorizarReporte(dep, reporte(), oraculo.secret(), 5_000_000);
  assert.equal(f.firmante, oraculo.publicKey());
  assert.equal(f.venceEnLedger, 5_000_000);
  assert.equal(JSON.stringify(f).includes(oraculo.secret()), false); // el archivo no lleva la clave
  const { entrada, venceEnLedger } = leerFirma(dep, f);
  assert.equal(venceEnLedger, 5_000_000);
  assert.equal(base64(entrada.rootInvocation), base64(invocacionDeReporte(dep, reporte())));
  assert.equal(entrada.rootInvocation.function.contractFn.args.length, 1); // solo su reporte, no el del otro oráculo
});

test("una firma no vale si le cambian el reporte, el firmante, la red o el contrato", async () => {
  const f = await autorizarReporte(dep, reporte(), Keypair.random().secret(), 5_000_000);
  assert.throws(() => leerFirma(dep, { ...f, reporte: { ...f.reporte, hotspots: 23 } }), /no corresponde al reporte/);
  assert.throws(() => leerFirma(dep, { ...f, firmante: Keypair.random().publicKey() }), /firmante declarado/);
  assert.throws(() => leerFirma({ ...dep, red: "mainnet" }, f), /otro contrato o de otra red/);
  // Aunque el archivo diga que es de la red principal, la firma se hizo para la de prueba y ahí no verifica.
  assert.throws(() => leerFirma({ ...dep, red: "mainnet" }, { ...f, red: "mainnet" }), /firmante declarado/);
  assert.throws(() => leerFirma(dep, { ...f, contrato: "CAHM3B3MQMPOQLD6IC4UH77AGEVSXQEQCHHGM3SL2J2DJXCEFIRTESO3" }), /otro contrato o de otra red/);
  assert.throws(() => leerFirma(dep, { ...f, formato: undefined, version: 3 }), /formato viejo/);
  assert.throws(() => leerFirma(dep, { ...f, autorizacion: "no es una autorización" }), /no se puede leer/);
});

test("firmar corta con error si los focos no entran en el reporte o la hora del dato es posterior", async () => {
  const clave = Keypair.random().secret();
  await assert.rejects(autorizarReporte(dep, reporte({ hotspots: MAX_FOCOS + 1 }), clave, 1), /fuera de rango/);
  await assert.rejects(autorizarReporte(dep, reporte({ hotspots: -1 }), clave, 1), /fuera de rango/);
  await assert.rejects(autorizarReporte(dep, reporte({ hotspots: 2.5 }), clave, 1), /fuera de rango/);
  assert.equal((await autorizarReporte(dep, reporte({ hotspots: MAX_FOCOS }), clave, 1)).reporte.hotspots, MAX_FOCOS);
  await assert.rejects(autorizarReporte(dep, reporte({ dataTime: 1_800_000_100 }), clave, 1), /posterior/);
});

test("lo que se firma tiene la misma forma que las autorizaciones del pago real del 19/11", () => {
  // docs/img/evidencia/tx.json es la transacción que la red aceptó. Si lo que arma el oráculo para firmar
  // dejara de coincidir byte a byte con lo que firmaron ese día, el contrato rechazaría las firmas nuevas.
  const tx = TransactionBuilder.fromXDR(json("docs", "img", "evidencia", "tx.json").envelope_xdr, Networks.TESTNET);
  const { auth } = tx.operations[0];
  assert.equal(auth.length, 2);
  for (const entrada of auth) {
    const real = reporteDeScVal(entrada.rootInvocation.function.contractFn.args[0]);
    assert.equal(base64(invocacionDeReporte(dep, real)), base64(entrada.rootInvocation));
  }
});

test("los errores del contrato se muestran con su nombre", () => {
  assert.match(errorDelContrato("HostError: Error(Contract, #15)\n..."), /^NoResponders: la federación/);
  assert.equal(errorDelContrato("Error(Contract, #3)"), "ZoneExists");
  assert.equal(errorDelContrato("otra cosa"), "otra cosa");
});

test("una firma con el reporte mal escrito se rechaza, aunque la autorización sea buena", async () => {
  const f = await autorizarReporte(dep, reporte(), Keypair.random().secret(), 5_000_000);
  assert.ok(leerFirma(dep, f));
  // "22" como texto firma lo mismo que 22, pero el archivo ya no muestra lo que se firmó tal cual.
  assert.throws(() => leerFirma(dep, { ...f, reporte: { ...f.reporte, hotspots: "22" } }), /mal escrito/);
  assert.throws(() => leerFirma(dep, { ...f, reporte: { ...f.reporte, dataHash: "0x" + f.reporte.dataHash } }), /mal escrito/);
});

test("la espera de una transacción termina: devuelve el resultado o corta con el hash", async () => {
  let n = 0;
  const entra = async () => (++n < 3 ? { status: "NOT_FOUND" } : { status: "SUCCESS" });
  assert.equal((await esperarTransaccion(entra, "abc", { cadaMs: 1, maximoMs: 1000 })).status, "SUCCESS");
  // La red nunca la encuentra, o directamente no contesta: no se queda esperando para siempre.
  await assert.rejects(esperarTransaccion(async () => ({ status: "NOT_FOUND" }), "abc", { cadaMs: 1, maximoMs: 20 }), /no confirmó la transacción abc/);
  await assert.rejects(esperarTransaccion(async () => { throw new Error("sin red"); }, "abc", { cadaMs: 1, maximoMs: 20 }), /no confirmó/);
});
