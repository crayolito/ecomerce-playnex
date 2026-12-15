# Versiones y seguridad de Next — datos con fecha

> **Última verificación: 2026-09-22** (nextjs.org/support-policy, nextjs.org/blog, endoflife.date). Este es el ÚNICO archivo del kit con datos de versión de Next: cuando cambien, se actualiza acá y en ningún otro lado. Si la fecha tiene más de 3 meses, re-verificá antes de afirmar nada (constitución → Anti-invención).

## Política de soporte (oficial)

- Un major entra en **Active LTS** al salir y queda así hasta el siguiente major. Pasa a **Maintenance LTS** (solo fixes críticos y seguridad) y se mantiene **dos años desde su release inicial**.
- Estado a la fecha: **16.x Active LTS** (release oct-2025; 16.3 salió en jun-2026). **15.x Maintenance LTS con fin de vida 2026-10-21** (dos años desde el 2024-10-21). 14.x y anteriores: sin soporte.
- Consecuencia práctica: proyecto en 15 → plan de upgrade a 16 YA (spec con Paths en scope). En 16: seguir los parches.

## Parches de seguridad

- Next formalizó releases de seguridad **mensuales** con aviso previo (anunciado jul-2026; primer release mensual 2026-07-20: 16.2.11 / 15.5.21, 4 HIGH + 5 MEDIUM).
- Tarea periódica del dev (va a INICIO.md → Tareas periódicas): revisar nextjs.org/blog cada mes y actualizar el patch.

## Historial relevante (por qué esto es 🛑 y no deuda)

- CVE-2025-29927: bypass de autorización vía middleware en versiones afectadas → por eso el proxy no es la única capa de authz (`auth.md`).
- Dic-2025: RCE crítico (CVSS 10.0) en el protocolo de React Server Components, seguido de CVEs de DoS y exposición de código fuente en el mismo mecanismo.
- La lección de ambos: la superficie de RSC/actions es un endpoint público del framework; estar en versión sin parche = vulnerabilidad conocida activa.

## Señal de STOP

Proyecto fuera de las versiones con soporte de la tabla de arriba y sin plan de upgrade → 🛑 regla del pedido incompleto (constitución): no se agrega feature encima sin que el dev acepte la deuda explícita en `## Specs` del documento ODD.

## Breaking changes 15 → 16 que el agente tiene que conocer

`middleware.ts` → `proxy.ts` (Node runtime); `revalidateTag` exige 2º argumento; `cacheComponents` reemplaza `experimental.ppr`; Turbopack por defecto en dev y build; Node ≥ 20.9. Migración = cambio de alcance con spec, nunca "de paso".
