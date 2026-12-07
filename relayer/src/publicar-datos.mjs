// Publica los datos de un reporte para que cualquiera pueda rehacer la huella que quedó en la cadena.
//
//   node src/publicar-datos.mjs ../datos-reportes/2026-11-12T03-15-00Z
//
// Sube los CSV de NASA FIRMS (comprimidos) y huellas.json a la rama "datos" del repositorio, en
// reportes/<fecha UTC>/. Después se verifican con:
//   node src/index.mjs verificar-hash --tx <hash> --datos <esa carpeta, bajada de la rama datos>
//
// Opciones: --repo <dueño/nombre> · --rama <nombre> (datos)
// Necesita el CLI `gh` con sesión iniciada y permiso de escritura en el repositorio. No usa claves de oráculo.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { archivosParaPublicar } from "./archivo.mjs";

/** Sube la carpeta. Devuelve la dirección donde quedó. Un archivo que ya estaba no se pisa. */
export function publicarDatos(carpeta, { repo = "jfacundoayala/brasa", rama = "datos" } = {}) {
  const archivos = archivosParaPublicar(carpeta);
  // `gh` no necesita las claves del oráculo: se le pasa el entorno sin ellas.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SECRET|MAP_KEY/.test(k)));
  const dir = mkdtempSync(join(tmpdir(), "brasa-datos-"));
  for (const a of archivos) {
    const cuerpo = join(dir, "cuerpo.json");
    writeFileSync(cuerpo, JSON.stringify({ message: `Datos del reporte: ${a.ruta}`, branch: rama, content: a.contenido.toString("base64") }));
    const r = spawnSync("gh", ["api", "-X", "PUT", `repos/${repo}/contents/${a.ruta}`, "--input", cuerpo, "--silent"], { encoding: "utf8", env, timeout: 2 * 60 * 1000 });
    // 422 con "sha": el archivo ya está publicado. No se reemplaza: lo publicado no cambia.
    if (r.status !== 0 && !/"sha" wasn't supplied|sha.*wasn.t supplied/i.test(`${r.stdout}${r.stderr}`)) {
      throw new Error(`No pude subir ${a.ruta}: ${String(r.stderr || r.error?.message || "").trim().slice(0, 200)}`);
    }
  }
  return `https://github.com/${repo}/tree/${rama}/${archivos[0].ruta.split("/").slice(0, 2).join("/")}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const valor = (o, d) => (args.includes(o) ? args[args.indexOf(o) + 1] : d);
  const carpeta = args.find((a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--"));
  if (!carpeta) {
    console.error("Uso: node src/publicar-datos.mjs <carpeta de datos-reportes/> [--repo dueño/nombre] [--rama datos]");
    process.exit(2);
  }
  try {
    console.log(`Datos publicados: ${publicarDatos(carpeta, { repo: valor("--repo"), rama: valor("--rama") })}`);
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(1);
  }
}
