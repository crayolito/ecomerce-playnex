# Datos de prueba QA — T3 (2026-12-20)

Solo aplica a `playnexstore_qa` (Docker local). Nunca producción.

## Qué se cambió

### Productos activados (24 con imagen + 2 ZonaMovie sin imagen)

Se pasó `status` de `hidden` a `active` y `is_featured = true` en los 25 productos listados.
Todos los productos ya tenían una variante `is_enabled = true`; no se tocó ninguna variante.

| # | Producto | Categoría | Imágenes | Propósito |
|---|----------|-----------|----------|-----------|
| 1 | Apex Legends Coins Xbox Global | Gaming | 2 | Juego PC/consola (ya activo) |
| 2 | App Store & iTunes Brazil | Gif Card | 3 | Gift card (ya activo) |
| 3 | Battlefield 6 XBOX Games Global | Gaming | 3 | Juego consola |
| 4 | Bigo Live Global | Gif Card | 3 | Gift card |
| 5 | Call of Duty Games Xbox Global | Gaming | 3 | Juego consola |
| 6 | Discord Nitro Global | Gif Card | 3 | Gift card |
| 7 | Dragon Ball Z (XBOX) Global | Gaming | 2 | Juego consola |
| 8 | EA SPORTS FC 26 EA - PC Global | Gaming | 3 | Juego PC |
| 9 | Free Fire (LATAM) Membresias | Direct Top Up | 2 | Recarga directa |
| 10 | Garena Free Fire Global | Gaming | 1 | Recarga (1 sola imagen) |
| 11 | Genshin Impact (Global) | Direct Top Up | 2 | Recarga directa |
| 12 | Google Play USA | Gif Card | 3 | Gift card |
| 13 | Grand Theft Auto VI (GTA 6) XBOX | Gaming | 3 | Juego consola |
| 14 | Minecraft Java Global | Gaming | 3 | Juego PC |
| 15 | Mobile Legends Diamantes Global | Gaming | 3 | Recarga móvil |
| 16 | Netflix USA | Software & Apps | 3 | Suscripción |
| 17 | Nintendo Japan | Gif Card | 2 | Gift card |
| 18 | PlayStation USA | Gaming | 3 | Gift card consola |
| 19 | PUBG Mobile UC Global | Gaming | 3 | Recarga móvil |
| 20 | Razer Gold Brazil | Gaming | 3 | Gift card |
| 21 | ROBLOX Brazil | Gaming | 3 | Recarga |
| 22 | Roblox USA | Gaming | 2 | Recarga |
| 23 | Steam Games Global | Gaming | 2 | Gift card PC |
| 24 | LT - 1 Mes 4 Dispositivo (1 Créditos) | ZonaMovie | **0** | Fallback sin imagen |
| 25 | ZM - 1 MES 1 PANTALLA SIN XXX | ZonaMovie | **0** | Fallback sin imagen |

> Nota: "Valorant Brazil" no existe con ese título exacto en la BD (figura como `Valorant  Brazil` con doble espacio); para no editar datos del proveedor se dejó fuera y se completó con Razer Gold Brazil.

### Categorías

Las 5 categorías quedaron `status = 'active'`: `gaming`, `gif-card`, `direct-top-up`, `software-apps`, `zonamovie`.

### Métodos de pago

Los 3 métodos de `payment_methods` quedaron `is_enabled = true`:

- `binance_pay` — Binance Pay (USDT)
- `qr_bob` — QR en Bolivianos (BOB)
- `wallet` — Saldo de la tienda (BOB)

## Cómo revertir

```bash
PGURL="postgres://playnex_app_qa:466K2yaQt2y3eJNheA8BjQzTDD8PML2M@127.0.0.1:5433/playnexstore_qa?sslmode=disable"
psql "$PGURL" -f scripts/qa-revert-datos-prueba.sql
```

El script es idempotente: no borra filas, restaura los 25 productos a `hidden`, deja `Apex Legends Coins Xbox Global` y `App Store & iTunes Brazil` activos como antes, y devuelve categorías y métodos de pago a `hidden` / `false`.
