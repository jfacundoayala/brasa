// Reportes al contrato del fondo en Stellar.
//
// Cada oráculo es una cuenta de Stellar y autoriza SOLO su reporte: la autorización nombra el contrato,
// la función `report_fire` y ese reporte, y nada más. La red se ocupa de que no se pueda usar dos veces,
// ni después de vencida, ni en otra red.
// Por eso cada oráculo puede firmar en su máquina (`autorizarReporte`) y pasar un archivo sin claves;
// una tercera cuenta junta las dos autorizaciones y envía la transacción (`enviarAutorizados`).
// Las claves llegan por variables de entorno y no se escriben en ningún archivo.
import {
  BASE_FEE, Contract, Keypair, Networks, TransactionBuilder,
  authorizeInvocation, buildAuthorizationEntryPreimage, hash, inspectAuthEntry,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const REDES = {
  testnet: { passphrase: Networks.TESTNET, horizon: "https://horizon-testnet.stellar.org", explorador: "https://stellar.expert/explorer/testnet" },
  mainnet: { passphrase: Networks.PUBLIC, horizon: "https://horizon.stellar.org", explorador: "https://stellar.expert/explorer/public" },
};
const sinPrefijo = (h) => String(h).replace(/^0x/, "").toLowerCase();
const bytes = (hex) => xdr.ScVal.scvBytes(Buffer.from(sinPrefijo(hex), "hex"));
const base64 = (x) => Buffer.from(x.toXDR()).toString("base64");

/** Formato del archivo que escribe `firmar`. Si cambia lo que se firma, cambia este texto. */
export const FORMATO_FIRMA = "stellar-1";
/** Ledgers de vigencia de una autorización: unas 6 horas, lo mismo que el contrato acepta de antigüedad. */
export const VIGENCIA_LEDGERS = 4400;
export const MAX_FOCOS = 4294967295; // lo que entra en u32

/** Errores del contrato (`Error` en stellar/contracts/brasa-fund/src/lib.rs), por número. */
const ERRORES = {
  1: "BadConfig", 2: "UnknownZone", 3: "ZoneExists", 4: "UnknownRecipient", 5: "RecipientInactive", 6: "TooManyRecipients",
  7: "BelowMinDonation", 8: "BadReports", 9: "StaleReport", 10: "ReportsTooFarApart", 11: "NotEnoughHotspots",
  12: "CooldownActive", 13: "NotYetActive", 14: "WrongPolygon", 15: "NoResponders", 16: "NothingPending",
  17: "ProposalExpired", 18: "RotationInProgress", 19: "NotInitialized",
  20: "NothingToRelease", 21: "NoSurplus", 22: "BelowMinPayout",
};
const AYUDA = {
  NoResponders: "la federación todavía no asignó cuarteles a este incendio, o la asignación venció (set_responders)",
  CooldownActive: "todavía no pasó la espera entre pagos de la zona",
  StaleReport: "un reporte o su dato es demasiado viejo, o ese dato ya se usó en un pago",
  ReportsTooFarApart: "los dos reportes, o los datos de los dos satélites, tienen más de 3 h de diferencia",
  BelowMinPayout: "el saldo de la zona no llega al 10 % de lo que corresponde pagar: las firmas siguen sirviendo si entra una donación antes de que venzan",
  NothingToRelease: "la zona no tiene saldo: las firmas siguen sirviendo si entra una donación antes de que venzan",
  NotEnoughHotspots: "el incendio no llega al mínimo de focos de la zona",
  WrongPolygon: "el polígono del reporte no es el de la zona",
  BadReports: "los reportes no son uno por satélite, o son de otra zona",
};
/** Pasa "Error(Contract, #15)" a "NoResponders: la federación todavía no asignó…". */
export function errorDelContrato(texto) {
  const n = /Error\(Contract, #(\d+)\)/i.exec(String(texto))?.[1];
  const nombre = n && ERRORES[n];
  if (!nombre) return String(texto).slice(0, 400);
  return AYUDA[nombre] ? `${nombre}: ${AYUDA[nombre]}` : nombre;
}

/**
 * Acepta el archivo de despliegue de la web (web/public/deployment.stellar.json) o el del oráculo
 * ({ red, rpc, contrato, zona: { id }, federacion }) y devuelve siempre la segunda forma.
 */
export function despliegue(d) {
  const red = d.red ?? { "stellar-testnet": "testnet", "stellar-mainnet": "mainnet" }[d.network];
  if (!REDES[red]) throw new Error(`Red de Stellar desconocida: ${d.red ?? d.network}`);
  const contrato = d.contrato ?? d.fund;
  const zonaId = d.zona?.id ?? d.zoneId;
  const federacion = d.federacion ?? d.federation;
  if (!contrato || !zonaId || !d.rpc) throw new Error("Al archivo de despliegue le falta el contrato, la zona o el RPC.");
  return {
    red,
    rpc: d.rpc,
    horizon: d.horizon ?? REDES[red].horizon,
    explorador: d.explorador ?? d.explorer ?? REDES[red].explorador,
    contrato,
    zona: { id: sinPrefijo(zonaId) },
    // Desde la versión 4 del contrato, el reporte lleva el identificador del incendio.
    version: Number(d.version ?? 3),
    federacion,
  };
}

export const fraseDeRed = (dep) => REDES[dep.red].passphrase;

/** El reporte como lo espera el contrato: un mapa con las claves en orden alfabético. */
export function reporteScVal({ zoneId, polygonHash, sensor, hotspots, observedAt, dataTime, dataHash, incidentId }) {
  const campos = {
    // Solo los contratos desde la versión 4 conocen este campo: a uno anterior no se le manda.
    ...(incidentId && { incident_id: bytes(incidentId) }),
    data_hash: bytes(dataHash),
    data_time: nativeToScVal(dataTime, { type: "u64" }),
    hotspots: nativeToScVal(hotspots, { type: "u32" }),
    observed_at: nativeToScVal(observedAt, { type: "u64" }),
    polygon_hash: bytes(polygonHash),
    sensor: nativeToScVal(sensor, { type: "u32" }),
    zone_id: bytes(zoneId),
  };
  return xdr.ScVal.scvMap(
    Object.keys(campos).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: campos[k] })),
  );
}

/** El camino inverso: del valor que viaja en la transacción al reporte con huellas en hexadecimal. */
export function reporteDeScVal(val) {
  const r = scValToNative(val);
  const hex = (b) => Buffer.from(b).toString("hex");
  return {
    zoneId: hex(r.zone_id),
    polygonHash: hex(r.polygon_hash),
    sensor: Number(r.sensor),
    hotspots: Number(r.hotspots),
    observedAt: Number(r.observed_at),
    dataTime: Number(r.data_time),
    dataHash: hex(r.data_hash),
    ...(r.incident_id && { incidentId: hex(r.incident_id) }),
  };
}

export function conexion(dep) {
  return { server: new rpc.Server(dep.rpc), red: fraseDeRed(dep) };
}

async function armar(server, red, cuenta, op) {
  const origen = await server.getAccount(cuenta);
  return new TransactionBuilder(origen, { fee: BASE_FEE, networkPassphrase: red }).addOperation(op).setTimeout(120).build();
}

/** Lee del contrato sin enviar nada (simulación). `cuenta`: cualquier cuenta que exista en la red. */
export async function leer(dep, cuenta, funcion, ...args) {
  const { server, red } = conexion(dep);
  const sim = await server.simulateTransaction(await armar(server, red, cuenta, new Contract(dep.contrato).call(funcion, ...args)));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${funcion}: ${errorDelContrato(sim.error)}`);
  return scValToNative(sim.result.retval);
}

export const leerZona = (dep, cuenta) => leer(dep, cuenta, "zone", bytes(dep.zona.id));
export const leerOraculo = (dep, cuenta, sensor) => leer(dep, cuenta, "oracle", nativeToScVal(sensor, { type: "u32" }));

/** La llamada a `report_fire` con los reportes dados (uno para autorizar, dos para enviar). */
const llamada = (dep, ...reportes) => new Contract(dep.contrato).call("report_fire", ...reportes.map(reporteScVal));

/**
 * Lo que firma un oráculo: `report_fire` de ESTE contrato con SU reporte como único argumento.
 * Es lo que pide el contrato con `require_auth_for_args`, y no incluye el reporte del otro oráculo.
 */
export function invocacionDeReporte(dep, reporte) {
  const args = llamada(dep, reporte).body.invokeHostFunctionOp.hostFunction.invokeContract;
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args),
    subInvocations: [],
  });
}

/** ¿El reporte del archivo está escrito tal como lo escribe `firmar`? Así lo que se muestra es lo que se firmó. */
export function reporteCanonico(r) {
  const entero = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
  const huella = (h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
  return (
    !!r && entero(r.sensor, 1) && entero(r.hotspots, MAX_FOCOS) && entero(r.observedAt, Number.MAX_SAFE_INTEGER) &&
    entero(r.dataTime, Number.MAX_SAFE_INTEGER) && huella(r.zoneId) && huella(r.polygonHash) && huella(r.dataHash) &&
    (r.incidentId === undefined || huella(r.incidentId))
  );
}

function chequearReporte(r) {
  if (!Number.isInteger(r.hotspots) || r.hotspots < 0 || r.hotspots > MAX_FOCOS) {
    throw new Error(`Cantidad de focos fuera de rango (${r.hotspots}): el reporte admite de 0 a ${MAX_FOCOS}. No firmo.`);
  }
  if (!(r.dataTime <= r.observedAt)) throw new Error("La hora del dato no puede ser posterior a la del reporte. No firmo.");
}

/**
 * Firma la autorización de un oráculo para su reporte. No toca la red: `hasta` es el ledger en que vence.
 * Devuelve el archivo de firma (sin claves) que se le pasa a quien envía.
 */
export async function autorizarReporte(dep, reporte, secreto, hasta) {
  chequearReporte(reporte);
  const clave = Keypair.fromSecret(secreto);
  const entrada = await authorizeInvocation({
    signer: clave,
    validUntilLedgerSeq: hasta,
    invocation: invocacionDeReporte(dep, reporte),
    networkPassphrase: fraseDeRed(dep),
  });
  const { zoneId, polygonHash, sensor, hotspots, observedAt, dataTime, dataHash, incidentId } = reporte;
  return {
    formato: FORMATO_FIRMA,
    red: dep.red,
    contrato: dep.contrato,
    firmante: clave.publicKey(),
    reporte: { zoneId: sinPrefijo(zoneId), polygonHash: sinPrefijo(polygonHash), sensor, hotspots, observedAt, dataTime, dataHash: sinPrefijo(dataHash), ...(incidentId && { incidentId: sinPrefijo(incidentId) }) },
    venceEnLedger: hasta,
    autorizacion: base64(entrada),
  };
}

/**
 * Comprueba un archivo de firma sin confiar en lo que dice: que sea de esta red y este contrato, que la
 * autorización cubra exactamente el reporte que el archivo muestra, y que la firma sea del firmante declarado.
 * Devuelve la autorización lista para poner en la transacción.
 */
export function leerFirma(dep, f) {
  if (f?.formato !== FORMATO_FIRMA) throw new Error("Una de las firmas es de un formato viejo. Hay que volver a firmar con el oráculo actual.");
  if (f.red !== dep.red || f.contrato !== dep.contrato) throw new Error("Una de las firmas es de otro contrato o de otra red.");
  if (!reporteCanonico(f.reporte)) throw new Error("Una de las firmas trae un reporte mal escrito (números como texto o huellas que no son 64 caracteres hexadecimales).");
  let entrada;
  let info;
  try {
    entrada = xdr.SorobanAuthorizationEntry.fromXDR(f.autorizacion, "base64");
    info = inspectAuthEntry(entrada);
  } catch {
    throw new Error("Una de las firmas trae una autorización que no se puede leer.");
  }
  if (base64(entrada.rootInvocation) !== base64(invocacionDeReporte(dep, f.reporte))) {
    throw new Error("Una autorización no corresponde al reporte que muestra su archivo.");
  }
  if (info.address !== f.firmante) throw new Error("Una firma no corresponde a su firmante declarado.");
  const firma = info.signers?.[0]?.signatures?.[0];
  const preimagen = buildAuthorizationEntryPreimage(entrada, info.signatureExpirationLedger, fraseDeRed(dep));
  const valida =
    firma?.publicKey === f.firmante &&
    Keypair.fromPublicKey(f.firmante).verify(hash(Buffer.from(preimagen.toXDR())), Buffer.from(firma.signature));
  if (!valida) throw new Error("Una firma no corresponde a su firmante declarado.");
  return { entrada, venceEnLedger: info.signatureExpirationLedger };
}

/**
 * Manda `report_fire(a, b)` con las autorizaciones ya firmadas.
 * `remitente`: la clave que paga la comisión de red; no hace falta que sea un oráculo.
 * Devuelve { hash, estado, evento }.
 */
export async function enviarAutorizados(dep, reportes, autorizaciones, remitente) {
  const { server, red } = conexion(dep);
  const paga = Keypair.fromSecret(remitente);
  const op = llamada(dep, ...reportes);
  op.body.invokeHostFunctionOp.auth = autorizaciones;
  const tx = await armar(server, red, paga.publicKey(), op);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`El contrato rechazó el reporte. ${errorDelContrato(sim.error)}`);
  const final = rpc.assembleTransaction(tx, sim).build();
  final.sign(paga);

  const envio = await server.sendTransaction(final);
  if (envio.status === "ERROR") throw new Error(`La red rechazó la transacción: ${JSON.stringify(envio.errorResult)}`);
  if (envio.status === "TRY_AGAIN_LATER") throw new Error("La red está ocupada y no tomó la transacción. No se envió nada: probá de nuevo en un rato.");
  const r = await esperarTransaccion((h) => server.getTransaction(h), envio.hash);
  return { hash: envio.hash, estado: r.status, evento: r.status === "SUCCESS" ? scValToNative(r.returnValue) : null };
}

/** Tiempo máximo de espera de una transacción: algo más que su vigencia (120 s). Pasado eso, ya no puede entrar. */
export const ESPERA_MAXIMA_MS = 150_000;

/**
 * Consulta una transacción hasta que la red diga si entró o no. No espera para siempre: si pasa `maximoMs`
 * sin respuesta, avisa con el hash para que se pueda mirar a mano. Una consulta que falla se reintenta.
 */
export async function esperarTransaccion(consultar, hashTx, { maximoMs = ESPERA_MAXIMA_MS, cadaMs = 1500 } = {}) {
  const fin = Date.now() + maximoMs;
  for (;;) {
    await new Promise((ok) => setTimeout(ok, cadaMs));
    let r = null;
    try {
      r = await consultar(hashTx);
    } catch {
      // la red no contestó esta vez: se vuelve a preguntar
    }
    if (r && r.status !== "NOT_FOUND") return r;
    if (Date.now() >= fin) {
      throw new Error(`La red no confirmó la transacción ${hashTx} a tiempo. Puede haber entrado igual: mirala en el explorador antes de reenviar.`);
    }
  }
}

/** Ledger en que vence una autorización firmada ahora. */
export async function ledgerDeVencimiento(dep) {
  return (await conexion(dep).server.getLatestLedger()).sequence + VIGENCIA_LEDGERS;
}

/**
 * Las dos claves en un solo proceso: solo para la demo. `oraculos`: las claves secretas del sensor 0 y del 1.
 * En la operación real cada oráculo firma en su máquina (`autorizarReporte`) y otro envía (`enviarAutorizados`).
 */
export async function enviarReportes(dep, reportes, { oraculos, remitente }) {
  const hasta = await ledgerDeVencimiento(dep);
  const firmas = [];
  for (const r of reportes) firmas.push(await autorizarReporte(dep, r, oraculos[r.sensor], hasta));
  return enviarAutorizados(dep, reportes, firmas.map((f) => leerFirma(dep, f).entrada), remitente);
}
