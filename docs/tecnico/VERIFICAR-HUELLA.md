# Verificar la huella del dato

> Cómo cualquiera comprueba que un pago se hizo con los datos reales de la NASA.

Responde la pregunta "¿qué pasa si el dato miente?" con algo que cualquiera puede correr: **recalcular la huella de un reporte y compararla con la que quedó en la cadena**, sin claves y sin confiar en nuestro oráculo.

```bash
cd relayer
node src/index.mjs verificar-hash                              # huellas de los datos guardados
node src/index.mjs verificar-hash --tx <hash>                  # compara con un report_fire de Stellar
node src/index.mjs verificar-hash --tx <hash> --publico        # con los datos públicos de FIRMS de hoy
node src/index.mjs verificar-hash --archivo <tx.json>          # con una copia guardada de la transacción
```

Dice **COINCIDE** o **NO COINCIDE** por satélite: huella, cantidad de focos, hora del dato y polígono. Muestra qué cuenta de oráculo autorizó cada reporte. Si algo no coincide, sale con código 1. También sale con código 1 si la transacción falló en la cadena o es de otro contrato: ahí los datos pueden coincidir, pero no es un pago del fondo.

La **hora del dato** es la de la detección más nueva de ese satélite dentro del incendio elegido. Hasta diciembre de 2026 era la más nueva de toda la provincia; se cambió porque una detección suelta en otro lado alcanzaba para volver a cobrar el mismo incendio.

`--tx` lee la transacción de Horizon, el servidor público de la red. `--archivo` usa una copia con el mismo formato. Sirve cuando la red de prueba se reinició y la transacción ya no está: la del pago del 19/11 quedó guardada en [`docs/img/evidencia/tx.json`](../img/evidencia/README.md).

**Cómo se calcula la huella (`data_hash`)**, para reproducirla en cualquier lenguaje:
1. Leer el CSV de FIRMS del sensor (valores como texto, sin convertir).
2. Quedarse con las filas **dentro del polígono de Salta** (`sample-data/salta-provincia.geojson`) y **de alta confianza** (VIIRS `high`/`h`; MODIS ≥ 80), en el orden del CSV.
3. Pasar esa lista a JSON sin espacios: cada fila es un objeto con las columnas en el orden de la cabecera.
4. `data_hash` = SHA-256 de ese texto, 32 bytes.

**Qué prueba:**
- Prueba que el reporte se armó **exactamente** con esos datos: cambiar una sola fila que cuenta cambia la huella (probado).
- Las filas que no cuentan (fuera de Salta o de confianza baja) no entran en la huella, porque no afectan la meta.
- **Que NASA publicó ese CSV** se comprueba al bajarlo de FIRMS y comparar. FIRMS reprocesa los datos casi en tiempo real (NRT) y la ventana de las últimas horas se mueve, por eso **cada `reportar` y cada `firmar` guarda una copia** en `datos-reportes/<fecha UTC>/`: los CSV tal cual llegaron (mismos nombres que `sample-data/`) y `huellas.json`. Esa carpeta se publica en la rama `datos` del repositorio, en `reportes/<fecha UTC>/`, con los CSV comprimidos: el buzón de firmas la sube solo cuando envía la liberación y deja el enlace en la issue, y a mano se sube con `node src/publicar-datos.mjs datos-reportes/<fecha>`. Lo publicado no se reemplaza. Se verifica con `verificar-hash --tx <hash> --datos <carpeta>`, que lee los CSV comprimidos o sin comprimir.
- En el contrato, el campo `data_hash` de cada reporte guarda esa huella, y el evento `FireEvent` la publica junto con el pago.

**El pago del 19/11 no coincide, y está bien que no coincida.** Ese día no había incendios en Salta y los focos de la prueba se cargaron a mano. Al verificarlo, el polígono y las cuentas de los oráculos son los correctos, pero la huella no es la de ningún archivo de FIRMS. Es lo que tiene que pasar cuando un reporte no se armó con datos de la NASA.

**La primera versión.** Los pagos del contrato de Avalanche se verifican con el oráculo de esa versión: [`avalanche/README.md`](../../avalanche/README.md).
