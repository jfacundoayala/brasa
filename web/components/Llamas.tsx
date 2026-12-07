// La llama del logo de brasa (sin el satélite), para marcar incendios y su gravedad.
// Gravedad: 1 a 3 llamas encendidas, como un medidor de "estrellas"; las apagadas quedan en gris.

export const LLAMA_AFUERA =
  "M50 6 C58 22 78 32 78 56 C78 74 66 90 50 90 C34 90 22 76 22 58 C22 46 30 38 36 30 C38 38 42 42 46 42 C44 30 46 16 50 6 Z";
export const LLAMA_ADENTRO =
  "M50 44 C55 54 66 58 66 70 C66 80 59 87 50 87 C41 87 34 80 34 71 C34 64 38 60 42 56 C43 61 46 63 48 63 C47 56 48 50 50 44 Z";

export type Nivel = 1 | 2 | 3;
export const GRAVEDAD: Record<Nivel, string> = { 1: "leve", 2: "medio", 3: "grave" };

const SVG = "http://www.w3.org/2000/svg";

/** Una llama como nodo SVG, para los marcadores del mapa. Se arma pieza por pieza, sin pasar texto como HTML. */
export function llamaNodo(px: number): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "14 0 72 96");
  svg.setAttribute("width", String(Math.round(px * 0.75)));
  svg.setAttribute("height", String(px));
  svg.setAttribute("shape-rendering", "geometricPrecision");
  svg.setAttribute("aria-hidden", "true");
  // Borde oscuro fino para que se lea sobre el mapa; sin sombras pesadas.
  const afuera = document.createElementNS(SVG, "path");
  afuera.setAttribute("d", LLAMA_AFUERA);
  afuera.setAttribute("fill", "#FF5A1F");
  afuera.setAttribute("stroke", "#1B1512");
  afuera.setAttribute("stroke-width", "5");
  afuera.setAttribute("stroke-linejoin", "round");
  afuera.setAttribute("paint-order", "stroke");
  const adentro = document.createElementNS(SVG, "path");
  adentro.setAttribute("d", LLAMA_ADENTRO);
  adentro.setAttribute("fill", "#FFB000");
  svg.append(afuera, adentro);
  return svg;
}

function Llama({ px, encendida }: { px: number; encendida: boolean }) {
  return (
    <svg viewBox="18 2 64 92" width={px * 0.7} height={px} aria-hidden="true" className={encendida ? "ll on" : "ll off"}>
      <path d={LLAMA_AFUERA} fill={encendida ? "#FF5A1F" : "none"} stroke={encendida ? "none" : "#9b8f86"} strokeWidth={5} />
      {encendida && <path d={LLAMA_ADENTRO} fill="#FFB000" />}
    </svg>
  );
}

/** Medidor de gravedad: tres llamas, se encienden tantas como el nivel. */
export function Gravedad({ nivel, px = 20, texto = false }: { nivel: Nivel; px?: number; texto?: boolean }) {
  return (
    <span className="gravedad" role="img" aria-label={`Nivel ${nivel} de 3: ${GRAVEDAD[nivel]}`}>
      {([1, 2, 3] as const).map((n) => (
        <Llama key={n} px={px} encendida={n <= nivel} />
      ))}
      {texto && <b className="grav-texto">Nivel {nivel} · {GRAVEDAD[nivel]}</b>}
    </span>
  );
}
