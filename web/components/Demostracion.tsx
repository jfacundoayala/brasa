"use client";
// Demostración de la portada: repite, paso a paso, el pago de punta a punta que el fondo hizo en la red de prueba.
// No envía nada: muestra lo que ya pasó, con los mismos números, y termina en el comprobante público.
import Link from "next/link";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { LLAMA_ADENTRO, LLAMA_AFUERA } from "./Llamas";
import { PAGO } from "@/lib/pago-ejemplo";

const PASOS = [
  { t: "NOAA-20 ve el fuego", d: "Su oráculo manda el primer reporte. Con uno solo, el contrato no paga." },
  { t: "NOAA-21 lo confirma", d: "El segundo oráculo reporta el mismo incendio, por separado y con su propia firma." },
  { t: "El contrato calcula", d: `${PAGO.hectareas} hectáreas por ${PAGO.costoPorHa} USDC cada una: ${PAGO.total} USDC. La regla ya estaba escrita; nadie eligió el monto.` },
  { t: "El dinero sale solo", d: `${PAGO.cuartel} USDC al cuartel asignado y ${PAGO.asistencia} a la asistencia a las familias, en una sola operación.` },
  { t: "Queda en el registro público", d: "Cualquiera puede abrir el comprobante y ver los mismos números." },
];
const DURACION = 1900; // milisegundos por paso

const CELESTE = "#8ec5ff";
const VERDE = "#5fd3a0";
const SAT = [
  { x: 62, nombre: "NOAA-20" },
  { x: 298, nombre: "NOAA-21" },
];
const FUEGO = { x: 180, y: 128 };
const CONTRATO = { x: 180, y: 214 };
const DESTINOS = [
  { x: 88, nombre: "Cuartel", monto: PAGO.cuartel, color: CELESTE },
  { x: 272, nombre: "Familias", monto: PAGO.asistencia, color: VERDE },
];

function Satelite({ x, nombre, listo }: { x: number; nombre: string; listo: boolean }) {
  return (
    <g>
      <g transform={`translate(${x} 40)`} fill="none" stroke={listo ? CELESTE : "rgba(255,255,255,.45)"} strokeWidth="2" strokeLinejoin="round">
        <rect x="-7" y="-7" width="14" height="14" rx="2" fill={listo ? "rgba(142,197,255,.25)" : "none"} />
        <rect x="-25" y="-5" width="14" height="10" rx="1" />
        <rect x="11" y="-5" width="14" height="10" rx="1" />
        <path d="M0 7v6" />
      </g>
      <text x={x} y="16" textAnchor="middle" fontSize="12" fontWeight="600" fill={listo ? "#fff" : "rgba(255,255,255,.6)"}>
        {nombre}
      </text>
      {listo && (
        <motion.text x={x < 180 ? x - 16 : x + 16} y="74" textAnchor="middle" fontSize="11" fontWeight="600" fill={VERDE} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          ✔ reportó
        </motion.text>
      )}
    </g>
  );
}

/** El dibujo: dos satélites, el incendio, el contrato y los dos destinos. Se va encendiendo con cada paso. */
function Escena({ paso, quieto }: { paso: number; quieto: boolean }) {
  const trazo = { initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: { duration: quieto ? 0 : 0.7 } };
  return (
    <svg viewBox="0 0 360 300" className="block h-auto w-full" role="img" aria-label="Dos satélites reportan un incendio y el contrato envía el dinero al cuartel y a las familias">
      {SAT.map((s, i) => (
        <g key={s.nombre}>
          {paso > i && (
            <motion.path d={`M${s.x} 54 L${FUEGO.x + (i ? 12 : -12)} ${FUEGO.y - 16}`} stroke={CELESTE} strokeWidth="2" strokeDasharray="5 5" fill="none" {...trazo} />
          )}
          <Satelite x={s.x} nombre={s.nombre} listo={paso > i} />
        </g>
      ))}

      {/* El incendio */}
      <circle cx={FUEGO.x} cy={FUEGO.y} r="26" fill="rgba(255,90,31,.16)" />
      <g transform={`translate(${FUEGO.x - 17} ${FUEGO.y - 20}) scale(.34)`}>
        <path d={LLAMA_AFUERA} fill="#FF5A1F" />
        <path d={LLAMA_ADENTRO} fill="#FFB000" />
      </g>
      <text x={FUEGO.x} y={FUEGO.y + 44} textAnchor="middle" fontSize="11" fill="rgba(255,255,255,.7)">
        {paso >= 2 ? "incendio confirmado" : paso === 1 ? "1 de 2 reportes" : "incendio en Salta"}
      </text>

      {/* El contrato */}
      {paso >= 3 && <motion.path d={`M${FUEGO.x} ${FUEGO.y + 52} L${CONTRATO.x} ${CONTRATO.y - 20}`} stroke="rgba(255,255,255,.5)" strokeWidth="2" fill="none" {...trazo} />}
      <rect x={CONTRATO.x - 88} y={CONTRATO.y - 18} width="176" height="36" rx="18" fill={paso >= 3 ? "#1b5fae" : "rgba(255,255,255,.08)"} stroke={paso >= 3 ? "none" : "rgba(255,255,255,.25)"} />
      <text x={CONTRATO.x} y={CONTRATO.y + 4.5} textAnchor="middle" fontSize="13" fontWeight="700" fill={paso >= 3 ? "#fff" : "rgba(255,255,255,.6)"}>
        {paso >= 3 ? `${PAGO.hectareas} ha × ${PAGO.costoPorHa} = ${PAGO.total} USDC` : "Contrato del fondo"}
      </text>

      {/* Los dos destinos */}
      {DESTINOS.map((d) => {
        const camino = `M${CONTRATO.x} ${CONTRATO.y + 18} L${d.x} 262`;
        return (
          <g key={d.nombre}>
            {paso >= 4 && <motion.path d={camino} stroke={d.color} strokeWidth="2" fill="none" {...trazo} />}
            {paso === 4 &&
              !quieto &&
              [0, 1, 2].map((k) => (
                <motion.circle
                  key={k}
                  r="4"
                  fill={d.color}
                  initial={{ cx: CONTRATO.x, cy: CONTRATO.y + 18, opacity: 0 }}
                  animate={{ cx: d.x, cy: 262, opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 0.9, delay: 0.3 + k * 0.28, ease: "easeIn" }}
                />
              ))}
            <rect x={d.x - 72} y="262" width="144" height="34" rx="12" fill={paso >= 4 ? "rgba(255,255,255,.1)" : "rgba(255,255,255,.04)"} stroke={paso >= 4 ? d.color : "rgba(255,255,255,.2)"} />
            <text x={d.x} y="283.5" textAnchor="middle" fontSize="12.5" fontWeight="600" fill={paso >= 4 ? "#fff" : "rgba(255,255,255,.55)"}>
              {paso >= 4 ? `${d.nombre} · ${d.monto} USDC` : d.nombre}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export default function Demostracion() {
  const caja = useRef<HTMLDivElement>(null);
  const aLaVista = useInView(caja, { once: true, amount: 0.3 });
  const quieto = !!useReducedMotion();
  // 0: todavía no empezó · 1 a 5: paso que se está mostrando
  const [paso, setPaso] = useState(0);
  const [corriendo, setCorriendo] = useState(false);

  // Arranca sola la primera vez que entra en pantalla. Con "reducir movimiento" se muestra el final, sin animar.
  useEffect(() => {
    if (!aLaVista) return;
    if (quieto) setPaso(PASOS.length);
    else {
      setPaso(1);
      setCorriendo(true);
    }
  }, [aLaVista, quieto]);

  useEffect(() => {
    if (!corriendo) return;
    if (paso >= PASOS.length) return setCorriendo(false);
    const t = setTimeout(() => setPaso((p) => p + 1), DURACION);
    return () => clearTimeout(t);
  }, [paso, corriendo]);

  const repetir = () => {
    setPaso(quieto ? PASOS.length : 1);
    setCorriendo(!quieto);
  };
  const termino = paso >= PASOS.length && !corriendo;
  const boton = "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full px-5 text-[15px] font-semibold no-underline transition active:scale-[.98]";

  return (
    <div ref={caja} className="mt-6 overflow-hidden rounded-3xl bg-tinta text-white">
      <div className="grid items-center gap-6 p-6 md:grid-cols-[minmax(0,400px)_1fr] md:gap-10 md:p-10">
        <div className="mx-auto w-full max-w-[400px]">
          <Escena paso={paso} quieto={quieto} />
        </div>

        <div>
          <p className="m-0 font-display text-sm font-semibold uppercase tracking-[.14em] text-celeste">Miralo funcionar</p>
          <h3 className="m-0 mt-2 font-display text-2xl font-bold leading-tight tracking-tight text-white md:text-3xl">
            Del satélite al cuartel, sin que nadie apriete un botón
          </h3>
          <p className="m-0 mt-2 text-[15px] leading-relaxed text-white/70">
            Es la repetición del pago del {PAGO.fecha} en la red de prueba de Stellar, con los mismos números.
          </p>

          <ol className="m-0 mt-6 grid list-none gap-1 p-0">
            {PASOS.map((s, i) => {
              const n = i + 1;
              const actual = paso === n;
              const hecho = paso > n || (termino && paso === n);
              return (
                <li key={s.t} aria-current={actual ? "step" : undefined} className={`rounded-2xl px-3 py-2 transition-colors ${actual ? "bg-white/10" : ""}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setCorriendo(false);
                      setPaso(n);
                    }}
                    className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left text-white"
                  >
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold transition-colors ${
                        hecho ? "bg-celeste text-tinta" : actual ? "bg-white text-tinta" : "bg-white/10 text-white/60"
                      }`}
                      aria-hidden="true"
                    >
                      {hecho ? "✓" : n}
                    </span>
                    <span className={`font-display text-[17px] font-semibold ${paso >= n ? "text-white" : "text-white/55"}`}>{s.t}</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {actual && (
                      <motion.p
                        className="m-0 overflow-hidden pl-10 text-[15px] leading-relaxed text-white/75"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: quieto ? 0 : 0.3 }}
                      >
                        <span className="block pt-1">{s.d}</span>
                      </motion.p>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>
          {/* Para lectores de pantalla: avisa el paso en curso sin leer toda la lista de nuevo */}
          <p className="sr-only" role="status" aria-live="polite">
            {paso > 0 ? `Paso ${paso} de ${PASOS.length}: ${PASOS[paso - 1].t}. ${PASOS[paso - 1].d}` : ""}
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={repetir} className={`${boton} border border-solid border-white/25 bg-transparent text-white hover:border-white/60`}>
              {paso === 0 ? "Reproducir" : "Volver a verlo"}
            </button>
            <a className={`${boton} bg-white text-tinta hover:bg-papel-2`} href="/comprobante" target="_blank" rel="noopener noreferrer">
              Abrir el comprobante
            </a>
            <Link className={`${boton} text-white underline decoration-celeste decoration-2 underline-offset-4`} href="/pago">
              Ver el detalle
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
