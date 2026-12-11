# Revisiones del contrato

## Contrato de Stellar

Antes de publicarlo en la red de prueba se revisó con las guías de seguridad para contratos de Stellar. Se corrigieron cuatro defectos, cada uno con su test:

- Un traspaso de federación propuesto quedaba abierto para siempre. Ahora vence a los 7 días.
- Una propuesta vencida para un oráculo podía trabar el cambio del otro. Ahora se limpia sola.
- Las demoras se podían fijar en cero. Ahora tienen un mínimo de 1 hora.
- Una zona se podía crear sin tope por incendio. Ahora el tope es obligatorio.

Tests: 46 del contrato y 71 del oráculo.

### Auditoría Soroban del 9/12/2026

Sin hallazgos críticos ni altos. Cada arreglo tiene su prueba en `stellar/contracts/brasa-fund/src/test.rs`. El contrato desplegado es la versión anterior; estos arreglos llegan con el próximo despliegue.

| Hallazgo | Severidad | Estado | Prueba |
|---|---|---|---|
| H-01. Con demoras de 1 hora, una federación comprometida cambiaba los dos oráculos en 3 horas | Medio | Arreglado: la demora de oráculos tiene un piso de 2 días (6 días para cambiar los dos) | `la_federacion_tarda_dias_en_cambiar_los_dos_oraculos`, `las_demoras_tienen_piso_y_techo` |
| H-02. Un monto enorme abortaba la cuenta de la comisión en vez de devolver un error | Bajo | Arreglado: cuentas con `checked_*` y error `AmountTooLarge` (#20) | `un_monto_enorme_devuelve_error_en_vez_de_abortar` |
| H-03. Costos extremos al crear una zona abortaban en vez de devolver `BadConfig` | Bajo | Arreglado: la suma va después de acotar cada costo | `costos_extremos_al_crear_una_zona_dan_error_en_vez_de_abortar` |
| H-04. La billetera de una credencial o la tesorería podían ser el propio contrato y el USDC quedaba trabado | Bajo | Arreglado: se rechazan | `el_propio_contrato_no_puede_ser_billetera_ni_tesoreria` |
| H-05. Si la tesorería no podía recibir, toda donación directa fallaba | Bajo | Arreglado: la comisión va al destinatario; el donante la paga igual | `si_la_tesoreria_no_puede_recibir_la_donacion_directa_llega_entera`, `un_donante_sin_saldo_para_la_comision_no_dona_directo`, `el_donante_firma_lo_mismo_llegue_o_no_la_comision_a_la_tesoreria` |
| H-06. Nada impedía que la federación fuera uno de los oráculos | Info | Arreglado: se rechaza al desplegar, al proponer una clave y al aceptar un traspaso. Que `usdc` sea el USDC correcto lo comprueba quien despliega | `la_federacion_nunca_es_un_oraculo` |
| H-07. Cada oráculo autoriza solo su reporte, no el par | Info | Decisión de diseño: cada reporte es una observación propia y combinar dos genuinos no cambia la regla (frescura, 3 h entre reportes y dato nuevo) | `hacen_falta_las_dos_firmas` |
| H-08. No hay función de retiro ni de actualización | Info | Decisión de diseño: es la promesa del fondo. Un USDC enviado directo al contrato, sin `donate_to_zone`, queda trabado | — |
| H-09. Las lecturas no renovaban la vigencia del contrato | Info | Arreglado: las lecturas también la renuevan | `leer_el_fondo_renueva_la_vigencia_del_contrato` |
| H-10. soroban-sdk 29.0.1 con la 30 ya publicada | Info | Se queda en 29: ningún arreglo lo necesita | — |
| H-11. Faltaban pruebas de firma de otra cuenta | Info | Arreglado: pruebas nuevas | `solo_la_cuenta_nombrada_acepta_la_federacion`, `solo_la_federacion_cancela_una_propuesta_de_oraculo`, `un_cuartel_de_otra_zona_no_se_asigna_ni_cobra` |

Lo que sigue en este documento es la historia de la primera versión del contrato, escrita en Solidity ([`avalanche/`](../../avalanche/README.md)).

El contrato pasó por varias rondas de revisión antes de desplegarse, propias y con herramientas de análisis externas. Cada hallazgo corregido quedó cubierto por un test que corre en cada cambio.

Las medidas de seguridad y cómo avisar de un problema están en [`../../SECURITY.md`](../../SECURITY.md). Qué frena cada ataque: [`MODELO-DE-AMENAZAS.md`](MODELO-DE-AMENAZAS.md).

## Primera versión: cómo se revisaba cada cambio

- **Tests automáticos** en cada pull request: 116 del contrato.
- **Búsqueda de claves privadas** en cada cambio, en la computadora y en el CI.
- **Web:** revisión de tipos y compilación completa.
- **Enlaces de la documentación** revisados en cada cambio.
- **Código verificado** en Sourcify, con coincidencia exacta.

## Qué se corrigió

Cada fila es un hallazgo de una revisión, su arreglo y el test que lo comprueba (`avalanche/test/BrasaFund.ts`).

| Hallazgo | Arreglo | Test |
|---|---|---|
| Un destinatario nuevo podía cobrar apenas se lo daba de alta | Demora pública antes de poder cobrar | "un carnet nuevo no cobra hasta pasada la demora (anti-autocredencial)" |
| Un reporte que no liberaba nada gastaba la espera entre pagos | Ya no la gasta | "un reporte que libera 0 no arranca el cooldown" |
| Una observación anterior podía volver a contarse | Se rechaza | "no se vuelve a contar una observación anterior a la última liberación" |
| Una billetera bloqueada frenaba el pago de todos | El resto cobra. Esa parte vuelve al fondo | "un pago que falla (billetera bloqueada) no frena al resto y el dinero vuelve al fondo" |
| Las bajas ocupaban lugar en la lista de destinatarios | La baja libera el lugar | "revocar libera el lugar en la lista (el tope de 25 no se llena con bajas)" |
| Una zona podía crearse con valores extremos | Cotas al crear la zona | "createZone pone cotas de cordura (cooldown y costos)" |
| Un token que cobra al transferir descuadraba el saldo | Se acredita lo que llegó de verdad | "con un token que cobra al transferir, la zona acredita lo que llegó de verdad" |
| Se podían hacer donaciones vacías | El mínimo es mayor que cero | "el mínimo de donación no puede ser 0 (evita aportes vacíos o que son solo comisión)" |
| El reporte no estaba atado al polígono de la zona | El polígono va dentro de la firma | "un reporte contado con otro polígono revierte" |

## Revisión de diciembre de 2026 (Stellar)

Cada fila es un hallazgo de la revisión, su arreglo y la prueba que lo comprueba. Las del oráculo están en `relayer/test/` y las del contrato en `stellar/contracts/brasa-fund/src/test.rs`.

| Hallazgo | Arreglo | Prueba |
|---|---|---|
| El mismo incendio podía cobrar de nuevo con una detección suelta en otra parte de la provincia | La hora del dato es la última vez que cada satélite vio ese incendio | "la hora del dato es la última vez que cada satélite vio el incendio…" |
| El envío podía quedar esperando para siempre | Corta a los 150 segundos y muestra el hash | "la espera de una transacción termina…" |
| Una firma falsa con hora enorme tapaba a las reales en el buzón | Las firmas se comprueban antes de elegir la más nueva | "buzón: una firma falsa con hora enorme no tapa a la firma real" |
| Un archivo de firma podía mostrar algo distinto de lo firmado | Se rechaza el reporte mal escrito | "una firma con el reporte mal escrito se rechaza…" |
| Una opción mal escrita se ignoraba y el comando enviaba igual | El comando se frena | A mano: `reportar --simluar` sale con código 2 |
| `verificar-hash` daba por buena una transacción fallida o de otro contrato | Sale con error | A mano, con una copia guardada |
| La página dibujaba un dato del archivo de focos sin revisarlo | Se valida cada elemento y el nivel solo puede ser 1, 2 o 3 | Compilación con tipos |
| Con más de 31 destinatarios el pago entero fallaba | Hasta 15 cuarteles asignados y 10 entidades de asistencia | `un_pago_con_todos_los_destinatarios_que_admite_la_zona_entra` |
| Una zona podía crearse sin espera entre pagos o con un mínimo de focos imposible | Espera de 2 días como piso; mínimo de focos acotado | `crea_zona_una_sola_vez_y_valida` |
| Una billetera podía tener varias credenciales y cobrar varias veces | Una billetera, una credencial por zona | `credenciales_alta_tope_y_baja` |
| Si la tesorería no podía recibir, ninguna donación entraba | El donante paga el total y la comisión que no puede salir se queda en la zona | `si_la_tesoreria_no_puede_recibir_la_donacion_entra_sin_comision`, `un_donante_sin_saldo_para_la_comision_no_dona` |
| Un incendio grande ya apagado tapaba a uno activo y frenaba su pago | Solo cuenta un incendio que los dos satélites vieron en las últimas 24 horas | "un incendio grande ya apagado no tapa a uno activo más chico" |

Los arreglos del contrato valen para el próximo despliegue. El contrato que hoy está en la red de prueba no se puede cambiar.

Quedan abiertos y dependen de decisiones del equipo: quién tiene la clave de la federación y con cuántas firmas, qué hacer cuando la zona tiene poco saldo en el momento del pago, cómo reintentar la parte de un cuartel que no pudo recibir, y un identificador de incendio dentro del reporte.

## Qué sumó el contrato v3

| Mejora | Test |
|---|---|
| Cobra solo el cuartel que la federación asignó al incendio | "solo cobran los cuarteles que la federación asignó al incendio" |
| Un mismo dato de la NASA paga una sola vez | "un mismo dato de NASA no paga dos veces, aunque pase el cooldown" |
| Las claves de firma se rotan de a una, con propuesta pública y demora | "las claves se rotan de a una: no se pueden reemplazar las dos de golpe" |
| La federación se traspasa en dos pasos, sin mover el fondo | "traspaso de la federación en dos pasos: la nueva acepta y la vieja pierde el rol" |
| Si no se pudo pagar nada, no se gasta ni la espera ni el dato | "si no se pudo pagar nada, no se gastan ni el cooldown ni el dato" |

Detalle del v3: [`../tecnico/CONTRATO-V3.md`](../tecnico/CONTRATO-V3.md).

## Paso siguiente

Auditoría externa, fuzzing con herramientas dedicadas y análisis estático en el CI, antes de la red principal. El plan está en [`../producto/roadmap.md`](../producto/roadmap.md).
