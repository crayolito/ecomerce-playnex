# Runbook Unidad 11 — grants tests

> Solo Docker LOCAL. Política: topology → **Entornos de datos**.

Prereq: `playnex_test` local + `DATABASE_URL_TEST` loopback + fixture `playnex_grants_probe`.
Host ≠ loopback → parar. No tocar VPS.

```bash
npm run test:pg-grants
```
