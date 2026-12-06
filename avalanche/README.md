# La primera versión, en Avalanche

Acá está el contrato con el que nació brasa en el Hackathon Argentina Space 2026: `BrasaFund`, escrito en Solidity y probado en Avalanche Fuji. Con él se hizo, el 12/11/2026, un pago con datos reales del día.

**Esta carpeta es un archivo.** La versión vigente corre en Stellar: el contrato está en [`../stellar/`](../stellar/README.md), y el oráculo y la web ya no hablan con este contrato.

| Qué | Dónde |
|---|---|
| Contrato y contratos de prueba | `contracts/` |
| 116 tests | `test/BrasaFund.ts` |
| Scripts de despliegue, alta de la federación, asignación de cuarteles y donación | `scripts/` |
| Los despliegues en Fuji y los pagos que hizo cada uno | [`despliegues/`](despliegues/) |
| Direcciones y transacciones | [`../docs/tecnico/DIRECCIONES.md`](../docs/tecnico/DIRECCIONES.md) |
| Qué cambió en cada versión | [`../docs/tecnico/CONTRATO-V2.md`](../docs/tecnico/CONTRATO-V2.md) y [`../docs/tecnico/CONTRATO-V3.md`](../docs/tecnico/CONTRATO-V3.md) |

## Correr los tests

```bash
cd avalanche
npm ci
npx hardhat test
```

Desde la raíz del repo: `npm run instalar:avalanche` y `npm run test:avalanche`.

## El oráculo y la web de esta versión

El oráculo que firmaba los reportes de este contrato (firma EIP-712, comandos `reportar`, `firmar` y `enviar`) y la web que donaba con Core o MetaMask quedaron en el historial del repo. El último commit que los tiene es [`7de5cd6`](https://github.com/jfacundoayala/brasa/tree/7de5cd652abbddb93cae004add974aaa8b65b6fc):

```bash
git checkout 7de5cd6
```

Ahí, `docs/tecnico/CORRER-EN-LOCAL.md` explica cómo levantar el nodo local, desplegar y verificar un pago de Fuji con `verificar-hash --tx 0x…`.
