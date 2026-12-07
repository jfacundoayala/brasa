// Vigía: mira los eventos del contrato y avisa de los que cambian quién manda o quién cobra.
//
//   node src/vigia.mjs [--ledgers N]     imprime en JSON los eventos sensibles de los últimos N ledgers
//
// No lleva claves ni firma nada: solo lee. Lo corre .github/workflows/vigia.yml, que abre un aviso por cada evento
// para que lo vean todas las personas que siguen el repositorio. Qué hacer con cada aviso: docs/seguridad/PLAN-DE-INCIDENTES.md
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** Eventos que avisan, con el texto que explica por qué importa cada uno. */
export const SENSIBLES = {
  federation_transfer_started: "Se propuso traspasar la federación a otra cuenta",
  federation_changed: "La federación cambió de cuenta",
  oracle_proposed: "Se propuso cambiar la clave de un oráculo",
  oracle_changed: "Cambió la clave de un oráculo",
  recipient_added: "Se acreditó un destinatario nuevo",
  responders_set: "Cambió la asignación de cuarteles de una zona",
};

/** Un ledger cada ~5 segundos: 5.400 son unas 7,5 horas. El flujo corre cada 6, así las ventanas se pisan. */
export const LEDGERS_POR_DEFECTO = 5400;

const texto = (v) => {
  if (v instanceof Uint8Array) return Buffer.from(v).toString("hex");
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(texto);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, texto(x)]));
  return v;
};

/**
 * De los eventos del contrato deja los sensibles. `eventos`: lo que devuelve `getEvents` del SDK.
 * `nativo`: `scValToNative` del SDK (se pasa para poder probar sin red).
 */
export function eventosSensibles(eventos, nativo) {
  const salida = [];
  for (const e of eventos) {
    const temas = e.topic.map((t) => nativo(t));
    const nombre = String(temas[0]);
    if (!(nombre in SENSIBLES)) continue;
    salida.push({
      id: e.id,
      nombre,
      titulo: SENSIBLES[nombre],
      tx: e.txHash,
      ledger: e.ledger,
      fecha: e.ledgerClosedAt,
      temas: texto(temas.slice(1)),
      datos: texto(nativo(e.value)),
    });
  }
  return salida;
}

async function leer(dep, ledgers) {
  const S = await import("@stellar/stellar-sdk");
  const server = new S.rpc.Server(dep.rpc);
  const ultimo = (await server.getLatestLedger()).sequence;
  const filters = [{ type: "contract", contractIds: [dep.fund] }];
  const eventos = [];
  let cursor;
  // El servidor devuelve un tramo por pedido y un cursor para seguir.
  for (let i = 0; i < 20; i++) {
    const r = await server.getEvents(cursor ? { cursor, filters, limit: 200 } : { startLedger: Math.max(1, ultimo - ledgers), filters, limit: 200 });
    eventos.push(...r.events);
    if (!r.cursor || r.cursor === cursor || r.events.length === 0) break;
    cursor = r.cursor;
  }
  return eventosSensibles(eventos, S.scValToNative);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const local = resolve(raiz, "web", "public", "deployment.json");
  const archivo = process.env.STELLAR_DEPLOYMENT_FILE || (existsSync(local) ? local : resolve(raiz, "web", "public", "deployment.stellar.json"));
  const i = process.argv.indexOf("--ledgers");
  const ledgers = i === -1 ? LEDGERS_POR_DEFECTO : Number(process.argv[i + 1]);
  if (!Number.isInteger(ledgers) || ledgers <= 0) {
    console.error("--ledgers pide un número entero mayor que cero.");
    process.exit(2);
  }
  leer(JSON.parse(readFileSync(archivo, "utf8")), ledgers)
    .then((lista) => console.log(JSON.stringify(lista, null, 2)))
    .catch((e) => {
      console.error(`Vigía: no pude leer los eventos (${e.message}).`);
      process.exit(1);
    });
}
