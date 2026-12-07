// Lo que la web sabe de la cadena: el contrato del fondo en Stellar. La lectura y la donación viven en stellar.ts,
// que se carga recién cuando hace falta para que el SDK no pese en la portada.
import { addrUrlStellar, errorStellar, txUrlStellar } from "./stellar";

/** web/public/deployment.stellar.json: a qué contrato y a qué zona apunta la web. */
export type Deployment = {
  network: "stellar-testnet";
  /** La frase que identifica la red. */
  passphrase?: string;
  rpc: string;
  explorer: string;
  fund: string;
  usdc: string;
  zoneId: string;
  zoneName: string;
  version?: number;
  /** Comisión en puntos básicos (500 = 5 %). Es fija en cada contrato. */
  feeBps?: number;
  polygonHash?: string;
  federation?: string;
  /** Espera para que cobre una credencial nueva y para cambiar una clave de oráculo, en segundos. */
  recipientDelay?: number;
  oracleDelay?: number;
  minDonation?: string | number;
  costPerHa?: string | number;
};

export type Sensor = "noaa20" | "noaa21" | "modis";
export type Focos = {
  generatedAt: string;
  datosGuardados: boolean;
  fuente: string;
  zona: { nombre: string; bbox: [number, number, number, number]; poligono?: GeoJSON.Polygon | GeoJSON.MultiPolygon };
  /** confirmados: focos de alta confianza que el otro satélite también vio a menos de 2 km (solo NOAA-20 y NOAA-21). */
  conteo: Record<Sensor, { total: number; altaConfianza: number; confirmados?: number; incendio?: number }>;
  /** Hora (UTC, segundos) de la detección de NASA más nueva de los dos satélites VIIRS. */
  ultimaDeteccionUtc?: number;
  incendios?: Incendio[];
  focos: { lat: number; lon: number; sensor: Sensor; confianza: "high" | "nominal" | "low"; fecha: string; hora: string }[];
};

/** Incendio = focos de alta confianza a menos de 2 km entre sí. Nivel 1: hasta ~30 ha · 2: 30 a 100 ha · 3: más de ~100 ha (supuestos). */
export type Incendio = {
  id: number;
  lat: number;
  lon: number;
  focos: number;
  areaHa: number;
  nivel: 1 | 2 | 3;
  sensores: Sensor[];
  confirmado: boolean;
  ultimaDeteccion: string;
  /** Potencia del fuego más alta del incendio (FRP, en MW), del CSV de FIRMS. */
  frpMax?: number;
};

export const NIVEL_COLOR: Record<1 | 2 | 3, string> = { 1: "#FFD166", 2: "#FF8A3D", 3: "#FF2E2E" };
export const NIVEL_NOMBRE: Record<1 | 2 | 3, string> = { 1: "leve", 2: "medio", 3: "grave" };
export const NIVEL_TEXTO: Record<1 | 2 | 3, string> = {
  1: "Nivel 1 · leve (hasta ~30 ha)",
  2: "Nivel 2 · medio (30 a 100 ha)",
  3: "Nivel 3 · grave (más de 100 ha)",
};

export const USDC_DECIMALS = 6;
export const fmtUsdc = (v: bigint) => (Number(v) / 10 ** USDC_DECIMALS).toLocaleString("es-AR", { maximumFractionDigits: 2 });
/**
 * Pasa lo que escribe una persona a un número con punto decimal. La página muestra los montos a la argentina
 * ("1.000" es mil), así que se leen igual: con coma, los puntos separan miles y la coma es el decimal
 * ("1.234,5"); sin coma, dos o más grupos de tres cifras son miles ("12.000.000") y lo demás es un decimal
 * ("12.5"). Un solo punto con tres cifras detrás ("1.000", "0.500") puede ser mil o uno: no se adivina, se
 * devuelve un texto inválido para que la persona lo escriba sin punto ("1000") o con coma ("0,5").
 */
export function normalizarMonto(texto: string): string {
  const s = texto.trim().replace(/\s/g, "");
  if (s.includes(",")) return s.replace(/\./g, "").replace(",", ".");
  if (/^[1-9]\d{0,2}(\.\d{3}){2,}$/.test(s)) return s.replace(/\./g, "");
  return /^\d+\.\d{3}$/.test(s) ? "ambiguo" : s;
}

/** true si el monto se puede leer de dos maneras (ver `normalizarMonto`). */
export const montoAmbiguo = (texto: string) => normalizarMonto(texto) === "ambiguo";

/** Texto ("12.5") a unidades de USDC. Si no es un número con hasta 6 decimales, lanza un error. */
export function parseUsdc(s: string): bigint {
  const m = /^(\d*)(?:\.(\d{0,6}))?$/.exec(s.trim());
  if (!m || (!m[1] && !m[2])) throw new Error("Monto inválido");
  return BigInt(m[1] || "0") * 10n ** BigInt(USDC_DECIMALS) + BigInt((m[2] ?? "").padEnd(USDC_DECIMALS, "0"));
}

export const txUrl = (d: Deployment, h: string) => txUrlStellar(d, h);
export const addrUrl = (d: Deployment, a: string) => addrUrlStellar(d, a);

/** activeFrom: desde cuándo cobra (segundos UTC). Antes de esa hora es un alta pendiente, visible para todos. */
export type Recipient = { id: string; label: string; wallet: string; kind: "station" | "assistance"; active: boolean; activeFrom: number };
export type EventoLog = { tipo: "FireEvent" | "Released" | "Donated"; texto: string; tx: string; bloque: number };

export type ZoneData = {
  areaHa: bigint;
  target: bigint;
  combate: bigint;
  logistica: bigint;
  asistencia: bigint;
  maxPerEvent: bigint;
  /** Costo por hectárea de la zona (combate + logística + asistencia), en unidades de USDC. */
  costoHa: bigint;
  /** El mismo costo por hectárea, separado en combate, logística y asistencia a afectados. */
  costosHa: { combate: bigint; logistica: bigint; asistencia: bigint };
  balance: bigint;
  /** Todo lo donado y todo lo pagado desde que existe la zona (lo lleva el contrato). */
  totalDonated: bigint;
  totalReleased: bigint;
  hotspots: number;
  /** Focos que pide el contrato para pagar (`min_hotspots` de la zona). Con menos, `report_fire` falla. */
  minHotspots: number;
  recipients: Recipient[];
  /** Cuarteles que la federación asignó a la zona y hasta cuándo (segundos UTC). */
  responders: string[];
  respondersUntil: number;
  /** Donación mínima que acepta el contrato (`config().min_donation`). null si no se pudo leer. */
  minDonation: bigint | null;
  eventos: EventoLog[];
};

/** true si focos.json trae el cruce de los dos satélites. */
export const hayCruce = (f: Focos) => f.conteo.noaa20.confirmados !== undefined && f.conteo.noaa21.confirmados !== undefined;

/**
 * Focos que usa la meta. Con el cruce: de cada satélite, los que el otro también vio a menos de 2 km; el contrato
 * toma el menor. Sin cruce (datos viejos): el menor de los dos conteos de alta confianza.
 */
export const confirmados = (f: Focos) => {
  const { noaa20: a, noaa21: b } = f.conteo;
  // Regla vigente: los focos de cada satélite en el incendio más grande que ven los dos (lo que reporta el oráculo).
  if (a.incendio !== undefined && b.incendio !== undefined) return Math.min(a.incendio, b.incendio);
  // Archivos de focos anteriores a esa regla.
  return hayCruce(f) ? Math.min(a.confirmados!, b.confirmados!) : Math.min(a.altaConfianza, b.altaConfianza);
};

/**
 * Nivel de incendio (regla simple, sobre focos confirmados por dos sensores):
 *   0-4 bajo, 5-19 medio, 20-49 alto, 50 o mas critico
 */
export function nivel(n: number): "bajo" | "medio" | "alto" | "crítico" {
  if (n >= 50) return "crítico";
  if (n >= 20) return "alto";
  if (n >= 5) return "medio";
  return "bajo";
}

export async function loadZone(d: Deployment, hotspots: number): Promise<ZoneData> {
  return (await import("./stellar")).loadZoneStellar(d, hotspots);
}

export type Reparto = { net: bigint; fee: bigint; total: bigint };

/** Cómo reparte el contrato un aporte. coverFee=false: la comisión sale del monto; true: se suma. */
export async function quoteSplit(d: Deployment, amount: bigint, coverFee: boolean): Promise<Reparto> {
  return (await import("./stellar")).quoteSplitStellar(d, amount, coverFee);
}

export async function usdcBalance(d: Deployment, who: string): Promise<bigint> {
  return (await import("./stellar")).usdcBalanceStellar(d, who);
}

/** donate_to_zone(monto, coverFee): una sola firma. Avisa con onHash cuando la transacción ya fue enviada. */
export async function donar(d: Deployment, amount: bigint, coverFee: boolean, onHash: (hash: string) => void): Promise<string> {
  return (await import("./stellar")).donarStellar(d, amount, coverFee, onHash);
}

/** Un error de la billetera, de la red o del contrato, en una frase en castellano. */
export function errorCorto(e: unknown): string {
  type Err = { code?: string | number; message?: string; error?: { message?: string } };
  const x = (e ?? {}) as Err;
  const texto = [typeof e === "string" ? e : "", x.message, x.error?.message].filter(Boolean).join(" ");
  const deStellar = errorStellar(texto);
  if (deStellar) return deStellar;
  const bajo = texto.toLowerCase();
  if (bajo.includes("failed to fetch") || bajo.includes("networkerror") || bajo.includes("timeout"))
    return "La red no respondió. Probá de nuevo en unos segundos.";
  // Nunca un código crudo solo: si hay texto se muestra corto, con una frase delante.
  const msg = texto.slice(0, 120);
  return msg ? `Algo falló: ${msg}` : "Algo falló. Probá de nuevo.";
}
