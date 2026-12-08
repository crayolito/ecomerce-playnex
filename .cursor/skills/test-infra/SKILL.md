---
name: test-infra
description: Infra local HTTP+BD. PlayNex tests/QA solo Docker local.
---

# Infraestructura de tests — BD local

Política: **.cursor/skills/database/runtime/topology.md → Entornos de datos**.

Solo Docker LOCAL (postgres:18, playnex_test, loopback). Prohibido VPS/prod. PlayNex no usa irtumall-test. DSN agente no loopback → parar. Cero túnel SSH a BD remota.

📚 Referencias cargadas: [test-infra]