## Qué cambia
<!-- Una o dos líneas. -->

## Cómo lo probé
- [ ] `cargo test --manifest-path stellar/Cargo.toml`
- [ ] `cd relayer && npm test`
- [ ] `cd web && npx tsc --noEmit && npm run build`
- [ ] `node .github/revisar-enlaces.mjs`
- [ ] Revisado en el navegador (celular y escritorio), si toca la web

## Seguridad
- [ ] Sin claves, `.env` ni billeteras en el diff (`git diff --cached`)
- [ ] Si toca un contrato, lo revisa una segunda persona antes de unirlo
