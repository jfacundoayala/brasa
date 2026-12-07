// Funciones puras del buzón de firmas (src/buzon.mjs), separadas para poder testearlas.

export const MARCA = "<!-- brasa-firma -->";
/** El mismo texto que escribe `firmar` (FORMATO_FIRMA en stellar.mjs). Las firmas de otro formato se ignoran. */
export const FORMATO_FIRMA = "stellar-1";
export const SPREAD = 3 * 3600; // MAX_REPORT_SPREAD del contrato
export const EDAD = 6 * 3600 - 15 * 60; // MAX_REPORT_AGE del contrato, con 15 min de margen
/** Diferencia de reloj que se tolera entre máquinas, en segundos. */
export const RELOJ = 5 * 60;
/** Cuentas de GitHub que pueden dejar firmas en el buzón (el repo es público: cualquiera puede comentar). */
export const AUTORES = ["jfacundoayala", "grancobud"];

/** Texto del comentario que publica una firma (sin claves: el reporte y la autorización del oráculo). */
export function comentarioDeFirma(f, n) {
  const r = f.reporte;
  return (
    `${MARCA}\n**Firma del oráculo ${n}** (sensor ${r.sensor}): ${r.hotspots} focos, ` +
    `dato de las ${new Date(Number(r.dataTime) * 1000).toISOString()}, firmada a las ${new Date(Number(r.observedAt) * 1000).toISOString()}. ` +
    `No tiene claves.\n\n\`\`\`json\n${JSON.stringify(f, null, 2)}\n\`\`\``
  );
}

/**
 * De la salida de `gh api …/comments --paginate` (uno o varios arreglos JSON pegados) saca la firma más nueva
 * del sensor pedido. Ignora comentarios sin la marca, con JSON roto, de formato viejo o de autores que no
 * están en `autores`. Con `firmanteEsperado`, descarta además las firmas que digan venir de otra cuenta.
 * `valida(f)` comprueba la firma de verdad (ver `leerFirma`): se descartan ANTES de elegir la más nueva las que
 * no pasan y las que dicen estar firmadas en el futuro. Si no, un comentario falso con una hora enorme taparía
 * a las firmas reales y frenaría el pago.
 */
export function firmaMasNueva(salidaGh, sensor, { autores = AUTORES, firmanteEsperado, valida, ahora = Date.now() / 1000 } = {}) {
  let lista = [];
  try {
    lista = JSON.parse(String(salidaGh).trim().replace(/\]\s*\[/g, ","));
  } catch {
    return null;
  }
  if (!Array.isArray(lista)) return null;
  const firmas = lista
    .filter((c) => typeof c?.body === "string" && c.body.includes(MARCA) && c.body.includes("```json"))
    .filter((c) => autores.includes(c?.user?.login))
    .map((c) => {
      try {
        return JSON.parse(c.body.split("```json")[1].split("```")[0]);
      } catch {
        return null;
      }
    })
    .filter((f) => f && f.formato === FORMATO_FIRMA && f.reporte && Number(f.reporte.sensor) === sensor)
    .filter((f) => !firmanteEsperado || f.firmante === firmanteEsperado)
    .filter((f) => Number.isFinite(Number(f.reporte.observedAt)) && Number(f.reporte.observedAt) <= ahora + RELOJ)
    .filter((f) => {
      if (!valida) return true;
      try {
        return valida(f) !== false;
      } catch {
        return false;
      }
    });
  firmas.sort((a, b) => Number(b.reporte.observedAt) - Number(a.reporte.observedAt));
  return firmas[0] ?? null;
}

/** ¿El contrato aceptaría este par por tiempos? Devuelve null si sí, o el motivo si no. */
export function motivoParaEsperar(mia, otra, ahora = Date.now() / 1000) {
  const a = Number(mia.reporte.observedAt);
  const b = Number(otra.reporte.observedAt);
  if (Math.abs(a - b) > SPREAD) return "Las dos firmas tienen más de 3 h de diferencia: espero una más nueva del otro oráculo.";
  if (ahora - Math.min(a, b) > EDAD) return "Una de las firmas es demasiado vieja: espero una más nueva.";
  return null;
}
