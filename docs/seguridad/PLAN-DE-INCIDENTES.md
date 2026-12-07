# Plan de incidentes

Qué hacer cuando algo sale mal: una clave robada, un cambio en el contrato que nadie del equipo hizo, o un pago que no corresponde. Complementa al [modelo de amenazas](MODELO-DE-AMENAZAS.md).

Hoy brasa corre en la red de prueba de Stellar, con USDC sin valor. Este plan está escrito para que ya esté probado el día que haya dinero real.

## Cómo nos enteramos

El [vigía](../../.github/workflows/vigia.yml) lee los eventos del contrato cada seis horas y abre un aviso en GitHub por cada cambio de roles o de credenciales. Le llega a todas las personas que siguen el repositorio.

| Aviso | Qué significa | Cuánto tiempo hay |
|---|---|---|
| Se propuso cambiar la clave de un oráculo | La federación propuso una clave nueva para un satélite | La demora de oráculos de la zona, antes de que se pueda aceptar |
| Cambió la clave de un oráculo | La clave nueva ya firma reportes | Ninguno: ya vale |
| Se acreditó un destinatario nuevo | Una billetera nueva va a poder cobrar | La demora de destinatarios, antes de que pueda cobrar |
| Cambió la asignación de cuarteles | Cambió quién cobra el próximo incendio | Ninguno: vale al instante |
| Se propuso traspasar la federación | Otra cuenta puede aceptar el rol | Hasta que la cuenta nueva acepte |
| La federación cambió de cuenta | La cuenta nueva ya manda | Ninguno: ya vale |

Cada aviso se cierra con un comentario que diga quién hizo el cambio y por qué. Un aviso que nadie reconoce es un incidente.

## Lo primero, siempre

1. **Avisar a la otra persona del equipo** por un canal que no sea GitHub (teléfono o mensaje directo). Si la cuenta de GitHub está comprometida, los avisos de ahí no son confiables.
2. **No borrar nada.** Los eventos del contrato y el historial del repositorio son la prueba de lo que pasó.
3. **Anotar la hora y el hash de la transacción** que disparó el aviso.

## Según qué clave se comprometió

### Clave de un oráculo

Un oráculo solo no puede liberar dinero: hacen falta los dos.

1. La federación propone una clave nueva para ese satélite con `propose_oracle`.
2. Pasada la demora, la acepta con `accept_oracle`.
3. Mientras tanto, la otra persona no firma ningún reporte que no haya revisado contra los datos de la NASA.

### Clave de la federación

Es el caso más grave: quien la tiene puede acreditar una billetera propia y asignársela, o cambiar los dos oráculos.

1. Si la federación todavía tiene la clave: traspasar el rol a una cuenta nueva con `transfer_federation` y aceptarlo desde esa cuenta.
2. Dar de baja con `revoke_recipient` toda credencial que el equipo no reconozca.
3. Cancelar con `cancel_oracle` toda propuesta de oráculo que el equipo no reconozca.
4. Volver a asignar los cuarteles con `set_responders`.
5. Si el atacante ya traspasó la federación a una cuenta suya, el contrato no tiene cómo revertirlo. Lo que queda es avisar a los donantes, dejar de recomendar ese contrato en la web y publicar uno nuevo.

El punto 5 es una limitación conocida del contrato de hoy. La reforma pendiente es una demora en el traspaso, para que la federación actual pueda cancelarlo a tiempo.

### Clave de la tesorería

La tesorería solo recibe la comisión. No puede mover el fondo. Se cambia la cuenta en el próximo contrato y se deja constancia.

### Cuenta de GitHub o de Vercel

1. Cambiar la contraseña y cerrar todas las sesiones.
2. Revisar los últimos cambios en `main` y en la rama `datos`, y las publicaciones de Vercel.
3. Si la web publicada no coincide con `main`, volver a publicar desde un commit conocido.

La web no tiene claves: lo peor que puede hacer quien la controle es mostrar un contrato falso para que la gente done ahí. Por eso el paso 3 no espera.

## Avisar a los donantes

Si hubo un pago que no corresponde, o si un contrato deja de ser confiable:

1. Un cartel en la portada de la web, con la fecha y lo que se sabe.
2. Un aviso fijado en el repositorio con las transacciones involucradas.
3. Cuando esté resuelto, un informe corto: qué pasó, cuánto dinero estuvo en juego, qué se cambió.

## Reportar una falla

Quien encuentre una falla de seguridad sigue [`SECURITY.md`](../../SECURITY.md).
