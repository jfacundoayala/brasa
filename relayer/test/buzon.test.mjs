import { test } from "node:test";
import assert from "node:assert/strict";
import { MARCA, comentarioDeFirma, firmaMasNueva, motivoParaEsperar } from "../src/buzon-lib.mjs";

const AHORA = 1_800_100_000; // después de todas las firmas de estas pruebas
const firma = (sensor, observedAt) => ({
  formato: "stellar-1",
  red: "testnet",
  contrato: "CAE23TYOONXIZEHOYY4GZARITWVOFQBENRWHK7MCFM4Q7NRUJSVGVQR6",
  firmante: "GBDNND5J2OPIFHQT6RHH5L3EBZ7KA6WJDAABM53TIKATDXY4LRHZV6KF",
  reporte: { zoneId: "01", polygonHash: "02", sensor, hotspots: 3, observedAt, dataTime: observedAt - 3600, dataHash: "03" },
  venceEnLedger: 123,
  autorizacion: "AAAA",
});

test("buzón: el comentario publicado se vuelve a leer igual", () => {
  const f = firma(0, 1_800_000_000);
  const salida = JSON.stringify([{ user: { login: "grancobud" }, body: comentarioDeFirma(f, 0) }]);
  assert.deepEqual(firmaMasNueva(salida, 0, { ahora: AHORA }), f);
});

test("buzón: toma la firma más nueva del sensor pedido e ignora el resto", () => {
  const vieja = firma(0, 1_800_000_000);
  const nueva = firma(0, 1_800_003_600);
  const otroSensor = firma(1, 1_800_009_000);
  const viejo = { ...firma(0, 1_800_099_999), formato: undefined, version: 3 }; // firma del contrato anterior
  // dos páginas pegadas, como devuelve gh --paginate, con comentarios sin marca y JSON roto
  const salida =
    JSON.stringify([{ user: { login: "grancobud" }, body: comentarioDeFirma(vieja, 0) }, { user: { login: "grancobud" }, body: "hola" }, { user: { login: "grancobud" }, body: `${MARCA}\n\`\`\`json\n{roto\n\`\`\`` }]) +
    JSON.stringify([{ user: { login: "grancobud" }, body: comentarioDeFirma(nueva, 0) }, { user: { login: "grancobud" }, body: comentarioDeFirma(otroSensor, 1) }, { user: { login: "grancobud" }, body: comentarioDeFirma(viejo, 0) }]);
  assert.equal(firmaMasNueva(salida, 0, { ahora: AHORA }).reporte.observedAt, 1_800_003_600);
  assert.equal(firmaMasNueva(salida, 1, { ahora: AHORA }).reporte.sensor, 1);
});

test("buzón: sin firmas o con salida inválida devuelve null", () => {
  assert.equal(firmaMasNueva("[]", 0), null);
  assert.equal(firmaMasNueva("no es json", 0), null);
});

test("buzón: respeta las ventanas del contrato (3 h entre firmas, menos de 6 h de antigüedad)", () => {
  const t = 1_800_000_000;
  assert.equal(motivoParaEsperar(firma(0, t), firma(1, t + 3600), t + 7200), null);
  assert.match(motivoParaEsperar(firma(0, t), firma(1, t + 3 * 3600 + 1), t + 4 * 3600), /3 h/);
  assert.match(motivoParaEsperar(firma(0, t), firma(1, t + 60), t + 6 * 3600), /vieja/);
});

test("buzón: ignora firmas de cuentas que no son del equipo, aunque sean más nuevas", () => {
  const buena = firma(1, 1_800_000_000);
  const trampa = firma(1, 9_999_999_999);
  const salida = JSON.stringify([
    { user: { login: "grancobud" }, body: comentarioDeFirma(buena, 1) },
    { user: { login: "alguien-externo" }, body: comentarioDeFirma(trampa, 1) },
    { body: comentarioDeFirma(trampa, 1) },
  ]);
  assert.equal(firmaMasNueva(salida, 1, { ahora: AHORA }).reporte.observedAt, 1_800_000_000);
  assert.equal(firmaMasNueva(salida, 1, { autores: ["otro"] }), null);
});

test("buzón: con firmante esperado descarta las firmas que dicen venir de otra cuenta", () => {
  const f = firma(0, 1_800_000_000);
  const salida = JSON.stringify([{ user: { login: "jfacundoayala" }, body: comentarioDeFirma(f, 0) }]);
  assert.ok(firmaMasNueva(salida, 0, { ahora: AHORA, firmanteEsperado: f.firmante }));
  assert.equal(firmaMasNueva(salida, 0, { ahora: AHORA, firmanteEsperado: "GA3LGHTBATEO5ZPNUIUBPF7UYEQXKIN7FZ6PODL7WF2O3HLX5TOCOQRQ" }), null);
});

test("buzón: una firma falsa con hora enorme no tapa a la firma real", () => {
  const real = firma(0, 1_800_000_000);
  const futura = firma(0, 9_999_999_999); // "firmada" en el año 2286
  const invalida = { ...firma(0, 1_800_050_000), autorizacion: "falsa" };
  const salida = JSON.stringify([real, futura, invalida].map((f) => ({ user: { login: "grancobud" }, body: comentarioDeFirma(f, 0) })));
  // Sin comprobar la firma, igual se descarta la que viene del futuro.
  assert.equal(firmaMasNueva(salida, 0, { ahora: AHORA }).reporte.observedAt, 1_800_050_000);
  // Comprobando la firma, queda solo la real. Un comprobador que tira error cuenta como firma inválida.
  const valida = (f) => {
    if (f.autorizacion === "falsa") throw new Error("no corresponde");
    return true;
  };
  assert.equal(firmaMasNueva(salida, 0, { ahora: AHORA, valida }).reporte.observedAt, 1_800_000_000);
});
