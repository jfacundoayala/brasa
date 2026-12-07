# Compilación verificable del contrato

En la red no hay nada que ate un contrato publicado al código que dice ser. Este paso cierra ese hueco:
el contrato se compila en GitHub, a la vista, y GitHub firma una constancia que dice "este archivo salió
de este código, en esta corrida". Sigue la norma SEP-0055 de Stellar.

## Para quien publica el contrato

1. Dejar en la rama principal el código que se va a publicar, con las pruebas pasando.
2. Subir una etiqueta que empiece con `contrato-v`, por ejemplo:

   ```bash
   git tag contrato-v2.0.0
   git push origin contrato-v2.0.0
   ```

3. Esperar a que termine la tarea "Contrato verificable" en la pestaña Actions. Deja una publicación
   en GitHub con el archivo `brasa-fund_v….wasm` adjunto.
4. **Publicar en la red ese archivo**, el que quedó adjunto. No uno compilado en la computadora propia:
   aunque el código sea el mismo, el archivo puede salir distinto y la constancia ya no serviría.

## Para quien quiere comprobarlo

1. Buscar el contrato en [stellar.expert](https://stellar.expert): si la compilación fue verificada,
   muestra el repositorio y el punto exacto del historial del que salió.
2. O a mano, con la huella del archivo compilado (64 caracteres, la muestra el explorador):

   ```bash
   curl https://api.github.com/repos/jfacundoayala/brasa/attestations/sha256:LA_HUELLA
   ```

   Si devuelve una constancia, GitHub da fe de que ese archivo se compiló desde este repositorio.

## Límites de esta comprobación

- Demuestra **de qué código salió** el contrato. No demuestra que ese código esté bien: para eso están
  las pruebas, las revisiones de [seguridad](../seguridad/LEEME.md) y, antes de manejar plata real, una
  auditoría externa.
- El contrato de prueba que está hoy en la red se publicó antes de armar este paso, así que no tiene
  constancia. La va a tener el próximo que se publique.
- La tarea usa un flujo de terceros (stellar-expert) fijado por su identificador exacto. Ese flujo llama
  a su vez a herramientas de GitHub y de Stellar que no se pueden fijar desde acá.
