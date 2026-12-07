# Revisiones del contrato

## Contrato de Stellar

Antes de publicarlo en la red de prueba se revisó con las guías de seguridad para contratos de Stellar. Se corrigieron cuatro defectos, cada uno con su test:

- Un traspaso de federación propuesto quedaba abierto para siempre. Ahora vence a los 7 días.
- Una propuesta vencida para un oráculo podía trabar el cambio del otro. Ahora se limpia sola.
- Las demoras se podían fijar en cero. Ahora tienen un mínimo de 1 hora.
- Una zona se podía crear sin tope por incendio. Ahora el tope es obligatorio.

Tests: 32 del contrato y 65 del oráculo.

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
| Con la clave de la federación robada se podía acreditar una billetera propia o cambiar los dos oráculos en pocas horas | El piso de las dos demoras sube de 1 hora a 2 días | `las_demoras_tienen_piso_y_techo` |
| El traspaso de la federación valía en el momento de aceptarlo | Se puede aceptar recién a los 7 días, y hasta entonces la federación actual lo cancela | `traspaso_de_federacion_en_dos_pasos`, `un_traspaso_de_federacion_vence` |
| Se podía juntar lo que un satélite vio hoy con lo que el otro vio ayer | Los datos de los dos satélites no pueden diferir más de 3 horas | `los_dos_datos_tienen_que_ser_de_la_misma_pasada` |
| Un reporte sobre una zona sin saldo gastaba las firmas y publicaba un evento vacío | Se rechaza entero; las firmas siguen sirviendo | `zona_sin_fondos_rechaza_el_reporte_sin_evento_ni_espera` |
| El USDC mandado directo al contrato quedaba trabado | Cualquiera puede anotarlo en una zona con `sync_surplus`; no saca nada del contrato | `el_usdc_mandado_directo_al_contrato_se_anota_en_una_zona`, `con_dos_zonas_el_sobrante_no_toma_saldo_de_la_otra` |
| Un pago que no le llegaba a un destinatario volvía al fondo y no se podía reintentar | Queda a su nombre y lo cobra con `claim` cuando puede recibir. Si le dan de baja la credencial, vuelve a la zona | `un_pago_que_no_llega_queda_a_cobrar_y_no_frena_al_resto`, `lo_que_quedo_a_cobrar_de_una_credencial_dada_de_baja_vuelve_a_la_zona` |
| Los dos reportes no estaban atados al mismo incendio | El reporte lleva un identificador del incendio y el contrato exige que coincidan | `los_dos_reportes_tienen_que_ser_del_mismo_incendio` |
| Una donación mínima justo antes del reporte gastaba la espera con un pago ínfimo | Si la zona no cubre el 10 % de lo que corresponde, no se paga y no se gasta la espera | `una_zona_casi_vacia_no_paga_ni_gasta_la_espera` |
| Nadie fuera de la federación podía frenar un cambio sospechoso | Un guardián que solo cancela propuestas y da de baja credenciales. No mueve nada y no puede ser la federación | `el_guardian_frena_pero_no_manda`, `solo_el_guardian_veta_y_no_puede_ser_la_federacion` |
| Si la tesorería no podía recibir, la donación directa fallaba | Llega sin comisión. Un donante al que no le alcanza para la comisión no dona | `donar_directo_con_la_tesoreria_bloqueada_llega_sin_comision` |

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

## Reformas que no se hicieron

Salieron de la misma revisión y se dejaron afuera a propósito.

| Reforma | Por qué no |
|---|---|
| Un destino final para el saldo de una zona abandonada | Sería una forma de sacar dinero del contrato hacia una cuenta elegida por la federación. El contrato no tiene ninguna, y esa es su regla principal |
| Un tope por destinatario cada 30 días | El valor tiene que salir de cuánto cobra un cuartel en un incendio largo. Sin ese dato, un tope inventado frenaría ayuda legítima |
| Una demora para cambiar la asignación de cuarteles | Atrasa el pago en un incendio real. La protección ya está en la demora de las credenciales: solo se asigna a un cuartel acreditado hace más de dos días |
| La espera entre pagos por incendio en vez de por zona | Un incendio que crece cambia de celda y de identificador: cobraría de nuevo sin esperar |

Fuera del contrato, la federación tiene que ser una cuenta de Stellar con varias firmas antes de manejar dinero real.

## Paso siguiente

Auditoría externa, fuzzing con herramientas dedicadas y análisis estático en el CI, antes de la red principal. El plan está en [`../producto/roadmap.md`](../producto/roadmap.md).
