# ZonaMovie — muestras del probe (solo lectura)

> Generado por `scripts/zonamovie-probe.mjs` el 2026-12-10T22:11:35.225Z.
> Base: `https://zone593.com:2096/api/v1/public` · sólo `GET` de la lista blanca · máx. 1 request/s.
> **Valores sensibles enmascarados**: usuarios, contraseñas, emails, teléfonos, servidores,
> URLs M3U/EPG y cualquier URL/host. Se conservan nombres de campos, tipos y paginación.

## Notas de la corrida

- Lectura con credenciales: UNA sola llamada a `GET /lines/142736` (consume el tope horario).

## `GET /me`

- GET /me → **HTTP 200**
- Campos observados (6): `id` number · `username` string · `role` string · `credit_balance` number · `key` string · `scopes[]` string

```json
{
  "id": 9831,
  "username": "<redacted:str>",
  "role": "super_reseller",
  "credit_balance": 70,
  "key": "PLAYNEX WEB",
  "scopes": [
    "credits:read",
    "<7 ítem(s) omitido(s)>"
  ]
}
```

## `GET /credits`

- GET /credits → **HTTP 200**
- Campos observados (9): `credit_balance` number · `transactions[].id` number · `transactions[].from_user_id` number · `transactions[].to_user_id` null|number · `transactions[].amount` number · `transactions[].type` string · `transactions[].ref_subscription_id` number|null · `transactions[].note` string · `transactions[].created_at` string

```json
{
  "credit_balance": 70,
  "transactions": [
    {
      "id": 9597,
      "from_user_id": 9831,
      "to_user_id": null,
      "amount": -1,
      "type": "subscription_create",
      "ref_subscription_id": 142736,
      "note": "Created subscription for username: asdasdasd",
      "created_at": "2026-12-10T00:06:31"
    },
    "<3 ítem(s) omitido(s)>"
  ]
}
```

## `GET /plans`

- GET /plans → **HTTP 200**
- Campos observados (13): `[].id` number · `[].name` string · `[].plan_type` string · `[].duration_days` number · `[].duration_hours` null · `[].duration_months` null|number · `[].max_connections` number · `[].credit_cost` number · `[].is_trial` boolean · `[].trial_free` number · `[].catchup_days` number · `[].bouquets[].id` number · `[].bouquets[].name` string

```json
[
  {
    "id": 132,
    "name": "ZM DEMO 1H COMPLETO (prueba)",
    "plan_type": "trial",
    "duration_days": 1,
    "duration_hours": null,
    "duration_months": null,
    "max_connections": 2,
    "credit_cost": 0,
    "is_trial": true,
    "trial_free": 1,
    "catchup_days": 0,
    "bouquets": [
      {
        "id": 1,
        "name": "CANALES GENERAL"
      },
      "<12 ítem(s) omitido(s)>"
    ]
  },
  {
    "id": 28,
    "name": "LT - 1 Mes 4 Dispositivo (1 Créditos)",
    "plan_type": "viewer",
    "duration_days": 30,
    "duration_hours": null,
    "duration_months": 1,
    "max_connections": 4,
    "credit_cost": 1,
    "is_trial": false,
    "trial_free": 0,
    "catchup_days": 0,
    "bouquets": [
      {
        "id": 58,
        "name": "LATIN45-TOP HC"
      },
      "<20 ítem(s) omitido(s)>"
    ]
  },
  "<44 ítem(s) omitido(s)>"
]
```

## `GET /lines (muestra)`

- GET /lines → **HTTP 200**
- Campos observados (19): `total` number · `page` number · `per_page` number · `items[].id` number · `items[].username` string · `items[].owner_id` number · `items[].owner_username` string · `items[].plan_id` number · `items[].plan_name` string · `items[].expires_at` string · `items[].is_active` boolean · `items[].is_trial` boolean · `items[].is_banned` boolean · `items[].max_connections` number · `items[].created_at` string · `items[].last_connection_at` string|null · `items[].notes` null · `items[].contact_email` null · `items[].contact_phone` null

```json
{
  "total": 805,
  "page": 1,
  "per_page": 5,
  "items": [
    {
      "id": 142736,
      "username": "<redacted:str>",
      "owner_id": "<redacted:num>",
      "owner_username": "<redacted:str>",
      "plan_id": 28,
      "plan_name": "LT - 1 Mes 4 Dispositivo (1 Créditos)",
      "expires_at": "2027-01-10T00:06:30",
      "is_active": true,
      "is_trial": false,
      "is_banned": false,
      "max_connections": 4,
      "created_at": "2026-12-10T00:06:31",
      "last_connection_at": "2026-12-10T15:51:20",
      "notes": null,
      "contact_email": null,
      "contact_phone": null
    },
    "<4 ítem(s) omitido(s)>"
  ]
}
```

## `GET /lines/142736?credentials=false`

- GET /lines/142736 → **HTTP 200**
- Campos observados (22): `id` number · `username` string · `owner_id` number · `owner_username` string · `plan_id` number · `plan_name` string · `expires_at` string · `is_active` boolean · `is_trial` boolean · `is_banned` boolean · `max_connections` number · `created_at` string · `last_connection_at` string · `notes` null · `contact_email` null · `contact_phone` null · `bouquets[].id` number · `bouquets[].name` string · `password` null · `host` string · `links` null · `credentials_included` boolean

```json
{
  "id": 142736,
  "username": "<redacted:str>",
  "owner_id": "<redacted:num>",
  "owner_username": "<redacted:str>",
  "plan_id": 28,
  "plan_name": "LT - 1 Mes 4 Dispositivo (1 Créditos)",
  "expires_at": "2027-01-10T00:06:30",
  "is_active": true,
  "is_trial": false,
  "is_banned": false,
  "max_connections": 4,
  "created_at": "2026-12-10T00:06:31",
  "last_connection_at": "2026-12-10T15:51:20",
  "notes": null,
  "contact_email": null,
  "contact_phone": null,
  "bouquets": [
    {
      "id": 58,
      "name": "LATIN45-TOP HC"
    },
    "<20 ítem(s) omitido(s)>"
  ],
  "password": null,
  "host": "<redacted:str>",
  "links": null,
  "credentials_included": false
}
```

## `GET /lines/142736 (con credenciales)`

- GET /lines/142736 → **HTTP 200**
- Campos observados (23): `id` number · `username` string · `owner_id` number · `owner_username` string · `plan_id` number · `plan_name` string · `expires_at` string · `is_active` boolean · `is_trial` boolean · `is_banned` boolean · `max_connections` number · `created_at` string · `last_connection_at` string · `notes` null · `contact_email` null · `contact_phone` null · `bouquets[].id` number · `bouquets[].name` string · `password` string · `host` string · `links.m3u_ts` string · `links.m3u_hls` string · `links.epg` string

```json
{
  "id": 142736,
  "username": "<redacted:str>",
  "owner_id": "<redacted:num>",
  "owner_username": "<redacted:str>",
  "plan_id": 28,
  "plan_name": "LT - 1 Mes 4 Dispositivo (1 Créditos)",
  "expires_at": "2027-01-10T00:06:30",
  "is_active": true,
  "is_trial": false,
  "is_banned": false,
  "max_connections": 4,
  "created_at": "2026-12-10T00:06:31",
  "last_connection_at": "2026-12-10T15:51:20",
  "notes": null,
  "contact_email": null,
  "contact_phone": null,
  "bouquets": [
    {
      "id": 58,
      "name": "LATIN45-TOP HC"
    },
    "<20 ítem(s) omitido(s)>"
  ],
  "password": "<redacted:str>",
  "host": "<redacted:str>",
  "links": {
    "m3u_ts": "<redacted:str>",
    "m3u_hls": "<redacted:str>",
    "epg": "<redacted:str>"
  }
}
```

