# Correr brasa

Cómo probar cada parte en tu computadora y cómo operar el contrato en la red de prueba de Stellar. La primera versión, en Avalanche, tiene su propia guía en [`avalanche/README.md`](../../avalanche/README.md).

Hace falta Node 22 y, para el contrato, Rust y la [CLI de Stellar](https://developers.stellar.org/docs/tools/cli).

## Tests

```bash
npm run instalar          # dependencias del oráculo y de la web
npm test                  # 65 tests del oráculo y 32 del contrato
```

Ninguno necesita claves, `.env` ni conexión a la red.

## La web

```bash
cd web && npm run dev     # http://localhost:3000
```

Lee el contrato que figura en [`web/public/deployment.stellar.json`](../../web/public/deployment.stellar.json). Para probarla contra otro contrato, dejá un archivo con la misma forma en `web/public/deployment.json`; no se sube al repo.

## El oráculo, sin enviar nada

```bash
cd relayer
node src/index.mjs reportar --publico --simular
```

Baja los archivos públicos de NASA FIRMS, cuenta capa por capa y dice qué reportaría. No pide claves. `preparar --publico` arma `web/public/focos.json` con esos mismos focos para el mapa.

## Reportar un incendio

Las claves son claves secretas de Stellar, de cuentas descartables de la red de prueba. Van en el entorno o en `.env.local`, que no se sube: ver [`.env.example`](../../.env.example).

**Cada oráculo en su máquina.** Así se opera: nadie tiene las dos claves.

```bash
# Persona A, con ORACLE0_SECRET en su entorno
node src/index.mjs firmar --oraculo 0 --publico     # escribe firma-oraculo0.json

# Persona B, con ORACLE1_SECRET en su entorno
node src/index.mjs firmar --oraculo 1 --publico     # escribe firma-oraculo1.json

# Cualquiera de las dos, o un tercero, con SENDER_SECRET para pagar la comisión de red
node src/index.mjs enviar firma-oraculo0.json firma-oraculo1.json
```

Cada archivo de firma lleva el reporte y la autorización de ese oráculo para ese reporte. No tiene claves y se puede pasar por cualquier canal. `enviar` comprueba las dos firmas antes de mandar nada: que sean de esta red y de este contrato, que cada autorización cubra el reporte que muestra y que la haya firmado el oráculo que el contrato tiene registrado para ese satélite.

El contrato acepta dos reportes con hasta 3 horas de diferencia y de no más de 6 horas. Las autorizaciones vencen solas a las 6 horas.

`src/buzon.mjs` hace lo mismo sin pasarse archivos: cada oráculo deja su firma en una issue de GitHub y el que tiene `--enviar` junta el par.

**Las dos claves en un proceso.** Solo para una demo:

```bash
ORACLE0_SECRET=… ORACLE1_SECRET=… node src/index.mjs reportar --publico
```

Antes de que el fondo pague, la federación tiene que haber asignado cuarteles al incendio con `set_responders`. Sin asignación vigente el contrato rechaza el reporte y el oráculo lo dice: `NoResponders`.

## Verificar un reporte

Cualquiera puede hacerlo, sin claves:

```bash
node src/index.mjs verificar-hash --tx <hash de la transacción> --datos <carpeta con los datos de ese día>
```

Lee el `report_fire` de la cadena, recalcula la huella con los datos de NASA FIRMS y dice si coincide. Cómo se calcula la huella: [`VERIFICAR-HUELLA.md`](VERIFICAR-HUELLA.md).

## Desplegar otro contrato en la red de prueba

El contrato vigente y sus cuentas están en [`DIRECCIONES.md`](DIRECCIONES.md). Estos pasos sirven para levantar uno propio. Los montos van en unidades de USDC con 7 decimales: 1 USDC es `10000000`.

1. Compilar:

   ```bash
   cd stellar && stellar contract build
   ```

2. Crear las cuentas de prueba: una que despliega, la federación, la tesorería y los dos oráculos.

   ```bash
   stellar keys generate federacion --network testnet --fund
   ```

3. Desplegar. Los argumentos después de `--` son los del constructor: la comisión en puntos básicos (500 como máximo), la donación mínima y las dos demoras en segundos (entre 2 días y 30 días).

   ```bash
   stellar contract deploy \
     --wasm target/wasm32v1-none/release/brasa_fund.wasm \
     --source-account desplegador --network testnet \
     -- \
     --usdc <contrato del USDC> --treasury <tesorería> \
     --fee_bps 500 --min_donation 10000000 \
     --federation <federación> --oracle0 <oráculo NOAA-20> --oracle1 <oráculo NOAA-21> \
     --recipient_delay 172800 --oracle_delay 172800 \
     --guardian <guardián>
   ```

   El guardián es una cuenta distinta de la federación. Solo puede frenar: cancela propuestas y da de baja credenciales.
   Después de desplegar, en el archivo de despliegue va `"version": 4`: así el oráculo sabe que el reporte lleva el identificador del incendio.

4. Crear la zona, con la cuenta de la federación. `zone_id` es el SHA-256 del nombre (`salta`) y `polygon_hash` es el que muestra `node src/index.mjs verificar-hash`, sin el `0x`. Después no se pueden cambiar.

   ```bash
   stellar contract invoke --id <contrato> --source-account federacion --network testnet -- \
     create_zone --zone_id <32 bytes en hexadecimal> --polygon_hash <32 bytes en hexadecimal> \
     --min_hotspots 3 --cooldown 172800 --max_per_event 5000000000 \
     --cost_combat_per_ha 20000000 --cost_logistics_per_ha 10000000 --cost_assist_per_ha 10000000
   ```

5. Acreditar cuarteles y entidades de asistencia con `add_recipient`, y asignar los cuarteles que combaten un incendio con `set_responders`.

6. Copiar [`web/public/deployment.stellar.json`](../../web/public/deployment.stellar.json), cambiarle el contrato, el USDC, la zona y la federación, y usarlo en la web (`web/public/deployment.json`) y en el oráculo (`STELLAR_DEPLOYMENT_FILE=<ese archivo>`).

Las funciones y sus argumentos están en [`stellar/contracts/brasa-fund/src/lib.rs`](../../stellar/contracts/brasa-fund/src/lib.rs).
