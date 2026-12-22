---
name: test-infra
description: "Trigger: tests de integración HTTP+BD, BD de tests, Docker de tests, puertos, teardown, contenedores huérfanos. Infra local para tests contra BD real, siempre en loopback."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Infraestructura de tests — BD real, siempre local

Política de entornos (qué base, qué puerto, quién se conecta): **`.cursor/skills/database/runtime/topology.md` → Entornos de datos** (dato del proyecto). Vacío → preguntá, no asumas.

## Reglas
- Tests contra BD **efímera local** (Docker, loopback `127.0.0.1`). Prohibido apuntar a VPS/prod o abrir túneles SSH a una BD remota. DSN que no es loopback → PARÁ.
- Esquema por **migraciones reales** (las mismas del deploy), nunca `db push`/sync del ORM.
- Un solo contenedor/puerto de tests por proyecto (el que declara topology); compose con `-p <proyecto>` y puertos atados a `127.0.0.1`.
- Todo script que levanta algo tiene teardown garantizado (`trap`/`finally`). Al terminar la suite: `docker ps` sin huérfanos del proyecto.

## Checklist de higiene (lo corre la verificación (skill `verificacion`))
- [ ] Sin contenedores/procesos huérfanos tras la suite
- [ ] Teardown garantizado en cada script nuevo o tocado
- [ ] Compose con `-p` y puertos en 127.0.0.1
- [ ] Migraciones reales, no `db push`
- [ ] Cero URLs de prod/VPS en config de tests

📚 Referencias cargadas: [test-infra]
