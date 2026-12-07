// Buzón de firmas: cada oráculo firma solo en su máquina y deja la firma en una issue de GitHub;
// el que tiene --enviar junta las dos y manda la liberación. Así nadie tiene que esperar al otro.
//
//   node src/buzon.mjs --oraculo 0 --issue 58                 (oráculo 0: firma y publica)
//   node src/buzon.mjs --oraculo 1 --issue 58 --enviar        (oráculo 1: firma, publica y envía el par)
//
// Opciones: --cada <minutos> (20) · --hasta <HH:MM, hora argentina> (19:30) · --siempre (no corta nunca) · --repo <dueño/nombre>
//           Con --siempre queda como firma automática: cada operador lo deja corriendo y firma solo cuando hay dato nuevo.
//           --autores <login1,login2> (cuentas de GitHub cuyas firmas se aceptan; por defecto, las de AUTORES en buzon-lib.mjs)
//
// Qué viaja por la issue: solo el archivo de firma (el reporte y la autorización del oráculo). No tiene claves.
// El contrato acepta las dos firmas con hasta 3 h de diferencia (MAX_REPORT_SPREAD) y de no más de 6 h.
// Para enviar, paga la comisión de red SENDER_SECRET; si no está, se usa la clave del oráculo.
// Necesita: el CLI `gh` con sesión iniciada y ORACLE<N>_SECRET en ../.env.local (o en el entorno).
// Con MAP_KEY baja los datos de la API de FIRMS; sin ella, los archivos públicos de 48 h.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AUTORES, comentarioDeFirma, firmaMasNueva, motivoParaEsperar } from "./buzon-lib.mjs";
import { publicarDatos } from "./publicar-datos.mjs";
import { despliegue, leerFirma } from "./stellar.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const relayer = resolve(aqui, "..");
const raiz = resolve(relayer, "..");
const args = process.argv.slice(2);
const valor = (o, d) => (args.includes(o) ? args[args.indexOf(o) + 1] : d);

const n = Number(valor("--oraculo"));
const issue = valor("--issue");
const enviar = args.includes("--enviar");
const cadaMin = Number(valor("--cada", "20"));
if (!(cadaMin >= 1)) {
  console.error("--cada va en minutos y como mínimo es 1.");
  process.exit(2);
}
const hasta = valor("--hasta", "19:30");
const repo = valor("--repo", "jfacundoayala/brasa");
const autores = valor("--autores", AUTORES.join(",")).split(",").map((a) => a.trim()).filter(Boolean);

if (![0, 1].includes(n) || !issue) {
  console.error("Uso: node src/buzon.mjs --oraculo 0|1 --issue <número> [--enviar] [--cada 20] [--hasta 19:30]");
  process.exit(2);
}

// Entorno: ../.env.local si existe (las claves quedan en este proceso y sus hijos; nunca se imprimen).
const envLocal = resolve(raiz, ".env.local");
if (existsSync(envLocal)) process.loadEnvFile(envLocal);
// Contrato: el de web/public/deployment.stellar.json (se puede cambiar con STELLAR_DEPLOYMENT_FILE).
const origenDatos = process.env.MAP_KEY ? "--live" : "--publico";

// Cada paso tiene un tiempo límite: si la red se cuelga, el buzón sigue con el próximo ciclo en vez de quedarse esperando.
const corre = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { cwd: relayer, encoding: "utf8", env: process.env, timeout: 5 * 60 * 1000, ...opts });
const nodo = (argv) => corre(process.execPath, argv);
// A `gh` no le hacen falta las claves: se le pasa el entorno sin ellas.
const sinClaves = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SECRET|MAP_KEY/.test(k)));
const gh = (argv) => corre("gh", argv, { env: sinClaves, timeout: 60 * 1000 });

/** El contrato al que se le habla, igual que lo elige `index.mjs` (para comprobar las firmas del buzón). */
function leerDespliegue() {
  const local = resolve(raiz, "stellar", "deployment.json");
  const archivo = process.env.STELLAR_DEPLOYMENT_FILE || (existsSync(local) ? local : resolve(raiz, "web", "public", "deployment.stellar.json"));
  return despliegue(JSON.parse(readFileSync(archivo, "utf8")));
}
const dep = leerDespliegue();
const hora = () => new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });
const log = (m) => console.log(`[${hora()}] ${m}`);

function limite() {
  if (args.includes("--siempre")) return Infinity;
  const [h, m] = hasta.split(":").map(Number);
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  return new Date(`${hoy}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00-03:00`).getTime();
}

function chequeos() {
  if (!process.env[`ORACLE${n}_SECRET`]) throw new Error(`Falta ORACLE${n}_SECRET en ../.env.local o en el entorno.`);
  // Se prueba la API de verdad (gh auth status puede fallar por una sesión vieja aunque la activa ande).
  if (gh(["api", `repos/${repo}`, "--jq", ".full_name"]).status !== 0)
    throw new Error(`El CLI gh no puede leer ${repo}: corré \`gh auth login\` con una cuenta que tenga acceso al repo.`);
}

/** Carpeta con los CSV de la última firma (ver archivo.mjs). */
let copia = null;

/** Firma con este oráculo. Devuelve el objeto de la firma o null si el oráculo se negó (por ejemplo, menos focos que el mínimo). */
function firmar() {
  const archivo = join(relayer, `firma-oraculo${n}.json`);
  rmSync(archivo, { force: true });
  const r = nodo(["src/index.mjs", "firmar", "--oraculo", String(n), origenDatos]);
  const salida = `${r.stdout ?? ""}${r.stderr ?? ""}`.split("\n").filter((l) => l.trim() && !/secret/i.test(l));
  log(salida.slice(-2).join(" | ") || "(sin salida)");
  // `firmar` deja una copia de los CSV que usó; se publica si esta firma termina en una liberación.
  copia = (salida.join("\n").match(/Copia de los datos de FIRMS: (.+?)  \(/) ?? [])[1] ?? copia;
  return existsSync(archivo) ? JSON.parse(readFileSync(archivo, "utf8")) : null;
}

function publicar(f) {
  const cuerpo = comentarioDeFirma(f, n);
  const tmp = join(mkdtempSync(join(tmpdir(), "buzon-")), "c.md");
  writeFileSync(tmp, cuerpo);
  const p = gh(["issue", "comment", issue, "-R", repo, "--body-file", tmp]);
  if (p.status !== 0) throw new Error(`No pude publicar la firma en la issue ${issue}: ${p.stderr}`);
  log(`Firma publicada en la issue ${issue}.`);
}

/** La firma más nueva del otro oráculo que dejó el buzón (solo de las cuentas del equipo). */
function firmaDelOtro() {
  const r = gh(["api", `repos/${repo}/issues/${issue}/comments`, "--paginate"]);
  // Solo cuentan las firmas que de verdad cubren el reporte que muestran, para este contrato y esta red.
  return r.status === 0 ? firmaMasNueva(r.stdout, 1 - n, { autores, valida: (f) => !!leerFirma(dep, f) }) : null;
}

function intentarEnvio(mia, otra) {
  const motivo = motivoParaEsperar(mia, otra);
  if (motivo) { log(motivo); return null; }
  const dir = mkdtempSync(join(tmpdir(), "buzon-"));
  const f0 = join(dir, "firma-oraculo0.json"), f1 = join(dir, "firma-oraculo1.json");
  writeFileSync(n === 0 ? f0 : f1, JSON.stringify(mia, null, 2));
  writeFileSync(n === 0 ? f1 : f0, JSON.stringify(otra, null, 2));
  log("Tengo las dos firmas: mando la liberación al contrato…");
  const r = nodo(["src/index.mjs", "enviar", f0, f1]);
  const salida = `${r.stdout ?? ""}${r.stderr ?? ""}`.split("\n").filter((l) => l.trim() && !/secret/i.test(l));
  console.log(salida.join("\n"));
  if (r.status !== 0) return null;
  // `enviar` termina con "Transacción: <hash>" y, en la línea siguiente, el enlace al explorador.
  const tx = (salida.join(" ").match(/Transacción: ([0-9a-f]{64})/) ?? [])[1];
  const enlace = salida.find((l) => /^https:\/\/\S+\/tx\/[0-9a-f]{64}$/.test(l.trim()))?.trim();
  return { tx: tx ?? "enviada", enlace: enlace ?? "" };
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

chequeos();
log(`Buzón de firmas: oráculo ${n}, issue ${issue}${enviar ? ", envía el par" : ""}. Intento cada ${cadaMin} min hasta las ${hasta}.`);
let mia = null;
while (Date.now() < limite()) {
  // Firmo de nuevo si no tengo firma o si la mía tiene más de 2 h (para quedar cerca del otro oráculo).
  if (!mia || Date.now() / 1000 - Number(mia.reporte.observedAt) > 2 * 3600) {
    const f = firmar();
    if (f) {
      // Si GitHub no responde, la firma queda para el próximo ciclo: el buzón no se cae.
      try { publicar(f); mia = f; } catch (e) { log(String(e.message ?? e).slice(0, 200)); }
    }
  }
  if (enviar && mia) {
    const otra = firmaDelOtro();
    if (!otra) log(`Todavía no hay firma del oráculo ${1 - n} en el buzón.`);
    else {
      const envio = intentarEnvio(mia, otra);
      if (envio) {
        const tmp = join(mkdtempSync(join(tmpdir(), "buzon-")), "c.md");
        // Los datos con los que se firmó quedan publicados: sin ellos nadie puede rehacer la huella del reporte.
        let datos = "";
        if (copia) {
          try { datos = `\nDatos de NASA FIRMS de este reporte: ${publicarDatos(copia, { repo })}`; }
          catch (e) { log(`No pude publicar los datos (${String(e.message ?? e).slice(0, 160)}). Subilos a mano: node src/publicar-datos.mjs ${copia}`); }
        }
        writeFileSync(tmp, `**Liberación enviada** con las dos firmas. Transacción: \`${envio.tx}\`\n${envio.enlace}${datos}`);
        gh(["issue", "comment", issue, "-R", repo, "--body-file", tmp]);
        log(`Listo: liberación enviada (${envio.tx}).`);
        process.exit(0);
      }
    }
  }
  if (!enviar && mia) { log("Firma publicada: el otro oráculo arma el par y lo envía."); }
  await esperar(cadaMin * 60 * 1000);
}
log(`Llegó la hora límite (${hasta}) sin liberación. Si no hubo un incendio visto por los dos satélites, es la regla funcionando.`);
process.exit(3);
