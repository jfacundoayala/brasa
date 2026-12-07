import { test } from "node:test";
import assert from "node:assert/strict";
import { eventosSensibles, SENSIBLES } from "../src/vigia.mjs";

// En la prueba los valores ya vienen "nativos": no hace falta el SDK.
const nativo = (v) => v;
const evento = (nombre, temas, valor, n) => ({ id: `000${n}-1`, topic: [nombre, ...temas], value: valor, txHash: `tx${n}`, ledger: 100 + n, ledgerClosedAt: "2026-12-07T10:00:00Z" });

test("el vigía avisa de los cambios de roles y credenciales, y deja pasar donaciones y pagos", () => {
  const zona = new Uint8Array(32).fill(7);
  const lista = eventosSensibles(
    [
      evento("donated", [zona, "GDONANTE"], { net: 95n }, 1),
      evento("oracle_proposed", [0], { signer: "GNUEVO", active_from: 1796630000n }, 2),
      evento("released", [zona, 3n, zona], { amount: 210n }, 3),
      evento("recipient_added", [new Uint8Array(32).fill(1), zona], { kind: 0, wallet: "GCUARTEL", active_from: 1796630000n }, 4),
      evento("responders_set", [zona], { ids: [new Uint8Array(32).fill(1)], valid_until: 1799000000n }, 5),
      evento("federation_changed", [], { previous: "GVIEJA", current: "GNUEVA" }, 6),
    ],
    nativo,
  );
  assert.deepEqual(lista.map((e) => e.nombre), ["oracle_proposed", "recipient_added", "responders_set", "federation_changed"]);
  assert.equal(lista[0].titulo, SENSIBLES.oracle_proposed);
  assert.equal(lista[0].tx, "tx2");
  // Lo que se publica en el aviso tiene que poder escribirse como JSON: sin bigint ni bytes crudos.
  assert.equal(lista[0].datos.active_from, "1796630000");
  assert.equal(lista[1].temas[1], "07".repeat(32));
  assert.equal(lista[2].datos.ids[0], "01".repeat(32));
  assert.doesNotThrow(() => JSON.stringify(lista));
});
