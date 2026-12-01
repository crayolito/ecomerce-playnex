# Estructura de proyecto Next

> Constitución → "No Clean Architecture en un CRUD" y "dependencias solo hacia adentro". Esta referencia es CÓMO se cumplen las dos a la vez en Next.

## Default: feature-based + capa fina de use-cases

```
src/
├── app/                  # SOLO routing: layout, page, loading, error, route.ts. Sin lógica.
│   ├── (marketing)/      # route groups: no afectan la URL
│   └── (dashboard)/
│       └── _components/  # prefijo _ = fuera del routing, privado a esa ruta
├── features/<x>/
│   ├── components/
│   ├── actions.ts        # 'use server' — orquesta: valida, autoriza, llama use-case
│   ├── use-cases.ts      # lógica pura: sin next/*, sin ORM (recibe el acceso a datos por parámetro)
│   ├── data.ts           # 'server-only' — DAL de la feature: authz + DTO
│   └── schema.ts         # zod — se reusa en form (UX) y action (validación real)
├── components/           # UI compartida real (Rule of Three)
├── lib/                  # infra: cliente BD, auth config, logger
├── config/               # env validado con zod al arrancar (constitución → credenciales verificadas al iniciar)
├── instrumentation.ts    # register() + onRequestError
└── proxy.ts
```

Dirección única: `lib`/`components` → `features` → `app`. `features` nunca importa de `app`; una feature consume otra solo por su índice público.

## Cuándo sí la arquitectura completa (domain/application/infrastructure + DI)

Solo con la señal real, no hipotética (mismo criterio que `nestjs-reference/references/escalado-capas.md`): varios equipos dueños de dominios separados, swap de infraestructura ya planificado, o compliance que exige reglas 100% aisladas del framework. Sin eso, un contenedor DI en Next agrega indirección que además fricciona con RSC (los Server Components son funciones, no clases con constructor). Si ya existe en el repo: se respeta (constitución → Código existente).

## Fitness function (gate `arch` del recibo)

Copiá `.cursor/templates/dependency-cruiser.nextjs.cjs` sobre `.cursor/dependency-cruiser.cjs` en proyectos Next con esta estructura. Verifica:
- `use-cases.ts` no importa `next/*` ni el ORM.
- `features/` no importa `app/`.
- `hooks/` (siempre cliente) no importa `data.ts`/`dal/`. Componentes sí pueden (un Server Component llama al DAL); que un `'use client'` no lo haga lo cubre `server-only` en build — depcruise no ve directivas.
- `components/` y `lib/` no importan features; features no se importan por dentro; sin ciclos.
- Probado contra un proyecto de juguete con una violación sembrada por regla: las 5 reglas la reportan.
- Requisito: dependency-cruiser soporta TypeScript < 7. Con TS 7 (compilador nativo) el gate cruza 0 módulos y da verde falso: fijá `typescript@5` en devDependencies o verificá que el reporte diga "N modules cruised" con N > 0.

## Deuda que se detecta al entrar a un proyecto existente

- App Router y Pages Router conviviendo sin plan de migración → deuda real, reportarla.
- Lógica de negocio dentro de `route.ts`/actions → señalar (no mover sin permiso — constitución).
- `process.env` suelto en vez de `config/` validado → señalar.
