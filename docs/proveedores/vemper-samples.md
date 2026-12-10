# Vemper — muestras del probe de solo lectura (U0)

> Generado por `scripts/vemper-probe.mjs` el 2026-12-10T22:42:05.721Z.
> Host: `api.vemper.games` · método: solo GET · 1 req/s · cuerpos y credenciales enmascarados.

## NV-5 — header de autenticación

**VERIFICADO:** el proveedor acepta `X-API-Key + X-Secret-Key`.

| Variante | Status |
|---|---|
| `X-API-Key + X-Secret-Key` | 200 |

## NV-3 — rate limit

- `GET /balance` → `x-ratelimit-limit: 30`, `x-ratelimit-remaining: 29`, `x-ratelimit-reset: 1`
- `GET /products?page=1&limit=10` → `x-ratelimit-limit: 100`, `x-ratelimit-remaining: 99`, `x-ratelimit-reset: 1`
- `GET /products?search=Mobile%20Legends&page=1&limit=5` → `x-ratelimit-limit: 100`, `x-ratelimit-remaining: 99`, `x-ratelimit-reset: 1`

## Forma de las respuestas

### `GET /balance` → 200

```json
{
  "data": {
    "balance": 0.49
  }
}
```

### `GET /products?page=1&limit=10` → 200

```json
{
  "data": {
    "products": [
      {
        "id": "35bcc92f-fe45-4b8e-b552-605a84e0bf9b",
        "title": "Garena Free Fire Global",
        "description": "Los Diamantes de Free Fire son la moneda premium del popular juego Free Fire, necesarios para adquirir contenido exclusivo como:<br><br>\n\nDiseños de armas 🔫<br…",
        "redeem": "Cómo canjear tus Diamantes de Free Fire<br>\n\n🌐 Ingresa al enlace oficial y selecciona el juego FREE FIRE:<br>\n🔗 https://pagostore.garena.com/<br>\n\n✍️ELIGE la …",
        "vemper_internal_id": "1234",
        "images": {
          "square": "http://res.cloudinary.com/dmhggj0za/image/upload/v1770771770/VemperGames/uploads/VemperGames/uploads/diseos-gift-card-vemper-games-90.png",
          "rectangular": "https://res.cloudinary.com/dmhggj0za/raw/upload/v1784948471/VemperGames/products/VemperGames/products/[REDACTED]-1784948470707",
          "smallSquare": null
        },
        "categories": [
          {
            "id": "91531d32-8134-440f-b3b4-1fd8446b17f5",
            "name": "Gaming"
          }
        ],
        "category": "Gaming",
        "prices": [
          {
            "id": "a5fa0b13-b033-4f90-b114-6cf3c2e14c26",
            "name": "Free Fire 210 + 21 Diamonds",
            "price": 1.9,
            "stock": 1179,
            "currency": "USD"
          },
          {
            "id": "b182d7b1-944f-4120-b375-b5f92059b5d2",
            "name": "Free Fire 530 + 53 Diamonds",
            "price": 4.75,
            "stock": 626,
            "currency": "USD"
          },
          {
            "id": "721de97c-f738-4891-b399-6154e4ed5761",
            "name": "Free Fire 1080 + 108 Diamonds",
            "price": 9.49,
            "stock": 576,
            "currency": "USD"
          },
          "… (5 ítems)"
        ]
      },
      {
        "id": "0299143e-1c38-4fae-bd6c-3b1437956bc4",
        "title": "Playstation Italia",
        "description": "Las tarjetas de efectivo de PlayStation®Store te permiten adquirir contenido digital de manera rápida, segura y práctica. Con ellas puedes comprar:\n\nJuegos desc…",
        "redeem": "Cómo canjear tu tarjeta PlayStation Store\n\n🌐 Abre una cuenta de Sony Entertainment Network o inicia sesión en una ya existente.\n\n🛒 Desde tu PS4™, PS3™, PS Vit…",
        "vemper_internal_id": "1809",
        "images": {
          "square": "http://res.cloudinary.com/dc629i0tc/image/upload/v1764274497/lvbom2cwbor6ehmqgupc.png",
          "rectangular": "https://bamboo-assets.s3.amazonaws.com/app-images/brand-images/1809/logo",
          "smallSquare": "http://res.cloudinary.com/dc629i0tc/image/upload/v1764274500/nchyrxno26lsmatnvmly.png"
        },
        "categories": [
          {
            "id": "91531d32-8134-440f-b3b4-1fd8446b17f5",
            "name": "Gaming"
          }
        ],
        "category": "Gaming",
        "prices": [
          {
            "id": "8f6071a5-9026-4ade-a753-36fe821fbcb3",
            "name": "PSN IT 100 EUR",
            "price": 96.75,
            "stock": 75,
            "currency": "USD"
          },
          {
            "id": "b4ec5db6-0629-4e4c-933e-72d369dbadb3",
            "name": "PSN IT 150 EUR",
            "price": 145.12,
            "stock": 10,
            "currency": "USD"
          },
          {
            "id": "8518e4fe-bb59-47ad-ae02-f4e7cf22802a",
            "name": "PSN IT 250 EUR",
            "price": 227.89,
            "stock": 47,
            "currency": "USD"
          },
          "… (9 ítems)"
        ]
      },
      {
        "id": "6ecf0367-43c3-40e6-86b2-63aa364f8a3e",
        "title": "Nintendo Noruega",
        "description": "<p>\n  Regala diversión a tus amigos, familiares o incluso a ti mismo con una Nintendo eShop Card, el \n  regalo perfecto para los amantes de los videojuegos. Est…",
        "redeem": "<p>Cómo canjear:</p>\n<ol>\n  <li>En tu Nintendo Switch, abre <strong>Nintendo eShop</strong>.</li>\n  <li>Selecciona <strong>Canjear código</strong> o <strong>Agr…",
        "vemper_internal_id": "13057",
        "images": {
          "square": "http://res.cloudinary.com/dc629i0tc/image/upload/v1764423425/slagrqcdbs6lhkjojkpo.png",
          "rectangular": null,
          "smallSquare": "http://res.cloudinary.com/dc629i0tc/image/upload/v1764423429/v9fp7zdcmotf6jcvm828.png"
        },
        "categories": [
          {
            "id": "5071030a-1092-4e9d-983b-81f34ef7f888",
            "name": "Gif Card"
          }
        ],
        "category": "Gif Card",
        "prices": [
          {
            "id": "bcdec309-b0c1-4575-ba7e-3f8aa7ecaded",
            "name": "Nintendo NO 150 NOK",
            "price": 139.05,
            "stock": null,
            "currency": "USD"
          },
          {
            "id": "2209b4ef-39e2-4ac8-8619-4f65b46eb860",
            "name": "Nintendo NO 1000 NOK",
            "price": 936.27,
            "stock": null,
            "currency": "USD"
          },
          {
            "id": "d2692d31-14d1-4a3c-bb32-33ddf1723abe",
            "name": "Nintendo NO 750 NOK",
            "price": 702.2,
            "stock": null,
            "currency": "USD"
          },
          "… (5 ítems)"
        ]
      },
      "… (10 ítems)"
    ],
    "pagination": {
      "total": 264,
      "page": 1,
      "limit": 10,
      "totalPages": 27
    }
  },
  "meta": {
    "total": 264,
    "page": 1,
    "limit": 10,
    "totalPages": 27
  }
}
```

### `GET /categories` → 200

```json
{
  "data": [
    {
      "id": "ec877fe3-b270-48bf-979b-c828629d1769",
      "name": "Direct Top Up",
      "slug": "direct-top-up",
      "state": true,
      "productCount": 10
    },
    {
      "id": "91531d32-8134-440f-b3b4-1fd8446b17f5",
      "name": "Gaming",
      "slug": "gaming",
      "state": true,
      "productCount": 171
    },
    {
      "id": "5071030a-1092-4e9d-983b-81f34ef7f888",
      "name": "Gif Card",
      "slug": "gif-card",
      "state": true,
      "productCount": 95
    },
    "… (4 ítems)"
  ]
}
```

### `GET /products?search=Mobile%20Legends&page=1&limit=5` → 200

```json
{
  "data": {
    "products": [
      {
        "id": "a8ff06dc-a446-44c4-9543-6085239f827e",
        "title": "Mobile Legends (Global)",
        "description": "",
        "redeem": null,
        "vemper_internal_id": null,
        "images": {
          "square": "https://res.cloudinary.com/dmhggj0za/image/upload/v1795097206/VemperGames/products/VemperGames/products/diseos-gift-card-vemper-games-85-1795097206016.png",
          "rectangular": null,
          "smallSquare": "https://res.cloudinary.com/dmhggj0za/image/upload/v1795097209/VemperGames/products/VemperGames/products/diseos-gift-card-vemper-games-85-1795097209271.png"
        },
        "categories": [
          {
            "id": "ec877fe3-b270-48bf-979b-c828629d1769",
            "name": "Direct Top Up"
          }
        ],
        "category": "Direct Top Up",
        "additional_fields_required": {
          "player_id": {
            "type": "text",
            "required": true,
            "label": "Player ID"
          },
          "server_id": {
            "type": "text",
            "required": true,
            "label": "Server ID"
          }
        },
        "prices": [
          {
            "id": "aa24289d-65b7-4455-acd9-96ac9c18960b",
            "name": "234 + 23 Diamonds",
            "price": 3.73,
            "stock": null,
            "currency": "USD"
          },
          {
            "id": "63be3919-14ba-4447-8e55-67414e34d16e",
            "name": "156 + 16 Diamonds",
            "price": 2.5,
            "stock": null,
            "currency": "USD"
          },
          {
            "id": "41180060-0c4b-4089-aad5-be14da805e11",
            "name": "78 + 8 Diamonds",
            "price": 1.25,
            "stock": null,
            "currency": "USD"
          },
          "… (30 ítems)"
        ]
      },
      {
        "id": "f967bb2c-58ec-4145-acbb-55acbd10de52",
        "title": "Mobile Legends Diamantes Global",
        "description": "Mobile Legends es uno de los juegos más utilizados y jugados, ya que se puede jugar fácilmente en cualquier momento desde el móvil.<br><br>\n\nEl juego cuenta con…",
        "redeem": "1.- Inicie el juego Mobile Legends en su dispositivo.<br><br>\n\n2.- Ve a tu página de perfil tocando el ícono de tu avatar en la esquina superior izquierda de la…",
        "vemper_internal_id": "5514",
        "images": {
          "square": "http://res.cloudinary.com/dmhggj0za/image/upload/v1770746561/VemperGames/uploads/VemperGames/uploads/diseos-gift-card-vemper-games-85.png",
          "rectangular": "https://bamboo-assets.s3.amazonaws.com/app-images/brand-images/5514/logo",
          "smallSquare": "http://res.cloudinary.com/dmhggj0za/image/upload/v1770746570/VemperGames/uploads/VemperGames/uploads/personaje-vemper-3-81.jpg"
        },
        "categories": [
          {
            "id": "91531d32-8134-440f-b3b4-1fd8446b17f5",
            "name": "Gaming"
          }
        ],
        "category": "Gaming",
        "prices": [
          {
            "id": "f9baaf56-28b1-4130-940a-1c925b804129",
            "name": "Mobile Legends 565 Diamonds",
            "price": 10.18,
            "stock": 39,
            "currency": "USD"
          },
          {
            "id": "cee225e0-cf46-4e7d-b4a4-762e74eead3e",
            "name": "Mobile Legends 275 Diamonds",
            "price": 5.1,
            "stock": 43,
            "currency": "USD"
          },
          {
            "id": "91bf628b-f413-444b-bb75-881292c8bbde",
            "name": "Mobile Legends 1155 Diamonds",
            "price": 19.79,
            "stock": 45,
            "currency": "USD"
          },
          "… (9 ítems)"
        ]
      },
      {
        "id": "4298330f-68c3-4e0a-89cb-d00aa41235ba",
        "title": "Mobile Legends Diamonds MENA Region",
        "description": "<strong>Mobile Legends</strong> es uno de los juegos móviles más populares del mundo, ideal para jugar en cualquier momento desde tu dispositivo 📱.  \n    Con p…",
        "redeem": "Sigue estos pasos para canjear tus diamantes de Mobile Legends:<br><br>\n\n    1️⃣ Visita:<br>\n    <a href=\"https://mdirect.me/mobile-legends\" target=\"_blank\">htt…",
        "vemper_internal_id": "2519",
        "images": {
          "square": "http://res.cloudinary.com/dc629i0tc/image/upload/v1764610445/jwhkxrdlptsth9hsk2co.png",
          "rectangular": "https://bamboo-assets.s3.amazonaws.com/app-images/brand-images/2519/logo",
          "smallSquare": "http://res.cloudinary.com/dc629i0tc/image/upload/v1764610456/z6ly7wdckfpiwuxehdit.png"
        },
        "categories": [
          {
            "id": "91531d32-8134-440f-b3b4-1fd8446b17f5",
            "name": "Gaming"
          }
        ],
        "category": "Gaming",
        "prices": [
          {
            "id": "0d5c8165-1db3-4959-b5b8-2f6701724e63",
            "name": "Mobile Legends MENA 56 Diamonds",
            "price": 0.98,
            "stock": 72,
            "currency": "USD"
          },
          {
            "id": "83a69a88-bf03-4e5b-a4aa-b1e2b085ce55",
            "name": "Mobile Legends MENA 1167 Diamonds",
            "price": 19.59,
            "stock": 43,
            "currency": "USD"
          },
          {
            "id": "db9975b6-f755-4eb8-9167-1e912d55b6a7",
            "name": "Mobile Legends MENA 571 Diamonds",
            "price": 9.79,
            "stock": 52,
            "currency": "USD"
          },
          "… (8 ítems)"
        ]
      }
    ],
    "pagination": {
      "total": 3,
      "page": 1,
      "limit": 5,
      "totalPages": 1
    }
  },
  "meta": {
    "total": 3,
    "page": 1,
    "limit": 5,
    "totalPages": 1
  }
}
```

## NV restantes

| NV | Estado | Qué falta |
|---|---|---|
| NV-1 | ABIERTA en runtime | id de una orden existente (`--order <id>`) |
| NV-2 | ABIERTA | payload real de create-order (documento del proveedor) |
| NV-4 | ABIERTA | campo por producto (ver `products` arriba si trae `additional_fields_required`) |
| NV-6 | ABIERTA | esquema y header de firma del webhook |
| NV-7 | ABIERTA | payload de `order.completed` / `order.failed` |

