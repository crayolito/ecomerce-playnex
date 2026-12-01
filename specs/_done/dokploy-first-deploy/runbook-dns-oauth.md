# Runbook — DNS Hostinger + checklist Google/Vemper

**Dominio canónico:** `https://playnexstore.com`  
**VPS / allowlist Vemper:** `187.127.17.128`  
**Estado DNS 2026-12-01:** apex/`www` aún resuelven a `2.57.91.91` (parking Hostinger).  
**Evidencia app en VPS:** `curl -k -H "Host: playnexstore.com" https://187.127.17.128/` → HTML con `<title>PlayNexStore</title>` (Dokploy Traefik OK).  
Hasta corregir el A record, `https://playnexstore.com` muestra la página “Parked Domain” de Hostinger, **no** la app.

## 1. DNS Hostinger (obligatorio para HTTPS)

En el panel Hostinger → Dominios → `playnexstore.com` → DNS:

| Tipo | Nombre | Valor | TTL |
|---|---|---|---|
| A | `@` (apex) | `187.127.17.128` | 300 o default |
| A | `www` | `187.127.17.128` | 300 o default |

Alternativa www: CNAME `www` → `playnexstore.com` (una sola estrategia).

Verificar:

```bash
nslookup playnexstore.com
nslookup www.playnexstore.com
```

Ambos deben mostrar `187.127.17.128`. Hasta entonces el smoke HTTPS (AC-9) permanece rojo.

## 2. Dominios en Dokploy

Application PlayNexStore → Domains:

- `playnexstore.com` — HTTPS / Let's Encrypt
- `www.playnexstore.com` — HTTPS / Let's Encrypt

Configurar **después** de que el DNS apunte al VPS (o esperar a que Let's Encrypt valide).

## 3. Vemper (manual)

Allowlist IP del servidor: **`187.127.17.128`** (no la IP de tu PC).

## 4. Google Cloud Console (base futura OAuth — aún mock en app)

Cuando se cablee Auth:

- Authorized JavaScript origins: `https://playnexstore.com`
- Authorized redirect URIs: según el provider (p. ej. `https://playnexstore.com/api/auth/callback/google`)

No implementar OAuth en este ciclo.
