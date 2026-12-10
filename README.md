# brasa — fondo de emergencia para incendios que paga cuando dos satélites confirman el fuego

> [!NOTE]
> **Por qué existe:** proyecto hecho para el **Hackathon Argentina Space 2026**. Después siguió en Stellar como fondo de emergencia para incendios.

> Cuando dos satélites de la NASA confirman un incendio, un contrato en Stellar envía la donación al cuartel de bomberos que lo combate y a las familias afectadas, sin función de retiro y con cada dólar a la vista.

**El problema.** En 2022 se quemaron cerca de 95.000 hectáreas de bosque en Salta. Hubo incendios activos durante 120 días, y las comunidades abrían cortafuegos a machete porque las autobombas no llegaban. Un solo incendio en el área metropolitana de Salta quemó más de 700 hectáreas con unas 100 personas trabajando, y nadie sabe cuánto costó. En 2025, los bomberos voluntarios del país recibieron un solo pago del fondo nacional, en febrero. La ayuda llega por colectas que tardan días, y quien dona no ve adónde fue su aporte. Fuentes: [`DATOS-REALES-SALTA.md`](docs/producto/DATOS-REALES-SALTA.md) y la [entrevista al Comandante Mayor del Cuartel de Bomberos Voluntarios de Salta](docs/producto/VALIDACION-BOMBEROS.md).

**El caso de ejemplo.** Los satélites VIIRS NOAA-20 y NOAA-21 ven un incendio en Salta. El oráculo cuenta los focos que pasan seis filtros y los dos satélites reportan por separado. Con los datos reales de FIRMS del 10 y 11/11/2026, 14 focos confirmados dan 196 ha y una meta de 78.400 USDC (`focos × 14 ha × 400 USD/ha`). El contrato paga hasta esa meta, en la misma transacción, al cuartel que la federación asignó a ese incendio (combate y logística) y a la entidad que asiste a los damnificados.

<a href="https://brasafund.vercel.app"><img src="docs/img/readme/portada.png" alt="Con satélites de la NASA, brasa detecta cada incendio, calcula cuánto cuesta combatirlo y envía la donación sin intermediarios a bomberos y damnificados." width="100%"></a>

**Nació en el Hackathon Argentina Space 2026 · Stellar Testnet (Soroban)**

## Links

| | |
|---|---|
| **Demo en vivo** | **[brasafund.vercel.app](https://brasafund.vercel.app)**: mapa con los últimos focos de Salta, meta de cada incendio con sus fuentes, saldo del fondo y donación desde una billetera de Stellar. Explicación técnica en [`/fundamentos`](https://brasafund.vercel.app/fundamentos) |
| Contrato | `brasa-fund` [`CAE23TYOONXIZEHOYY4GZARITWVOFQBENRWHK7MCFM4Q7NRUJSVGVQR6`](https://stellar.expert/explorer/testnet/contract/CAE23TYOONXIZEHOYY4GZARITWVOFQBENRWHK7MCFM4Q7NRUJSVGVQR6). USDC de prueba: [`CAHM3B3MQMPOQLD6IC4UH77AGEVSXQEQCHHGM3SL2J2DJXCEFIRTESO3`](https://stellar.expert/explorer/testnet/contract/CAHM3B3MQMPOQLD6IC4UH77AGEVSXQEQCHHGM3SL2J2DJXCEFIRTESO3) |
| Demo en la red | [Pago de punta a punta del 19/11/2026](https://stellar.expert/explorer/testnet/tx/9789094c217e84c3aeb28836751057e77f98bc36a7056af1fd72b3fc445dd532): dos reportes, uno por satélite, y el pago en la misma transacción. Copia con capturas y datos crudos en [`docs/img/evidencia/`](docs/img/evidencia/README.md), porque la red de prueba se reinicia |
| Video | [youtu.be/Kv2nUGe9D3A](https://youtu.be/Kv2nUGe9D3A) (recorrido de la primera versión del contrato) |
| Docs | [`docs/`](docs/README.md) · [demo guiada y preguntas frecuentes](docs/DEMO.md) · [direcciones](docs/tecnico/DIRECCIONES.md) · [seguridad](SECURITY.md) · [roadmap](docs/producto/roadmap.md) |

## Qué hace

1. **Zona.** La federación de bomberos crea la zona con `create_zone`. Ahí quedan fijos la huella del polígono, el mínimo de focos, la espera entre pagos, el tope por incendio y el costo por hectárea: 400 USD, de los que 280 son combate, 40 logística y 80 asistencia. Después ya no se pueden cambiar. Con `add_recipient` acredita cuarteles y entidades de asistencia, que pueden cobrar recién pasada una demora pública.
2. **Donación.** Cualquiera dona USDC con `donate_to_zone` (o directo a un destinatario con `donate_to_recipient`), con una sola firma. `quote_split` muestra la comisión del 5 % antes de confirmar, y el donante puede cubrirla para que llegue el 100 %.
3. **Detección.** El oráculo ([`relayer/`](relayer/)) baja los focos de **NASA FIRMS** de VIIRS NOAA-20 y NOAA-21 y los pasa por seis capas antes de contar (ver abajo). Calcula la huella de los datos (`data_hash`, SHA-256) y arma un reporte por satélite.
4. **Asignación.** La federación indica con `set_responders` qué cuarteles combaten ese incendio, con un vencimiento de 30 días como máximo. Sin asignación, el fondo no paga.
5. **Pago.** Los dos reportes van juntos a `report_fire`. Cada oráculo es una cuenta de Stellar que autoriza solo su reporte, y la red impide usar dos veces la misma autorización. El contrato verifica la antigüedad de los datos (6 h como máximo, con 3 h de separación entre satélites) y comprueba que cada dato sea nuevo. Toma el menor de los dos conteos, calcula la meta (`preview_target` la muestra antes) y paga hasta esa meta: combate y logística a los cuarteles asignados, asistencia a las entidades de asistencia. Si un destinatario todavía no habilitó USDC en su cuenta, su parte queda en el fondo y los demás cobran igual.

No existe ninguna función para retirar el fondo. Los oráculos se cambian de a uno, con `propose_oracle` y `accept_oracle` y una demora pública de 2 días como mínimo: cambiar los dos lleva 6 días.

### Seis capas para no pagar un fuego falso

| Capa | Qué deja afuera |
|---|---|
| 1. Alta confianza | Los focos que la propia NASA marca como dudosos |
| 2. Fuentes fijas | Chimeneas, ingenios y otros puntos que se repiten año tras año en el historial |
| 3. Uso del suelo | Los focos sobre cultivos, donde suele haber quemas agrícolas (mapa ESA WorldCover) |
| 4. Incendio | Los focos sueltos: se cuentan grupos a menos de 2 km entre sí |
| 5. Dos satélites | Lo que vio uno solo: vale el menor de los dos conteos |
| 6. Persistencia | Lo que se vio un solo día: el incendio tiene que verse en dos días distintos |

**Resultados:**
- **Prueba histórica:** con los focos de Salta de 2012 a 2025, las capas bajan los días con pago posible de 1.088 a 110.
- **Pago de punta a punta en Stellar, 19/11/2026:** dos reportes de 6 y 5 focos; el contrato tomó 5 y calculó la meta. El fondo de la zona pasó de 950 a 670 USDC en una transacción: 210 al cuartel y 70 a la asistencia. Ese día no había incendios en Salta, así que los focos de la prueba se cargaron a mano; con los datos reales del día el oráculo contó cero y no envió nada.
- **Tests:** 46 del contrato de Stellar y 71 del oráculo. La auditoría Soroban del 9/12/2026 y sus arreglos: [`docs/seguridad/LEEME.md`](docs/seguridad/LEEME.md). El contrato desplegado es la versión anterior; estos arreglos llegan con el próximo despliegue.

## Por qué blockchain

| Pregunta | Respuesta |
|---|---|
| ¿Quién desconfía de quién? | El donante no sabe si su aporte llegó a quien apaga el fuego. El cuartel no sabe cuándo ni cuánto va a recibir. |
| ¿Qué evento dispara algo on-chain? | Dos reportes, uno por satélite, que confirman el mismo fuego. `report_fire` calcula la meta y paga en la misma transacción. |
| ¿Qué pasa si alguien miente o no cumple? | Tienen que coincidir dos satélites y dos oráculos, y un mismo dato paga una sola vez. La meta funciona como techo y hay una espera entre pagos. La huella queda guardada y cualquiera puede comprobar después qué dato se usó ([`VERIFICAR-HUELLA.md`](docs/tecnico/VERIFICAR-HUELLA.md)). |
| ¿Quién paga o cobra, y cuánto? | Pagan los donantes, desde cualquier país. Cobran los cuarteles asignados y la asistencia a damnificados, hasta `focos × 14 ha × costo por hectárea` (400 USD/ha en la regla; 4 USDC/ha en la zona de prueba). La comisión de 5 % es el tope fijo del contrato (`MAX_FEE_BPS = 500`). |

Sin la cadena, el donante dependería de la palabra de quien organiza la colecta; con Stellar, la regla y el saldo son públicos, el pago sale en segundos por una fracción de centavo y un cuartel cobra USDC en una cuenta común, sin desplegar nada.

## Correr

Contrato (Rust, con la [CLI de Stellar](https://developers.stellar.org/docs/tools/cli)):

```bash
cd stellar
cargo test                # 46 tests
stellar contract build    # target/wasm32v1-none/release/brasa_fund.wasm
```

Oráculo y web, con Node 22, sin claves ni `.env`:

```bash
npm run instalar          # dependencias de cada carpeta
npm run test:relayer      # tests del oráculo
npm test                  # oráculo + contrato de Stellar
npm run build:web         # compila la web
```

Ver qué contaría hoy el oráculo con los datos públicos de la NASA, sin enviar nada:

```bash
cd relayer
node src/index.mjs reportar --publico --simular
```

Cómo reportar un incendio con cada oráculo en su máquina, verificar un pago o desplegar otro contrato: [`docs/tecnico/CORRER-EN-LOCAL.md`](docs/tecnico/CORRER-EN-LOCAL.md). El contrato: [`stellar/README.md`](stellar/README.md).

## Real vs simulado

| Real | Simulado o de prueba |
|---|---|
| Focos de NASA FIRMS (VIIRS NOAA-20 y NOAA-21, MODIS) y aviso de GOES-19 | Red de prueba de Stellar y USDC de prueba emitido por los autores, sin valor |
| Contrato desplegado en Testnet, con donaciones y pagos en la cadena | El cuartel y la entidad de asistencia son cuentas de prueba |
| Prueba histórica con los focos de Salta de 2012 a 2025 | Los focos del pago del 19/11 se cargaron a mano |
| Costo por hectárea con fuentes oficiales, acordado en la entrevista de validación | La zona de prueba usa montos chicos: 4 USDC por hectárea y tope de 500 por incendio |
| | Los dos oráculos y la federación los operan los autores de brasa. El contrato desplegado tiene demoras de 1 hora; el código actual pide al menos 2 días para cambiar un oráculo (en el piloto, 48 h y 72 h) |

## Estructura

```
stellar/     el contrato brasa-fund (Rust, Soroban) y sus 46 tests
relayer/     el oráculo
  src/         firms.mjs (baja y filtra FIRMS), capas.mjs (las seis capas), incendios.mjs (agrupa
               y cruza los satélites), stellar.mjs (firma y envía los reportes), verificar.mjs (huella),
               buzon.mjs (junta las firmas de los dos oráculos), retroprueba.mjs (prueba histórica),
               index.mjs (comandos)
  analisis/    cómo se arma el mapa de uso del suelo
  sample-data/ focos reales guardados y los mapas de fuentes fijas y uso del suelo
web/         Next.js + MapLibre + React Three Fiber + Stellar Wallets Kit
  lib/         stellar.ts (lectura del contrato y donación), chain.ts (tipos y formato), formula.ts (meta por incendio),
               goes.ts (avisos GOES-19), cuarteles.ts, zonas.ts, orbita.ts
docs/        producto, técnico, seguridad, legal, presentación e identidad
avalanche/   la primera versión del contrato, en Solidity. Es un archivo: nada de lo demás la usa (ver abajo)
.github/     plantilla de pull request y el revisor de enlaces
```

## Límites

- **Red de prueba, sin auditoría externa y sin dinero real.** Antes de la red principal falta una auditoría.
- **Los oráculos y la federación los operan hoy los autores de brasa.** Lo que sigue es un oráculo para la federación de bomberos y otro para un operador externo. El contrato ya permite rotarlos sin mover el fondo.
- **La huella no frena un dato falso: permite detectarlo después.** Si los dos oráculos mienten a la vez, el contrato paga, pero como mucho la meta y solo a destinatarios acreditados.
- **Los datos de FIRMS llegan con unas 3 horas de demora, y la persistencia pide dos días.** Lo que se acorta son los días de una colecta: desde que se reporta, el pago sale en segundos.
- **El mapa de uso del suelo no distingue una pastura sembrada de un pastizal.** Qué se filtra y qué no: [`FOCOS-QUE-NO-SON-INCENDIOS.md`](docs/producto/FOCOS-QUE-NO-SON-INCENDIOS.md).
- **La cadena muestra a quién llegó cada dólar, no en qué se gastó.** Pagar por tramos contra comprobantes está en el [roadmap](docs/producto/roadmap.md).
- **La primera versión del contrato fue en Solidity**, probada en Avalanche Fuji durante el hackathon, con un pago con datos reales el 12/11/2026. Ya no es la vigente; el código sigue en [`avalanche/`](avalanche/) y sus direcciones en [`DIRECCIONES.md`](docs/tecnico/DIRECCIONES.md).

## Licencia y atribuciones

Código bajo licencia [MIT](LICENSE). El nombre "brasa" y el logo no están incluidos en la licencia. Hecho en Chaco, Argentina, con ayuda de asistentes de programación con IA.

Focos: NASA FIRMS (LANCE). Alerta temprana: GOES-19 (NOAA), vía el programa Queimadas del INPE. Uso del suelo: ESA WorldCover 2021 (CC BY 4.0). Clima: Open-Meteo. Mapa: imagen satelital Esri World Imagery (Esri, Vantor, Earthstar Geographics), nombres de Esri con datos de © OpenStreetMap contributors, relieve AWS Terrain Tiles (Mapzen). Tierra 3D: NASA Blue Marble. Órbitas: TLE de NORAD (SGP4, satellite.js). Límite de Salta: geoBoundaries (CC BY 2.5).
