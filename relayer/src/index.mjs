// Oráculo de brasa.
//
//   node src/index.mjs preparar            Arma web/public/focos.json con los focos para el mapa (datos guardados o --live).
//   node src/index.mjs reportar            Cuenta focos por capas y manda el par de reportes al contrato de Stellar.
//                                          Las DOS claves en un solo proceso: solo demo. Con --simular no envía ni pide claves.
//                                          (`reportar-stellar` es el mismo comando, con su nombre anterior.)
//   node src/index.mjs firmar --oraculo N  Cada oráculo autoriza SU reporte con SU clave y escribe firma-oraculoN.json (sin claves).
//   node src/index.mjs enviar f0.json f1.json  Una cuenta cualquiera manda el par al contrato (así los oráculos son de verdad independientes).
//   node src/index.mjs verificar-hash      Muestra la huella (data_hash) de los datos de cada sensor.
//   node src/index.mjs verificar-hash --tx <hash>
//                                          Lee un report_fire de la cadena, recalcula las huellas y dice si coinciden.
//   node src/index.mjs verificar-hash --archivo <tx.json>
//                                          Lo mismo, con una copia guardada de la transacción (como la devuelve Horizon).
//
// Opciones:  --live  baja datos de la API de FIRMS (necesita MAP_KEY en el entorno).
//            --publico  baja los archivos públicos de 48 h de FIRMS (sin clave). Cuenta como dato en vivo.
//            Sin --live usa los datos reales guardados en sample-data/ ("datos guardados", se avisa en pantalla).
//            A la cadena se reporta solo con datos en vivo: el contrato rechaza datos de NASA de más de 24 h.
//            --datos <carpeta>  usa los CSV de otra carpeta (mismos nombres de archivo que sample-data/).
// Claves:    ORACLE0_SECRET y ORACLE1_SECRET (claves secretas de Stellar, solo de la red de prueba) y, para pagar la
//            comisión de red, SENDER_SECRET. Van en el entorno; no se escriben en ningún archivo.
// Contrato:  web/public/deployment.stellar.json. Se cambia con STELLAR_DEPLOYMENT_FILE o dejando stellar/deployment.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BBOX, POLIGONO_SALTA, SENSORES, SENSOR_EXTRA, bajarFirmsTexto, bajarFirmsPublicoTexto, parseCsv, cargarCsvLocal, nivelConfianza, resumir, cruzarSensores, huellaPoligono } from "./firms.mjs";
import { agruparIncendios } from "./incendios.mjs";
import { cargarMapas, contarPorCapas, idIncendio } from "./capas.mjs";
import { autorizarReporte, despliegue, enviarAutorizados, enviarReportes, fraseDeRed, ledgerDeVencimiento, leerFirma, leerOraculo, leerZona } from "./stellar.mjs";
import { guardarDatosDelReporte, sello } from "./archivo.mjs";
import { decodificarReportFire, verificarReportes } from "./verificar.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "..", "..");

const MAX_DATA_AGE = 24 * 3600; // igual que en el contrato
const MAX_REPORT_SPREAD = 3 * 3600;
const MAX_DATA_SPREAD = 3 * 3600; // igual que en el contrato: los dos datos tienen que ser de la misma pasada

const args = process.argv.slice(2);
const orden = args[0];
// Una opción mal escrita no se ignora: `reportar --simluar` enviaría una transacción de verdad.
// Vale también para un guion solo (`-simular`) y para la raya que ponen algunos editores al pegar (`—simular`).
const OPCIONES = { "--live": 0, "--publico": 0, "--simular": 0, "--datos": 1, "--oraculo": 1, "--tx": 1, "--archivo": 1 };
for (let i = 1; i < args.length; i++) {
  if (!/^[-–—]/.test(args[i])) continue;
  if (!(args[i] in OPCIONES)) {
    console.error(`No conozco la opción ${args[i]}. Las que hay: ${Object.keys(OPCIONES).join(", ")}. No hice nada.`);
    process.exit(2);
  }
  i += OPCIONES[args[i]];
}
const publico = args.includes("--publico");
const vivo = args.includes("--live") || publico;
const opcion = (nombre) => {
  const i = args.indexOf(nombre);
  if (i === -1) return undefined;
  const v = args[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`Falta el valor de ${nombre}.`);
  return v;
};
const muestras = resolve(opcion("--datos") ?? resolve(aqui, "..", "sample-data"));

// Mapas de las capas de detección (fuentes fijas y uso del suelo). Van en el repo, con su huella.
const mapas = cargarMapas(new URL("../sample-data/", import.meta.url));
// Detalle del conteo capa por capa de la última lectura.
let capas;

// CSV tal cual llegó de FIRMS en esta corrida (solo con --live), para guardarlo junto al reporte.
const crudos = {};

/**
 * `referencia`: la hora del reporte (segundos UTC). Con ella, el incendio elegido tiene que haberse visto en las
 * 24 h anteriores. Sin ella (datos guardados, que son viejos) no se pide frescura.
 */
async function leerDatos(referencia) {
  const out = {};
  for (const s of [...SENSORES, SENSOR_EXTRA]) {
    let filas;
    if (publico) {
      crudos[s.clave] = await bajarFirmsPublicoTexto(s.publico);
      filas = parseCsv(crudos[s.clave]);
    } else if (vivo) {
      const key = process.env.MAP_KEY;
      if (!key) throw new Error("Con --live hace falta MAP_KEY en el entorno (la sacás gratis en firms.modaps.eosdis.nasa.gov/api/map_key).");
      crudos[s.clave] = await bajarFirmsTexto(s.fuenteApi, key);
      filas = parseCsv(crudos[s.clave]);
    } else {
      filas = cargarCsvLocal(resolve(muestras, s.archivo));
    }
    out[s.clave] = resumir(filas);
  }
  cruzarSensores(out); // regla anterior: focos que el otro satélite también vio a menos de 2 km (`confirmados`)
  // Regla vigente: el incendio más grande que ven los dos satélites, sin fuentes fijas ni cultivos (`incendio`).
  capas = contarPorCapas(out, SENSORES.map((s) => s.clave), { ...mapas, frescoDesde: referencia ? referencia - MAX_DATA_AGE : 0 });
  return out;
}

/** Qué incendio se reporta y, si hay uno que todavía no persiste, cuál queda en espera. */
function textoIncendio() {
  const { incendio: i, enEspera: e, diasMin } = capas;
  const lineas = [i ? `Incendio elegido: ${i.lat}, ${i.lon}, visto en ${i.dias} días y ${i.pasadas} pasadas.` : `Ningún incendio visto por los dos satélites en ${diasMin} días distintos.`];
  if (e) lineas.push(`En espera: ${e.lat}, ${e.lon}, ${e.focos} focos, visto en ${e.dias} día. No se reporta hasta que se vea en ${diasMin}.`);
  return lineas;
}

const textoCapas = (s, c) =>
  `${s.nombre}: ${c.enIncendio} focos en el incendio (alta confianza ${c.altaConfianza} → sin fuentes fijas ${c.sinFuentesFijas} → fuera de cultivo ${c.fueraDeCultivo} → en el incendio más grande ${c.enIncendio})`;

/** Con --live, deja una copia de los CSV usados para que cualquiera pueda rehacer la huella. */
function guardarCopia(datos) {
  if (!vivo) return;
  const carpeta = guardarDatosDelReporte(resolve(raiz, "datos-reportes"), sello(), [...SENSORES, SENSOR_EXTRA], crudos, datos);
  console.log(`Copia de los datos de FIRMS: ${carpeta}  (publicala; se verifica con verificar-hash --datos <esa carpeta>)`);
}

async function preparar() {
  const datos = await leerDatos(vivo ? horaActual() : undefined);
  const focos = [];
  for (const [sensor, r] of Object.entries(datos)) {
    for (const f of r.focos) {
      focos.push({
        lat: Number(f.latitude),
        lon: Number(f.longitude),
        sensor,
        confianza: nivelConfianza(f),
        fecha: f.acq_date,
        hora: String(f.acq_time).padStart(4, "0"),
        // Potencia del fuego (FRP, en megavatios): la NASA la usa como medida de intensidad.
        ...(Number.isFinite(Number(f.frp)) && { frp: Number(f.frp) }),
      });
    }
  }
  const salida = {
    generatedAt: new Date().toISOString(),
    datosGuardados: !vivo,
    fuente: "NASA FIRMS (VIIRS NOAA-20, VIIRS NOAA-21, MODIS)",
    zona: { nombre: "Salta", bbox: BBOX, poligono: POLIGONO_SALTA },
    conteo: Object.fromEntries(
      Object.entries(datos).map(([k, r]) => [k, { total: r.total, altaConfianza: r.altaConfianza, ...(r.confirmados !== undefined && { confirmados: r.confirmados }), ...(r.incendio !== undefined && { incendio: r.incendio }) }])
    ),
    capas: { ...capas, mapas: mapas.huellas },
    ultimaDeteccionUtc: Math.max(0, ...SENSORES.map((s) => datos[s.clave].ultimaDeteccionUtc)),
    incendios: agruparIncendios(focos),
    focos,
  };
  const destino = resolve(raiz, "web", "public", "focos.json");
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, JSON.stringify(salida));
  console.log(`focos.json: ${focos.length} focos (${vivo ? "en vivo" : "datos guardados"})`, salida.conteo);
}


/** El contrato y la zona a los que se reporta. */
function leerDespliegue() {
  const local = resolve(raiz, "stellar", "deployment.json");
  const archivo = process.env.STELLAR_DEPLOYMENT_FILE || (existsSync(local) ? local : resolve(raiz, "web", "public", "deployment.stellar.json"));
  if (!existsSync(archivo)) throw new Error(`No encuentro ${archivo}.`);
  const dep = despliegue(JSON.parse(readFileSync(archivo, "utf8")));
  if (!dep.federacion) throw new Error(`A ${archivo} le falta la cuenta de la federación (se usa para leer el contrato).`);
  // Se dice siempre a qué contrato se le habla: un stellar/deployment.json viejo pisa al publicado sin avisar.
  console.log(`Contrato ${dep.contrato} en ${dep.red} (según ${archivo}).`);
  return dep;
}

/** La zona del contrato, después de comprobar que el polígono local es el que ella guarda. */
async function zonaConPoligono(dep) {
  const zona = await leerZona(dep, dep.federacion);
  const polygonHash = huellaPoligono().replace(/^0x/, "");
  if (polygonHash !== Buffer.from(zona.polygon_hash).toString("hex")) throw new Error("El polígono local no es el de la zona en el contrato. No sigo.");
  return { zona, polygonHash };
}

/** El reporte de un sensor con los datos de esta corrida. */
function armarReporte(dep, s, r, polygonHash, ahora) {
  // La hora del dato es la de la detección más nueva de este satélite DENTRO del incendio elegido (ver capas.mjs).
  const incidentId = dep.version >= 4 && capas?.incendio ? idIncendio(dep.zona.id, capas.incendio.lat, capas.incendio.lon) : undefined;
  return { zoneId: dep.zona.id, polygonHash, sensor: s.id, hotspots: r.incendio, observedAt: ahora, dataTime: Math.min(r.horaIncendio, ahora), dataHash: r.dataHash, ...(incidentId && { incidentId }), nombre: s.nombre, ultima: r.horaIncendio };
}

function chequearFrescura(r, ahora, verbo) {
  if (!r.ultima || ahora - r.dataTime > MAX_DATA_AGE) throw new Error(`${r.nombre}: la última vez que vio ese incendio fue hace más de 24 h (o no lo vio). No ${verbo}: el contrato lo rechazaría.`);
}

const horaActual = () => Math.floor(Date.now() / 1000) - 30; // margen por si el reloj local va adelantado

function mostrarResultado(dep, r) {
  console.log(`Estado: ${r.estado}. Transacción: ${r.hash}${r.evento !== null ? `. Evento #${r.evento}` : ""}`);
  console.log(`${dep.explorador}/tx/${r.hash}`);
  if (r.estado !== "SUCCESS") process.exitCode = 1;
}

/** Cuenta por capas y manda el par de reportes al contrato. Las DOS claves en un proceso: solo demo. */
async function reportar() {
  const dep = leerDespliegue();
  if (!vivo) throw new Error("A la cadena se reporta solo con datos en vivo (--live o --publico).");
  const ahora = horaActual();
  const datos = await leerDatos(ahora);
  guardarCopia(datos);
  const { zona, polygonHash } = await zonaConPoligono(dep);
  const reportes = SENSORES.map((s) => {
    console.log(textoCapas(s, capas.porSensor[s.clave]));
    return armarReporte(dep, s, datos[s.clave], polygonHash, ahora);
  });
  for (const l of textoIncendio()) console.log(l);
  const menor = Math.min(...reportes.map((r) => r.hotspots));
  if (menor < zona.min_hotspots) {
    console.log(`No envío: el incendio tiene ${menor} focos y el mínimo de la zona es ${zona.min_hotspots}. No hay nada que pagar.`);
    return;
  }
  for (const r of reportes) chequearFrescura(r, ahora, "envío");
  if (args.includes("--simular")) {
    console.log(`Simulación: se enviarían ${reportes.map((r) => r.hotspots).join(" y ")} focos. No envié nada.`);
    return;
  }
  const { ORACLE0_SECRET, ORACLE1_SECRET, SENDER_SECRET } = process.env;
  if (!ORACLE0_SECRET || !ORACLE1_SECRET) throw new Error("Faltan ORACLE0_SECRET y ORACLE1_SECRET en el entorno.");
  mostrarResultado(dep, await enviarReportes(dep, reportes, { oraculos: [ORACLE0_SECRET, ORACLE1_SECRET], remitente: SENDER_SECRET || ORACLE0_SECRET }));
}

// --- Dos personas, dos claves: cada oráculo autoriza SU reporte en SU máquina y una cuenta cualquiera manda el par. ---

/** node src/index.mjs firmar --oraculo 0|1 --live  ->  escribe firma-oraculo<N>.json (sin claves). Usa ORACLE<N>_SECRET. */
async function firmar() {
  const n = Number(opcion("--oraculo"));
  if (![0, 1].includes(n)) throw new Error("Usá --oraculo 0 o --oraculo 1.");
  const secreto = process.env[`ORACLE${n}_SECRET`];
  if (!secreto) throw new Error(`Falta ORACLE${n}_SECRET en el entorno (solo la clave de este oráculo).`);
  if (!vivo) throw new Error("Se firma solo con datos en vivo (--live o --publico).");
  const dep = leerDespliegue();
  const s = SENSORES[n];
  const ahora = horaActual();
  const datos = await leerDatos(ahora);
  guardarCopia(datos);
  const { zona, polygonHash } = await zonaConPoligono(dep);
  const reporte = armarReporte(dep, s, datos[s.clave], polygonHash, ahora);
  for (const l of textoIncendio()) console.log(l);
  if (reporte.hotspots < zona.min_hotspots) {
    throw new Error(`${textoCapas(s, capas.porSensor[s.clave])}; el mínimo de la zona es ${zona.min_hotspots}. No firmo.`);
  }
  chequearFrescura(reporte, ahora, "firmo");
  const f = await autorizarReporte(dep, reporte, secreto, await ledgerDeVencimiento(dep));
  const archivo = resolve(process.cwd(), `firma-oraculo${n}.json`);
  writeFileSync(archivo, JSON.stringify(f, null, 2) + "\n");
  console.log(`${textoCapas(s, capas.porSensor[s.clave])}, dato de ${new Date(reporte.dataTime * 1000).toISOString()}, firma de ${f.firmante}`);
  console.log(`Escribí ${archivo}. No tiene claves: se le puede pasar a quien envía.`);
}

/** node src/index.mjs enviar firma-oraculo0.json firma-oraculo1.json  ->  manda el par al contrato. Paga la comisión SENDER_SECRET. */
async function enviar() {
  const archivos = args.slice(1).filter((a) => !a.startsWith("--"));
  if (archivos.length !== 2) throw new Error("Uso: enviar firma-oraculo0.json firma-oraculo1.json");
  const dep = leerDespliegue();
  const firmas = archivos.map((a) => JSON.parse(readFileSync(a, "utf8")));
  const entradas = firmas.map((f) => leerFirma(dep, f).entrada);
  const pares = firmas.map((f, i) => ({ f, entrada: entradas[i] })).sort((a, b) => a.f.reporte.sensor - b.f.reporte.sensor);
  if (pares[0].f.reporte.sensor === pares[1].f.reporte.sensor) throw new Error("Las dos firmas son del mismo sensor: hacen falta sensores distintos.");
  if (Math.abs(pares[0].f.reporte.observedAt - pares[1].f.reporte.observedAt) > MAX_REPORT_SPREAD) {
    throw new Error("Las dos firmas tienen más de 3 h de diferencia: el contrato las rechazaría.");
  }
  if (Math.abs(pares[0].f.reporte.dataTime - pares[1].f.reporte.dataTime) > MAX_DATA_SPREAD) {
    throw new Error("Los dos satélites vieron el incendio con más de 3 h de diferencia: no es la misma pasada y el contrato lo rechazaría. Hay que esperar una pasada en la que lo vean los dos.");
  }
  // El contrato exige que cada reporte lo autorice el oráculo de ese sensor: se comprueba antes de enviar.
  for (const { f } of pares) {
    const esperado = await leerOraculo(dep, dep.federacion, f.reporte.sensor);
    if (f.firmante !== esperado) throw new Error(`La firma del sensor ${f.reporte.sensor} es de ${f.firmante}, pero el contrato espera ${esperado}.`);
  }
  // Con `||`: la plantilla .env trae las variables vacías, y una cadena vacía no es una clave.
  const remitente = process.env.SENDER_SECRET || process.env.ORACLE0_SECRET || process.env.ORACLE1_SECRET;
  if (!remitente) throw new Error("Falta una clave para pagar la comisión de red (SENDER_SECRET).");
  console.log(`Envío ${pares.map((p) => p.f.reporte.hotspots).join(" y ")} focos, firmados por ${pares.map((p) => p.f.firmante).join(" y ")}.`);
  mostrarResultado(dep, await enviarAutorizados(dep, pares.map((p) => p.f.reporte), pares.map((p) => p.entrada), remitente));
}

/** La transacción tal como la devuelve Horizon: de la red (--tx) o de una copia guardada (--archivo). */
async function traerTransaccion(dep) {
  const archivo = opcion("--archivo");
  if (archivo) return JSON.parse(readFileSync(archivo, "utf8"));
  const hash = opcion("--tx").replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(hash)) throw new Error("El hash de una transacción de Stellar son 64 caracteres hexadecimales.");
  const r = await fetch(`${dep.horizon}/transactions/${hash}`);
  if (r.status === 404) throw new Error(`No encuentro la transacción ${hash} en ${dep.horizon}. Si es vieja o la red de prueba se reinició, usá una copia guardada con --archivo.`);
  if (!r.ok) throw new Error(`${dep.horizon} respondió ${r.status}.`);
  return r.json();
}

async function verificarHash() {
  const conTx = opcion("--tx") || opcion("--archivo");
  // Con una transacción, el conteo se rehace con la hora de ESE reporte, que es la que usó el oráculo.
  let dep, tx, decodificada;
  if (conTx) {
    dep = leerDespliegue();
    tx = await traerTransaccion(dep);
    decodificada = decodificarReportFire(tx.envelope_xdr, fraseDeRed(dep));
  }
  const datos = await leerDatos(conTx ? Math.min(...decodificada.reportes.map((r) => r.reporte.observedAt)) : vivo ? horaActual() : undefined);
  const origen = vivo ? "datos de FIRMS en vivo" : `datos guardados en ${muestras}`;

  if (!conTx) {
    console.log(`Huellas (data_hash) recalculadas con ${origen}:`);
    for (const s of SENSORES) {
      const r = datos[s.clave];
      const hora = r.horaIncendio ? new Date(r.horaIncendio * 1000).toISOString() : "sin incendio";
      console.log(`  ${s.nombre}: ${r.dataHash}  (hora del dato, la última vez que vio el incendio: ${hora})`);
      console.log(`    ${textoCapas(s, capas.porSensor[s.clave])}`);
    }
    for (const l of textoIncendio()) console.log(`  ${l}`);
    console.log(`  Mapa de fuentes fijas: ${mapas.huellas.fuentesFijas}`);
    console.log(`  Mapa de uso del suelo: ${mapas.huellas.usoDelSuelo}`);
    console.log(`  Polígono (polygon_hash): ${huellaPoligono()}`);
    console.log("Para comparar con la cadena: node src/index.mjs verificar-hash --tx <hash de la transacción report_fire>");
    return;
  }

  const { contrato, reportes } = decodificada;
  // Una transacción que falló, o de otro contrato, no es un pago del fondo aunque sus datos coincidan.
  const fallo = tx.successful === false;
  const ajeno = contrato !== dep.contrato;
  if (fallo) console.log("AVISO: esa transacción falló en la cadena: no pagó nada. Igual comparo lo que se envió.");
  if (ajeno) console.log(`AVISO: la transacción es de otro contrato (${contrato}), no del que figura en el despliegue (${dep.contrato}).`);
  const resultados = verificarReportes(reportes, datos);

  console.log(`Transacción ${tx.hash ?? tx.id} (contrato ${contrato}), comparada con ${origen}:`);
  const iso = (t) => (t ? new Date(t * 1000).toISOString() : "sin dato");
  for (const r of resultados) {
    if (r.error) {
      console.log(`  ${r.nombre}: ERROR, ${r.error}`);
      continue;
    }
    console.log(`  ${r.nombre}: ${r.ok ? "COINCIDE" : "NO COINCIDE"}`);
    console.log(`    huella en la cadena:  ${r.dataHashCadena}`);
    console.log(`    huella recalculada:   ${r.dataHashRecalculado.replace(/^0x/, "")}${r.huellaOk ? "" : "  <- distinta"}`);
    console.log(`    focos en la cadena: ${r.focosCadena}; recalculados: ${r.focosRecalculados} (de ${r.focosAltaConfianza} de alta confianza)${r.focosOk ? "" : "  <- distintos"}`);
    console.log(`    hora del dato en la cadena: ${iso(r.horaCadena)}; recalculada: ${iso(r.horaRecalculada)}${r.horaOk ? "" : "  <- distinta"}${r.reglaHora === "anterior" ? "  (regla anterior: la detección más nueva de la provincia)" : ""}`);
    console.log(`    polígono: ${r.poligonoOk ? "el mismo" : `distinto (cadena ${r.poligonoCadena}, local ${r.poligonoLocal})`}`);
    if (r.firmante) console.log(`    autorizado por: ${r.firmante}`);
  }
  if (resultados.some((r) => !r.ok)) {
    console.log("Resultado: NO COINCIDE. Los datos que tenés no son los que usó el oráculo (o el reporte se armó con otros).");
    process.exitCode = 1;
  } else if (fallo || ajeno) {
    console.log(`Resultado: NO ES UN PAGO DEL FONDO. Los datos coinciden, pero ${fallo ? "la transacción falló en la cadena" : "la transacción es de otro contrato"}.`);
    process.exitCode = 1;
  } else {
    console.log("Resultado: COINCIDE. El reporte en la cadena se armó exactamente con estos datos de NASA FIRMS.");
  }
}

try {
  if (orden === "preparar") await preparar();
  else if (orden === "reportar" || orden === "reportar-stellar") await reportar();
  else if (orden === "firmar") await firmar();
  else if (orden === "enviar") await enviar();
  else if (orden === "verificar-hash") await verificarHash();
  else {
    console.log("Uso: node src/index.mjs preparar | reportar [--simular] | firmar --oraculo 0|1 | enviar <firma0.json> <firma1.json> | verificar-hash [--tx <hash> | --archivo <tx.json>]   [--live | --publico] [--datos <carpeta>]");
    process.exit(2);
  }
} catch (e) {
  console.error(String(e.message ?? e).slice(0, 500));
  process.exit(1);
}
