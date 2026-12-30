# Hexz Recargas API v1 — documentación de referencia

> Fuente: documentación oficial copiada por el dev desde el portal de Hexz (2026-12-29/30).

Documentación de la API
Versión v1. Solo se lee con una sesión del portal.

Lenguaje de los ejemplos
Node.js
Python
PHP
cURL
Descargar la documentación (Markdown)
Guardar como PDF
El documento lleva todo, con los ejemplos en Node.js, Python, PHP y cURL, para implementarlo sin abrir el portal.

URL base
https://distribution.hexzrecargas.com/api/v1
Copiar
Integración
Servidor a servidor, JSON de ida y de vuelta. Con tu llave lees el catálogo y el saldo, creas pedidos y consultas su estado sin abrir el portal.

La llave va siempre en tu servidor, nunca en el navegador ni en una app: autoriza a gastar tu saldo. La API no admite CORS, no lee la llave de la URL y solo acepta HTTPS.

Empieza con una llave de pruebas (hxd_test_…): usa saldo simulado, no genera cargos reales y responde igual que una llave real.

GET /health · ¿Hay servicio? (sin llave)
GET /ping · ¿Mi llave sirve?
GET /catalog · Guarda una copia (cada 15 minutos alcanza)
GET /balance · Lo disponible
POST /player/validate · Opcional: comprueba el ID antes de cobrarle a tu cliente
POST /orders · Con Idempotency-Key. Devuelve 201 y el id del pedido
GET /orders/{id} · Hasta completed, partially_completed o failed
GET /orders/{id}/codes · Solo en PIN y gift cards con delivered_count > 0 (los códigos entregados; en las recargas suele ser 0)
Autenticación
Cada llave es hxd_live_<id>_<secreto> (real) o hxd_test_<id>_<secreto> (sandbox). Se muestra una sola vez: guardamos solo una huella, igual que una contraseña.

Las llaves de Sandbox puedes crearlas sin haber cargado saldo, para probar toda la API con tu saldo de pruebas. Las reales piden haber cargado el mínimo (Llaves API te dice cuánto te falta) y la verificación en dos pasos.

Forma simple: Authorization: Bearer hxd_live_…

Forma firmada (recomendada; obligatoria si marcas «solo firmadas»): el secreto no viaja. Cada petición lleva X-Hexz-Key (hxd_live_<id>, sin el secreto), X-Hexz-Timestamp (segundos Unix), X-Hexz-Nonce (de 16 a 64 caracteres A-Z a-z 0-9 _ -, distinto en cada petición) y X-Hexz-Signature: HMAC-SHA256 en hexadecimal, con el secreto, de: timestamp + "\n" + nonce + "\n" + MÉTODO + "\n" + ruta con su consulta (p. ej. /api/v1/orders?limit=10) + "\n" + sha256 en hexadecimal del cuerpo crudo (de un cuerpo vacío si es GET). El secreto son los 43 caracteres del final de tu llave, lo que va después de hxd_live_<id>_; puede llevar _ o -, así que no la cortes en el último _.

Una firma vale 5 minutos y un nonce no se acepta dos veces: una petición capturada no se puede repetir.

Todos los fallos de llave son el mismo 401 invalid_api_key (no se puede usar la API para adivinar llaves). En el portal, en cada llave, ves los últimos rechazos con su motivo.

IPs permitidas: si le pones IPs o rangos (CIDR) a una llave, desde otra IP responde 403 ip_not_allowed con la IP que vimos.

La función hexz() con la firma (todos los ejemplos la usan)
import { createHmac, createHash, randomUUID } from 'node:crypto';

const KEY_ID = 'hxd_live_xxxxxxxxxxxx';   // la parte pública de tu llave
const SECRET = process.env.HEXZ_SECRET;    // los 43 caracteres del final de tu llave

async function hexz(method, path, body, idem) {
  const raw = body ? JSON.stringify(body) : '';
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID().replace(/-/g, '');
  const base = [ts, nonce, method, path, createHash('sha256').update(raw).digest('hex')].join('\n');
  const sig = createHmac('sha256', SECRET).update(base).digest('hex');
  const r = await fetch('https://distribution.hexzrecargas.com' + path, { method, body: raw || undefined, headers: {
    'Content-Type': 'application/json', 'X-Hexz-Key': KEY_ID, 'X-Hexz-Timestamp': ts,
    'X-Hexz-Nonce': nonce, 'X-Hexz-Signature': sig,
    ...(idem ? { 'Idempotency-Key': idem } : {}) } });
  return r.json();
}
Copiar
Permisos
Permiso	Habilita	Si se filtra
catalog:read	GET /catalog, POST /player/validate	Lectura del catálogo y los precios.
balance:read	GET /balance	Lectura del saldo.
orders:read	GET /orders, GET /orders/{id}, GET /webhooks…	Lectura de los pedidos (sin códigos).
orders:write	POST /orders, POST /webhooks/test	Crea pedidos con tu saldo. Es el permiso más delicado.
codes:read	GET /orders/{id}/codes	Muestra los códigos de los pedidos. Desmarcado por defecto.
Límites
Cada respuesta trae X-RateLimit-Limit y X-RateLimit-Remaining. Al pasarte: 429 rate_limited con Retry-After.

Para volumen alto: reutiliza las conexiones (keep-alive), manda los pedidos en paralelo con una Idempotency-Key distinta cada uno y, en vez de preguntar por cada pedido cada segundo, usa los webhooks (order.completed y los demás) para enterarte al momento.

Límite	Alcance
30.000 / minuto	por llave, rutas de lectura
15.000 / minuto	por llave, POST /orders
600 / minuto	por cuenta, POST /player/validate
60.000 / minuto	por IP, antes de comprobar la llave
20 llaves inválidas en 5 min	la IP queda fuera 15 minutos (429 ip_temporarily_blocked)
Errores
Todos los errores tienen la misma forma. Programa contra code, no contra el texto. Guarda request_id: es lo que nos permite encontrar tu petición.

Si recibes 502, 503 o 504 sin este cuerpo JSON (el servidor reiniciándose unos segundos, o la red), o la conexión se corta sin respuesta, el pedido puede no haberse creado: vuelve a mandarlo con la MISMA Idempotency-Key. Si sí se creó, recibes el mismo pedido y no se cobra dos veces. En el portal, Llaves API › Registro de la API, ves cada pedido que llegó y cada error.

Los términos (1.100.0): cuando los cambiamos, el dueño de la cuenta los acepta al entrar al portal y tiene unos días para hacerlo. Si pasan sin aceptarlos, los pedidos reales nuevos (por la API o por una IA conectada) responden 403 terms_not_accepted y no se cobra nada. Lo demás sigue igual: repetir un pedido que ya existe con su misma Idempotency-Key lo devuelve como siempre, y no se frenan las consultas, los pedidos en curso ni lo de pruebas (hxd_test_…). Qué hacer: entra al portal, acepta los términos y vuelve a mandar el pedido; la misma Idempotency-Key sirve. Si tu cuenta tiene un contrato firmado aparte, no te aplica.

alternatives (1.36.1): en el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire, un error de región (wrong_region) o de existencias (out_of_stock o insufficient_stock: desde «en cola hasta que haya» ya no salen en estos productos, que esperan existencias; mira POST /orders) trae además alternatives: lo de la otra región que se puede pedir ahora, cada uno con field (la línea), product_id, name, region, price (tu precio), currency, available_stock e in_stock. Solo sale si la región de la cuenta del jugador no se supo (si se sabe, la otra región no le sirve: vacío). Vacío si no hay; en los demás productos no viene.

HTTP	code	¿Reintentar?
400	invalid_request / invalid_json	No, sin corregir. Un campo desconocido también es 400.
401	invalid_api_key	No
403	insufficient_scope / ip_not_allowed	No
403	minimum_top_up_required	Sí, después de cargar saldo
403	terms_not_accepted	Sí, después de aceptar los términos en el portal
404	not_found / route_not_found	No
409	insufficient_balance / insufficient_stock / out_of_stock	Sí, después de recargar / más tarde
413	payload_too_large	No (máx. 16 KB)
415	unsupported_media_type	No (Content-Type: application/json)
422	idempotency_key_reused	No: usa una llave nueva
429	rate_limited / ip_temporarily_blocked	Sí, tras Retry-After
500	internal_error	Sí, con espera creciente y la MISMA Idempotency-Key
503	maintenance_mode	Sí, más tarde (la misma Idempotency-Key no duplica nada)
409	price_changed	Sí, con el precio nuevo (max_unit_price) y la misma Idempotency-Key
409	nothing_to_accept / nothing_to_cancel	No: no había nada que aceptar o cancelar
Forma
{
  "error": {
    "code": "invalid_request",
    "message": "The request could not be processed as specified.",
    "message_es": "El cuerpo o los parámetros no cumplen el contrato.",
    "request_id": "8f3a1c2e-…",
    "fields": [{ "field": "items[0].quantity", "reason": "max_1" }]
  }
}
Copiar
Rutas
GET
/api/v1/health
sin llave
Comprobación de vida.

Llamada
const r = await fetch('https://distribution.hexzrecargas.com/api/v1/health').then(x => x.json());
console.log(r);
Copiar
Respuesta
{ "status": "ok", "request_id": "…" }
Copiar
GET
/api/v1/ping
cualquiera
Confirma que tu llave sirve.

Llamada
const r = await hexz('GET', '/api/v1/ping');
console.log(r);
Copiar
Respuesta
{ "ok": true, "request_id": "…" }
Copiar
GET
/api/v1/catalog
catalog:read
Tus productos con TU precio del momento. Los importes viajan como texto con 4 decimales exactos (sin redondear): súmalos con una librería decimal, no con parseFloat. family_id es el juego o la plataforma (sus regiones van en region): agrupa por él. region es un código (LATAM, US, BR, NA, GLOBAL, EU, MX, TR, ID, MY, PH, VN, MENA…): un producto sirve solo en cuentas de esa región. Vienen ordenados por juego, en el mismo orden que el portal, pero sin poner primero tus juegos favoritos (Roblox, Free Fire, Blood Strike, Mobile Legends… y después por nombre). section es la sección en la que sale en el portal: recharge (la moneda del juego), evo (cajas, tokens y acceso EVO de Free Fire; desde la 1.30.0, antes en pass), pass (tarjetas, membresías, pases y paquetes), pin o gift_card; lo mismo de dos proveedores sale una sola vez, al mejor precio. target_schema dice qué datos pide cada producto (text o select). logo_url es el logo del juego (o null). Los precios pueden cambiar con el costo: guarda una copia y vuelve a leerla cada pocos minutos; al pedir, se cobra el precio de ese momento. Sin parámetros devuelve todo, como siempre. Opcionales (se pueden juntar): family=<family_id>; region=LATAM; section=recharge, evo, pass, pin o gift_card; q=<texto> (busca en el nombre, el juego y el sku); updated_since=<fecha ISO 8601 o segundos Unix> (solo lo que cambió de datos o de precio después); fields=product_id,name,price (solo esos campos; product_id va siempre); limit=1 a 1000 (por páginas: la respuesta trae pagination con limit, total y next_cursor; pide la siguiente con ?cursor=<next_cursor> y los mismos filtros, hasta que next_cursor sea null). Cada respuesta trae ETag: mándalo en If-None-Match y, si nada cambió, recibes 304 sin cuerpo. Con Accept-Encoding: gzip, lo grande llega comprimido. Si solo vendes unos juegos, pide solo esos (family o region): es más rápido para ti y para nosotros. Existencias (1.35.0): in_stock dice si se puede pedir ahora y ya tiene en cuenta min_quantity (con menos existencias que el mínimo, false); available_stock dice cuántas quedan (null = sin límite) y status es active u out_of_stock. Lo que se vende por existencias (como las cajas y los tokens EVO y el Pase Booyah por existencias de Free Fire) ya no desaparece al agotarse: sigue en la lista con in_stock: false, available_stock: 0 y status: out_of_stock, y vuelve a in_stock: true en cuanto hay. Pedirlo da 409 out_of_stock, salvo en el Pase Booyah por existencias, el Token EVO y la Caja EVO (1.36.1): ahí el pedido se acepta y espera existencias (mira POST /orders). Si prefieres no recibirlo, pide out_of_stock=hide (se quita antes de partir en páginas, así total y next_cursor ya vienen sin eso) o elígelo para siempre en el portal, en Configuración › Productos agotados en tu API; out_of_stock=show manda sobre lo que elegiste. stock_by_region: en el Pase Booyah por existencias, los Tokens EVO y las Cajas EVO de Free Fire de LATAM y US, las existencias de las dos regiones, cada una con su product_id, available_stock e in_stock (null si esa región no está en tu catálogo); en todo lo demás, null. Artículo único (1.36.1): el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire salen UNA vez, con el product_id de siempre (el de LATAM) y el nombre sin región, y sirven a cuentas de SUR y de US. available_stock es la suma de lo que se puede vender ahora en las dos regiones (cada una con su mínimo), in_stock y status dicen active si alguna puede vender y out_of_stock solo si ninguna, max_quantity es el mayor tope de las que pueden y stock_by_region trae las dos (LATAM es SUR, y US). Cada pedido va solo a la región de la cuenta del jugador (mira POST /orders). El product_id de US sigue valiendo como el mismo artículo (pedidos y comprobación del ID), pero ya no sale aparte; con region=US el artículo también sale. Sirve para enseñar en tu tienda el stock de cada región; con region=LATAM igual trae lo de US, y vale en fields. confirmations (1.105.0): solo en los Robux por usuario, los pasos de la 2FA y el texto de una casilla para tu tienda (mira «Robux por usuario: la casilla de la 2FA»); en los demás productos el campo no aparece.

Llamada
const r = await hexz('GET', '/api/v1/catalog');
console.log(r);
Copiar
Respuesta
{
  "items": [{
    "product_id": "2f0e…", "sku": "FF-LATAM-110", "name": "Free Fire 110 Diamantes",
    "family_id": "free-fire", "family_name": "Free Fire", "region": "LATAM", "type": "recharge", "section": "recharge",
    "price": "0.9500", "currency": "USD", "requires_target": true, "target_fields": ["player_id"],
    "target_schema": [{ "key": "player_id", "label": "ID de jugador", "type": "text", "format": "digits", "min_length": 6, "max_length": 14 }],
    "max_quantity": 1, "min_quantity": 1, "accepts_gift_message": false, "in_stock": true, "available_stock": null, "stock_by_region": null, "status": "active",
    "updated_at": "…", "price_updated_at": "…", "logo_url": "https://distribution.hexzrecargas.com/logos/freefire.webp"
  }, {
    "product_id": "9b41…", "name": "Free Fire Caja EVO", "region": "LATAM", "section": "evo", "price": "0.5500", …,
    "max_quantity": 500, "min_quantity": 1, "accepts_gift_message": true, "in_stock": true, "available_stock": 50,
    "stock_by_region": {
      "LATAM": { "product_id": "9b41…", "available_stock": 50, "in_stock": true },
      "US": { "product_id": "c7d2…", "available_stock": 0, "in_stock": false }
    },
    "status": "active", …
  }]
}

GET /api/v1/catalog?out_of_stock=hide
→ 200 { "items": [ … only in_stock: true … ] }

GET /api/v1/catalog?family=free-fire&region=LATAM&fields=product_id,name,price,in_stock&limit=200
→ 200 { "items": [ … ], "pagination": { "limit": 200, "total": 64, "next_cursor": null } }

GET /api/v1/catalog
If-None-Match: W/"3q2+7w…"
→ 304 Not Modified
Copiar
GET
/api/v1/balance
balance:read
available_balance es tu saldo: lo que has cargado y no has gastado. held_balance es lo retenido por pedidos en curso. Si tu cuenta tiene crédito, available_balance baja de 0 cuando se acaba lo cargado y pides a crédito, y lo que recargas paga primero lo que debes; vienen además balance (lo mismo), credit_limit, credit_used (lo que debes) y credit_available (lo que aún puedes pedir en negativo).

Llamada
const r = await hexz('GET', '/api/v1/balance');
console.log(r);
Copiar
Respuesta
{ "available_balance": "470.0000", "held_balance": "30.0000", "total_balance": "500.0000", "currency": "USD" }
Copiar
POST
/api/v1/player/validate
catalog:read
Comprueba el ID antes de cobrarle a tu cliente: el formato y, en los juegos que lo permiten (la mayoría de las recargas directas), que la cuenta exista, con el nombre del jugador en player.name (puede venir null) y la región de la cuenta en player.region cuando se sabe (en Free Fire, SAC, NA, US, BR o EU; en otros juegos, cuando la cuenta es de otra región que la del producto, con expected_regions; null si no se sabe). Siempre contesta 200. Lee status: valid, invalid (reason: invalid_format, player_not_found o wrong_region, que es una cuenta de otra región que la del producto, con player.region y expected_regions) o unverified (reason: not_supported, could_not_check, busy_try_again o checking; ninguno es un «no existe»). Con checking la comprobación sigue en curso: vuelve a llamar con los mismos datos pasados retry_after segundos (lo dice también la cabecera Retry-After); casi siempre está en menos de 30 segundos. No cobra ni reserva nada y un pedido nunca espera a esta comprobación. Lo ya comprobado se recuerda 30 minutos (10 minutos lo que no existe) y no cuenta para tus topes; las comprobaciones nuevas tienen un tope por minuto y otro por día por cuenta (pasados, busy_try_again con retry_after). Si en el portal (Configuración › Cuentas que no existen) eliges no dejar enviar, POST /orders rechaza con 400 (fields[].reason player_not_found o wrong_region) solo lo que ya se comprobó así en los últimos minutos. Lo EVO de Free Fire (1.36.1): el Pase Booyah por existencias, el Token EVO y la Caja EVO son un solo artículo para cuentas de SUR (SAC en player.region) y de US; las cuentas de NA no pueden recibirlos. Con cualquiera de sus product_id, una cuenta de SUR o de US sale valid y una de NA, wrong_region (expected_regions SAC y US). Cuando se sabe la región de la cuenta, la respuesta suma region_product_id (el producto de su región, el que usará el pedido; null si su región no tiene, como NA), region_product_region (LATAM o US), region_in_stock y region_available_stock (si su región tiene existencias ahora y cuántas). No hace falta pedirlo con ese: el pedido va solo a su región. La ficha de la cuenta (1.61.0): en Free Fire, player.level (su nivel) y player.avatar_url (su foto de perfil: una imagen pública de nuestro dominio, que puedes enseñar en tu tienda) cuando se saben; si no, null (nunca se inventan). En los demás juegos, los dos en null. Desde la 1.62.0, también player.clan (el nombre de su clan), con la misma regla. En Free Fire de Latinoamérica, player.region dice SAC (SUR), US o NA solo cuando se sabe de verdad; si no, null. Roblox por usuario (1.78.0): en la recarga de Robux por usuario, player_id es el usuario de Roblox (el @usuario, no el número). Primero se mira el formato, sin preguntar a nadie (se quitan los espacios y una @ delante; de 3 a 20 letras o números y como mucho un _ en medio): si no lo cumple, invalid con invalid_format y fields[].reason roblox_username. Después, que la cuenta exista, con Roblox: valid con player.username (el usuario exacto, el que va en el pedido), player.name (su nombre visible) y player.user_id (el número de la cuenta en Roblox), y player.avatar_url null; o invalid con player_not_found. Estas comprobaciones no gastan tu tope por día: solo tienen uno de 300 usuarios nuevos por minuto por cuenta (lo ya comprobado no cuenta). Si Roblox nos frena un momento, unverified con busy_try_again y retry_after. Al crear el pedido, el usuario se limpia igual (sin espacios ni la @ delante). En el sandbox: …0001 no existe; …0002, could_not_check; …0003, checking y a los 5 segundos valid; …0004 en Free Fire, wrong_region; cualquier otro, valid con «Sandbox Player» (en Free Fire con player.level 50 y player.avatar_url null). En Roblox por usuario, primero el formato y después lo mismo según cómo termina el usuario, con player.username y player.user_id null. 600 por minuto por cuenta.

Llamada
const cuerpo = {
  "product_id": "ID_DEL_PRODUCTO",
  "target_payload": {
    "player_id": "123456789"
  }
};
const r = await hexz('POST', '/api/v1/player/validate', cuerpo);
console.log(r);
Copiar
Respuesta
POST { "product_id": "2f0e…", "target_payload": { "player_id": "123456789" } }
→ { "success": true, "status": "valid", "product_id": "2f0e…", "player": { "name": "NombreDelJugador", "region": "SAC" } }
→ { "success": true, "status": "invalid", "reason": "player_not_found", "product_id": "2f0e…" }
→ { "success": true, "status": "invalid", "reason": "wrong_region", "product_id": "2f0e…", "player": { "name": "NombreDelJugador", "region": "BR" }, "expected_regions": ["SAC", "NA", "US"] }
→ { "success": true, "status": "unverified", "reason": "checking", "product_id": "2f0e…", "retry_after": 3 }   (Retry-After: 3)

POST { "product_id": "9b41…", "target_payload": { "player_id": "818293307" } }
→ { "success": true, "status": "valid", "product_id": "9b41…", "player": { "name": "NombreDelJugador", "region": "US" },
    "region_product_id": "c7d2…", "region_product_region": "US", "region_in_stock": true, "region_available_stock": 3600 }
→ { "success": true, "status": "invalid", "reason": "wrong_region", "product_id": "9b41…", "player": { "name": "NombreDelJugador", "region": "NA" }, "expected_regions": ["SAC", "US"],
    "region_product_id": null, "region_product_region": null, "region_in_stock": null, "region_available_stock": null }
Copiar
POST
/api/v1/orders
orders:write
Crea el pedido y retiene el saldo en una sola transacción. Idempotency-Key obligatoria (8 a 255 caracteres A-Z a-z 0-9 _ -): repetirla devuelve el mismo pedido (201) sin cobrar dos veces; con una compra distinta, 422 idempotency_key_reused. No hay campo de precio: lo pone el servidor, salvo max_unit_price (1.90.0), opcional en cada línea: el precio por unidad más alto que aceptas (hasta 4 decimales, como texto o número; normalmente, el que le mostraste a tu cliente). Si el precio de ahora pasa de él (1 centavo o más en la línea), contesta 409 price_changed sin crear nada, con fields[] { field: items[i].max_unit_price, reason: price_changed, product_id, quantity, seen_unit_price, unit_price, difference, total_difference }: dile a tu cliente el precio nuevo y, si lo acepta, repite con la misma Idempotency-Key y el max_unit_price nuevo. Si bajó, se crea al precio de ahora sin preguntar. Repetir la Idempotency-Key de un pedido ya creado devuelve ese pedido, nunca el 409. Un campo desconocido rechaza la petición entera. De 1 a 20 líneas; las recargas directas van de a una unidad, salvo las que tienen max_quantity mayor que 1 (cajas y tokens EVO de Free Fire): entre min_quantity y max_quantity y, salvo en lo que espera existencias (abajo), nunca más que available_stock. En lo demás no hay cola de existencias: sin existencias no se pide (lo agotado da 409 out_of_stock, con fields[].reason out_of_stock en items[i].product_id; pedir más de lo que queda, 400 insufficient_stock); si se agotan mientras se entrega, se entrega lo que hubo y lo demás vuelve a tu saldo (order.partially_completed), y si no había nada, vuelve todo (order.failed, out_of_stock). En cola hasta que haya (1.36.1): en el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire ya no hay out_of_stock ni insufficient_stock. Si la región de la cuenta del jugador no tiene existencias para esa cantidad, el pedido se acepta igual (201, con el saldo retenido) y espera: status processing y waiting_for_stock: true en el pedido y en la línea. Sale solo, en una o varias tandas, en cuanto esa región tiene; lo mismo si el proveedor se queda sin existencias al entregarlo: nada vuelve a tu saldo por falta de existencias. No lo repitas: ya está pedido. Siguen valiendo min_quantity y max_quantity, y una cuenta de NA (u otra región) sigue dando wrong_region (no espera). Cajas y tokens EVO (1.36.1): si se entregan en parte, lo que falta NO vuelve a tu saldo: sigue retenido y sale solo, en una o varias tandas, en cuanto hay existencias en esa región (el pedido sigue en processing y la línea dice delivered_quantity, remaining_quantity y waiting_for_stock). No lo repitas: lo que falta ya está pedido. Cajas EVO (1.36.0): un pedido a la vez por ID de jugador. Una línea de cajas a un ID que todavía tiene otra de cajas sin terminar queda en cola: status reserved con queued: true, queued_since y queue_position (1 = la siguiente), y el pedido con queued: true. Sale sola, en orden de llegada, en cuanto termina lo anterior a ese ID (entregado o no); su saldo sigue retenido y, si al final no se entrega, vuelve como siempre. Mientras espera no cuenta como demora. No la repitas: ya está en cola. on_failure (opcional): qué hacer si el proveedor no lo entrega. Si lo rechaza, con «refund» y con «retry» se prueba al momento otra fuente del mismo producto (si la hay) y, si tampoco, vuelve a tu saldo enseguida (order.failed): un rechazo ya no se vuelve a comprar más tarde. Si no se puede comprar por falta de saldo del lado de Hexz (1.83.0), con «refund» y con «retry» la línea queda en cola con el saldo retenido (waiting_for_supply: true) y se compra sola, en orden de llegada, en cuanto se pueda; mientras espera puedes cancelarla con POST /orders/{id}/cancel y lo retenido vuelve a tu saldo al momento. Sin él, vale lo que elegiste en el portal (Configuración); de fábrica, «retry» para la API. El pedido lo dice en on_failure. Región de lo EVO (1.36.1): el Pase Booyah por existencias, el Token EVO y la Caja EVO de Free Fire son un solo artículo (pídelo con su product_id; el de US también vale) y cada línea va sola a la región de la cuenta del jugador: SUR para cuentas de SAC y US para cuentas de US. Si la región de la cuenta ya se sabe, va a esa; si no, se comprueba el ID en ese momento (unos segundos como mucho). Si aun así no se sabe, va a la región que tiene existencias para esa cantidad (SUR si las dos o ninguna) y, si allí la rechazan por la región, se prueba una vez en la otra, con el mismo precio y sin cobrar dos veces. Si espera existencias allí y la otra región tiene, pasa a la otra (también una sola vez; si allí la rechazan por la región, vuelve a la primera y espera en ella). Una cuenta de NA (u otra región) da 400 con fields[].reason wrong_region. Se cobra el precio del artículo (el mismo en las dos regiones) y la línea usa las existencias de su región (si no alcanzan, espera: arriba). La línea dice product_id (el producto de su región), stock_region (SUR o US) y requested_product_id (el que pediste); la misma Idempotency-Key devuelve el mismo pedido, con cualquiera de los dos product_id. Cajas EVO de 100 en 100 (1.37.0): la Caja EVO va de 1 a 500 por línea (max_quantity). Al jugador salen de 100 en 100: primero 100 y, cuando quedaron entregadas, las 100 siguientes, y así hasta completar la cantidad. La línea trae batch_size: 100 y el pedido sigue en processing con delivered_quantity (las que llegaron) y remaining_quantity (las que faltan), sin waiting_for_stock mientras su región tenga existencias. Cada tanda se cobra al llegar y, al final, se cobra el total exacto. Si una tanda llega en parte o su región se queda sin existencias, lo que falta espera existencias como arriba. Lo nuevo de cajas al mismo ID espera detrás de la línea entera (queued). No la repitas: lo que falta ya está pedido. Con una llave de pruebas (hxd_test_) la caja de más de 100 se entrega de una vez (batch_size null): las tandas solo pasan en lo real, así que prepara tu integración para ver delivered_quantity subir de 100 en 100. Robux por usuario (1.105.0): two_step_confirmed (true o false) es opcional en cada línea y nunca rechaza un pedido; mira «Robux por usuario: la casilla de la 2FA».

Llamada
const cuerpo = {
  "items": [
    {
      "catalog_item_id": "ID_DEL_PRODUCTO",
      "quantity": 1,
      "target_payload": {
        "player_id": "123456789"
      }
    }
  ],
  "note": "cliente 42"
};
const r = await hexz('POST', '/api/v1/orders', cuerpo, 'pedido-cliente-42-a');
console.log(r);
Copiar
Respuesta
POST /api/v1/orders
Idempotency-Key: pedido-cliente-42-a
{
  "items": [
    { "catalog_item_id": "2f0e…", "quantity": 1, "target_payload": { "player_id": "123456789" } },
    { "catalog_item_id": "8c1a…", "quantity": 3 }
  ],
  "note": "cliente 42"
}
→ 201 { "order": { "id": "…", "reference_code": "HXD-20261111-1A2B3C4D", "status": "confirmed", "total_amount": "13.4500", … } }
Copiar
GET
/api/v1/orders
orders:read
Del más nuevo al más viejo. ?limit=1-50, ?status=completed,failed…, ?cursor=<next_cursor> (opaco: devuélvelo tal cual; uno tocado da 400).

Llamada
const r = await hexz('GET', '/api/v1/orders?limit=10');
console.log(r);
Copiar
Respuesta
{ "orders": [ … ], "pagination": { "limit": 20, "next_cursor": "eyJj…" } }
Copiar
GET
/api/v1/orders/{id}
orders:read
El pedido con sus líneas (acepta el id o el reference_code). Es la fuente de verdad. Cada línea trae status, delivered_count, refund, failure { code, action, message, message_es } y player_name: el nombre de la cuenta del jugador si se sabe (si comprobaste el ID con /player/validate, al momento; si no, unos segundos después), o null. delivered_count cuenta los códigos entregados (PIN y gift cards): en las recargas suele ser 0 aunque hayan llegado, así que no sirve para saber si una recarga llegó; lo que llegó lo dicen status, delivered_quantity, partial_delivery (si llegó solo una parte) y refund (lo que volvió a tu saldo). Desde la 1.61.0, en Free Fire, también player_region (SUR, US, NA…), player_level y player_avatar_url de esa cuenta si se supieron al comprobar el ID (si no, null). Desde la 1.36.1 cada línea trae también delivered_quantity (cuántas llegaron), remaining_quantity (cuántas faltan mientras sigue en curso) y waiting_for_stock (lo que falta espera existencias, también sin nada entregado todavía: sale solo en cuanto haya); el pedido, waiting_for_stock. stock_region (1.36.1) dice de qué existencias sale la línea en lo que se vende por existencias de cada región (las Cajas y los Tokens EVO y el Pase Booyah de Free Fire): SUR (las de LATAM, la llave LATAM de stock_by_region) o US; en lo demás, null. product_name no cambia. requested_product_id (1.36.1) es el producto que pediste: el mismo product_id, salvo en el Pase Booyah por existencias, el Token EVO y la Caja EVO, donde product_id es el producto de la región de la cuenta del jugador (el de SUR o el de US). batch_size (1.37.0): 100 en las Cajas EVO de más de 100, que salen de 100 en 100 (cada tanda cuando la anterior quedó entregada; delivered_quantity sube con cada una); null en lo demás.

Llamada
const r = await hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D');
console.log(r);
Copiar
Respuesta
{ "order": { …, "items": [{ …, "product_name": "Free Fire Caja EVO", "region": "LATAM", "quantity": 4, "stock_region": "SUR", … }] } }
Copiar
GET
/api/v1/orders/{id}/codes
codes:read
Los códigos de los PIN y gift cards entregados. Cada lectura queda registrada.

Llamada
const r = await hexz('GET', '/api/v1/orders/HXD-20261111-1A2B3C4D/codes');
console.log(r);
Copiar
Respuesta
{ "order": { "order_id": "…", "items": [{ "id": "…", "codes": ["XXXX-XXXX-XXXX"] }] } }
Copiar
POST
/api/v1/orders/{id}/retry
orders:write
Vuelve a intentar ya lo que espera al jugador (action_required con reason mailbox_full: el buzón del juego lleno). Sin cuerpo (o {}). Aunque no lo llames, se vuelve a intentar solo cada vez que suben las existencias de su región: esto es para cuando tu cliente ya borró correos. Contesta 202 con el pedido, retried_lines (cuántas líneas) y waiting_for_stock (true si su región no tiene existencias ahora: sale en cuanto haya). 409 nothing_to_retry (nada espera al jugador) o retry_in_progress (ya está saliendo); 429 retry_too_soon con Retry-After (una vez por minuto).

Llamada
const cuerpo = {};
const r = await hexz('POST', '/api/v1/orders/HXD-20261111-1A2B3C4D/retry', cuerpo);
console.log(r);
Copiar
Respuesta
202 { "order": { …, "status": "processing", "action_required": { "reason": "mailbox_full", "retry_pending": true, … } }, "retried_lines": 1, "waiting_for_stock": false }
Copiar
POST
/api/v1/orders/{id}/confirm-mail
orders:write
Confirma que el jugador ya vació el correo del juego (1.110.3). Solo hace falta cuando action_required trae confirmation_required: true: el pedido está en pausa y nunca sigue solo. Primero pídele al jugador que reclame los regalos de su correo y lo deje con sitio; después manda { "mail_claimed": true }. Si confirmas con el correo todavía lleno, los regalos que faltan se pierden: pregúntaselo siempre a una persona, nunca lo mandes de forma automática. Contesta 202 con el pedido, confirmed_lines (cuántas líneas siguen) y still_full_lines (cuántas siguen con el correo lleno). 409 nothing_to_confirm (no espera nada); 429 confirm_too_soon (una vez por minuto) y 503 confirm_unavailable, los dos con Retry-After: mira el pedido antes de repetirlo.

Llamada
const cuerpo = {
  "mail_claimed": true
};
const r = await hexz('POST', '/api/v1/orders/HXD-20261111-1A2B3C4D/confirm-mail', cuerpo);
console.log(r);
Copiar
Respuesta
202 { "order": { …, "status": "processing", "action_required": null }, "confirmed_lines": 1, "still_full_lines": 0 }
Copiar
POST
/api/v1/orders/{id}/cancel
orders:write
Cancela lo del pedido que todavía espera en cola y devuelve lo retenido a tu saldo al momento (1.83.0). Se puede cancelar una línea con cancellable: true: la que espera porque ahora no se puede comprar (waiting_for_supply), la caja EVO que espera su turno en su ID (queued) y lo que espera existencias sin nada entregado (waiting_for_stock con delivered_quantity 0). Lo que ya salió hacia la entrega no se cancela. Sin cuerpo (o {}) cancela todas las que se pueden; con line_ids (hasta 50), solo esas. Acepta el id o el reference_code. Contesta 200 con el pedido, cancelled_lines (los ids), refunded_amount y currency; cada línea cancelada queda cancelled y, si no queda nada más, el pedido también (order.cancelled). 404 not_found (el pedido o una línea que no es suyo); 409 nothing_to_cancel (nada espera en cola) o in_flight (se está comprando ahora mismo: vuelve a intentarlo en un minuto y, si no se pudo comprar, ya estará otra vez en cola).

Llamada
const cuerpo = {};
const r = await hexz('POST', '/api/v1/orders/HXD-20261111-1A2B3C4D/cancel', cuerpo);
console.log(r);
Copiar
Respuesta
200 { "order": { …, "status": "cancelled", "refund": { "amount": "1.4700", "scope": "full" }, … }, "cancelled_lines": ["…"], "refunded_amount": "1.4700", "currency": "USD" }
Copiar
POST
/api/v1/orders/{id}/accept-price
orders:write
Acepta el precio nuevo de lo que subió de precio mientras esperaba (1.90.0): las líneas con price_confirmation.status pending (el pedido trae price_confirmation_required: true). Se retiene de tu saldo la diferencia y la línea sale. Antes se vuelve a mirar el precio: si bajó, se cobra el menor; si volvió a subir, contesta 409 price_changed con las cifras nuevas en fields[] (field: line, line_id, previous_unit_price, asked_unit_price, new_unit_price, total_difference y expires_at) y la pregunta se renueva con ellas. Sin cuerpo (o {}) acepta todas las que esperan; con line_ids (hasta 50), solo esas. Todo o nada. Acepta el id o el reference_code. Contesta 200 con el pedido, accepted_lines (los ids), charged_amount (lo que se retuvo ahora) y currency. 404 not_found (el pedido o una línea que no es suyo); 409 nothing_to_accept (nada espera un precio nuevo), insufficient_balance (fields[] con needed y available) o price_changed. Si no lo quieres, POST /orders/{id}/cancel cancela esas líneas y lo retenido vuelve a tu saldo al momento; si nadie elige antes de price_confirmation.expires_at, se cancelan solas.

Llamada
const cuerpo = {};
const r = await hexz('POST', '/api/v1/orders/HXD-20261219-1A2B3C4D/accept-price', cuerpo);
console.log(r);
Copiar
Respuesta
POST /api/v1/orders/HXD-20261219-1A2B3C4D/accept-price
{}
→ 200 { "order": { …, "price_confirmation_required": false }, "accepted_lines": ["…"], "charged_amount": "0.0500", "currency": "USD" }
→ 409 { "error": { "code": "price_changed", …, "fields": [{ "field": "line", "line_id": "…", "reason": "price_changed", "previous_unit_price": "1.0000", "asked_unit_price": "1.0500", "new_unit_price": "1.0800", "total_difference": "0.0800", "expires_at": "…" }] } }
Copiar
GET
/api/v1/webhooks
orders:read
Tu webhook (sin el secreto). Se crea y se cambia en el portal, no con la API.

Llamada
const r = await hexz('GET', '/api/v1/webhooks');
console.log(r);
Copiar
Respuesta
{ "webhook": { "exists": true, "url": "https://…", "events": ["order.completed"], "status": "active" } }
Copiar
GET
/api/v1/webhooks/deliveries
orders:read
Historial de envíos: estado, intentos, último HTTP. ?limit, ?status=pending|delivered|exhausted|cancelled

Llamada
const r = await hexz('GET', '/api/v1/webhooks/deliveries?limit=10');
console.log(r);
Copiar
Respuesta
{ "deliveries": [ … ] }
Copiar
GET
/api/v1/webhooks/deliveries/{id}
orders:read
Un envío con su payload: el JSON tal cual salió (el mismo cuerpo que se firmó). Se guardan 60 días.

Llamada
const r = await hexz('GET', '/api/v1/webhooks/deliveries/ID_DEL_ENVIO');
console.log(r);
Copiar
Respuesta
{ "delivery": { "id": "…", "event": "order.completed", "payload": { … } } }
Copiar
POST
/api/v1/webhooks/test
orders:write
Encola un webhook.test (5 por hora).

Llamada
const cuerpo = {};
const r = await hexz('POST', '/api/v1/webhooks/test', cuerpo);
console.log(r);
Copiar
Respuesta
202 { "delivery": { "id": "…", "status": "pending" } }
Copiar
Robux por usuario: la casilla de la 2FA
Es opcional y no cambia nada de tu integración (1.105.0): si no mandas nada, tus pedidos entran, se cobran y se entregan igual que siempre, con las mismas respuestas. Un pedido nunca se rechaza ni se retrasa por esto.

Por qué existe: para recibir Robux por usuario, la cuenta de Roblox tiene que tener activa la 2FA (verificación en 2 pasos) antes del pedido; si no la tiene, la entrega puede fallar. En el portal lo avisamos y pedimos una casilla. Si quieres, pon la misma en tu web para que tu cliente la active antes de comprar.

confirmations, en GET /catalog: solo los productos de Robux por usuario traen este campo (los PIN y las gift cards de Roblox, no). Es una lista con key (two_step_confirmed), required (false: en la API es opcional) y los textos listos para tu tienda, title, steps y label, en español, inglés y portugués (mira el ejemplo). También se puede pedir en fields.

two_step_confirmed, en POST /orders: un booleano opcional en cada línea. Con true guardamos que tu cliente lo confirmó; con false o sin el campo, que no. No cambia el precio, la respuesta ni la Idempotency-Key (repetir la misma devuelve el mismo pedido, con el campo o sin él). En los demás productos se ignora.

Con una IA (MCP): get_product trae confirmations y create_order admite el mismo two_step_confirmed opcional.

Lo que trae el producto
{
  "product_id": "5a7c…", "name": "Roblox 1000 Robux", …,
  "confirmations": [{
    "key": "two_step_confirmed",
    "required": false,
    "title": { "es": "Obligatorio: ACTIVA LA 2FA (verificación en 2 pasos)", "en": "Required: TURN ON 2FA (2-step verification)", "pt": "…" },
    "steps": { "es": ["Acepta la transferencia en Roblox. …", "En Roblox: Configuración → Seguridad → Verificación en 2 pasos.", …], "en": […], "pt": […] },
    "label": { "es": "La cuenta de Roblox que recibe ya tiene activa la 2FA", "en": "The receiving Roblox account already has 2FA turned on", "pt": "…" }
  }]
}
Copiar
La casilla en tu web y el campo en tu servidor (ejemplo en JavaScript)
// En la página de tu tienda: product es el producto de GET /catalog; lang es es, en o pt.
function confirmationBoxes(product, lang) {
  return (product.confirmations || []).map(c => {
    const box = document.createElement('fieldset');
    const title = document.createElement('legend');
    title.textContent = c.title[lang];
    const steps = document.createElement('ul');
    for (const text of c.steps[lang]) {
      const li = document.createElement('li');
      li.textContent = text;
      steps.append(li);
    }
    const label = document.createElement('label'), check = document.createElement('input');
    check.type = 'checkbox';
    check.name = c.key;
    check.required = true; // En tu tienda decides tú si es obligatoria.
    label.append(check, ' ' + c.label[lang]);
    box.append(title, steps, label);
    return box;
  });
}

// En tu servidor, al crear el pedido: checked es si la marcó. Con false el pedido entra igual.
const line = { catalog_item_id: product.product_id, quantity: 1, target_payload: { player_id: username } };
if (product.confirmations) line.two_step_confirmed = checked;
const r = await hexz('POST', '/api/v1/orders', { items: [line] }, idempotencyKey);
Copiar
Regalos de Free Fire
Personajes, emotes, ropa, mochilas, mascotas, tokens y fragmentos de Free Fire que llegan como regalo al correo del juego. En GET /catalog salen dentro de Free Fire (family_id: free-fire), con section: gifts y region: LATAM, después de los demás productos del juego. Con section=gifts recibes solo estos.

Cada uno trae gift_category, su grupo; los demás productos no llevan ese campo. Es un solo product_id para las cuentas de SUR (LATAM) y de US: stock_by_region dice cuántos hay para cada una y el pedido usa las de la región del jugador.

Se piden como una recarga, con el ID del jugador en target_payload. max_quantity es 1, salvo en los tokens y los fragmentos (hasta 500 por línea). Con accepts_gift_message: true puedes mandar gift_message.

Solo valen para cuentas de SUR y de US: con una de otra región, el pedido responde 400 con wrong_region. Sin existencias para esa región responde out_of_stock, o insufficient_stock si quedan menos de las pedidas, y no se cobra nada: estos productos no esperan existencias. Si se agotan después de crear el pedido, la línea queda en failed y el saldo vuelve completo.

Si el jugador ya tiene el artículo, el juego le da unos tokens a cambio. Avísaselo a tu cliente antes de vender.

catalog.stock_out y catalog.stock_back avisan de cada uno. Si cambian más de 40 a la vez no sale ninguno suelto: para tener las existencias al día, lee GET /catalog?section=gifts cada pocos minutos.

gift_category	Qué lleva
characters	Personajes
emotes	Emotes
outfits	Ropa y accesorios para vestir
accessories	Mochilas, mascotas y otros aspectos
tokens	Tokens y fragmentos
others	Lo demás
Un regalo en GET /catalog
{
  "product_id": "7c1d…", "sku": "HX-…", "name": "Personaje Alok",
  "family_id": "free-fire", "family_name": "Free Fire", "region": "LATAM",
  "section": "gifts", "gift_category": "characters",
  "price": "0.7040", "currency": "USD", "max_quantity": 1, "min_quantity": 1,
  "requires_target": true, "target_fields": ["player_id"], "accepts_gift_message": true,
  "in_stock": true, "available_stock": 240, "status": "active",
  "stock_by_region": {
    "LATAM": { "product_id": "7c1d…", "available_stock": 140, "in_stock": true },
    "US": { "product_id": "7c1d…", "available_stock": 100, "in_stock": true }
  }
}
Copiar
Estados
Líneas: reserved → processing → completed | failed | refunded | cancelled. failed nunca se cobró (la retención se libera). refunded sí se entregó y se cobró, y después se devolvió aparte. Si el equipo de Hexz cierra o reembolsa una línea, refund.note trae lo que te dijo (o null) y failure.code el motivo.

Cajas EVO en cola (1.36.0): una línea con queued: true espera su turno en su ID (un pedido de cajas a la vez por ID de jugador). Sigue en reserved (el pedido, en confirmed o processing, con queued: true); queued_since dice desde cuándo y queue_position su puesto (1 = la siguiente). Sale sola y pasa a processing; si no se entrega, el saldo vuelve como siempre.

Cajas y tokens EVO entregados en parte (1.36.1): si llegan menos de las pedidas, se cobran solo las que llegaron y lo que falta NO vuelve a tu saldo: sigue retenido y sale solo, en una o varias tandas, en cuanto hay existencias en esa región. Mientras tanto la línea y el pedido siguen en processing; la línea trae delivered_quantity (las que llegaron), remaining_quantity (las que faltan) y waiting_for_stock: true mientras espera (el pedido también, waiting_for_stock: true). No cuenta como demora. Las cajas siguen yendo de una en una por ID: lo nuevo a ese ID espera detrás (queued). Al llegar todas, completed (order.completed) y se cobra el total. Si el equipo de Hexz cierra lo que falta, vuelve exactamente lo retenido y el pedido termina en partially_completed, con refund.note. En cola hasta que haya (1.36.1): lo mismo con el Pase Booyah por existencias y con lo que no tenía existencias al pedirlo o cuando el proveedor se quedó sin ellas: espera con delivered_quantity 0 y waiting_for_stock: true, sin volver a tu saldo, y sale solo en cuanto hay. Si el equipo de Hexz cierra una línea que espera sin nada entregado, vuelve todo y la línea queda failed.

failure.code: invalid_player (fix_and_retry), not_eligible (do_not_retry), player_level_too_low (do_not_retry: la cuenta no tiene el nivel mínimo para recibir regalos; failure trae player_level y required_level), already_active (do_not_retry: la cuenta ya tiene ese artículo activo o en camino, por ejemplo el Pase Booyah; el saldo vuelve solo), quantity_not_supported (fix_and_retry), price_changed (fix_and_retry), out_of_stock (retry_later), provider_unavailable (retry_later), provider_rejected (retry_later), cancelled (do_not_retry), unknown (contact_support). Trata un código que no conozcas como unknown. En order.failed y order.partially_completed, cada línea no entregada de order.lines trae su failure.

El buzón del juego lleno (1.49.0): si el jugador tiene el buzón de Free Fire lleno, en las cajas, los tokens y el Pase Booyah por existencias nada se pierde ni vuelve a tu saldo: lo entregado se cobra, lo que falta sigue retenido y la línea y el pedido traen action_required { reason: "mailbox_full", delivered_quantity, requested_quantity, remaining_quantity, message, message_es, since, retrying, retry_pending, retries, last_retry_at, retry_available_at }, con waiting_for_stock: false. Pídele al jugador que entre a Free Fire, reclame los regalos y borre correos. Se vuelve a intentar solo cada vez que suben las existencias de su región (nunca por reloj) o ya con POST /orders/{id}/retry (el botón «Reintentar ahora» del portal). En lo demás, el buzón lleno cierra la línea con failure.code mailbox_full (fix_and_retry) y lo retenido vuelve a tu saldo.

El correo del juego lleno, cuando hay que confirmarlo (1.110.3): a veces la entrega se para hasta que alguien confirma que el jugador ya vació su correo. Es el mismo action_required con reason mailbox_full y dos campos más: confirmation_required: true y confirm { method, path, body }. La línea sigue en processing, con lo que falta retenido, y no cuenta como demora. En ese caso POST /orders/{id}/retry no hace nada (409 confirmation_required): usa POST /orders/{id}/confirm-mail, o «Ya vació el correo» en el portal, cuando el jugador lo haya vaciado de verdad. Si tu integración no conoce estos campos, no cambia nada: puedes confirmarlo en el portal. Además, desde esta versión batch_size puede traer un número distinto de 100: usa siempre el que diga la línea.

Por qué sigue en curso (1.49.0): todo pedido y toda línea en curso traen status_reason { code, message, message_es } (null cuando terminó). code: action_required (lo tiene que arreglar el jugador: mira action_required), in_review (lo revisa el equipo de Hexz), delivery_delayed (la entrega tarda más de lo normal), retry_scheduled (el primer intento no se entregó y se vuelve a intentar solo), waiting_for_stock, queued, next_batch (cajas de 100 en 100), retrying, delivering o pending. Trata un code que no conozcas como delivering.

En cola cuando ahora no se puede comprar (1.83.0): si lo que pediste no se puede comprar en este momento por falta de saldo del lado de Hexz, la línea no se rechaza: queda en cola con el saldo retenido (status processing, waiting_for_supply: true y waiting_for_supply_since en la línea; waiting_for_supply en el pedido; status_reason.code queued) y se compra sola, en orden de llegada, en cuanto se pueda. No la repitas: ya está pedida. No cuenta como demora (no llega order.delayed). Mientras espera, cancellable: true en la línea y en el pedido: POST /orders/{id}/cancel (o «Cancelar y devolver el saldo» en el portal, o la herramienta cancel_order del MCP) la cancela y lo retenido vuelve a tu saldo al momento (order.cancelled si no queda nada más). Vale igual para los pedidos de la API con on_failure «refund» o «retry».

Robux por usuario entregados en parte (1.66.0): cuando nos consta que en una recarga de Robux por usuario llegó solo una parte de lo pedido (por ejemplo, 500 de 1000 Robux; lo confirma el proveedor o el equipo de Hexz), la línea no sale como entregada entera. Si se sabe cuánto no se cobró, esa parte vuelve a tu saldo: la línea queda completed con refund.amount (lo que volvió) y el pedido, partially_completed. Si todavía no se sabe, no se cobra entera: la línea sigue en processing, con status_reason in_review, mientras el equipo de Hexz la revisa, y te avisamos al cerrarla. Si se supo después de entregarla, el equipo de Hexz también puede cerrar en parte un pedido ya entregado: lo que no llegó vuelve a tu saldo y el pedido pasa a partially_completed. La línea trae partial_delivery { delivered, requested, unit } (por ejemplo { "delivered": 500, "requested": 1000, "unit": "Robux" }) cuando se sabe cuánto llegó; si no, null. No la repitas mientras está en revisión.

Precio al de ahora (1.77.0): si el proveedor de una línea no pudo comprarla y sale por otro, puede salir con el precio de ahora de tu catálogo. Si sube, la diferencia se retiene de tu saldo (si no te alcanza, se queda con lo que pagaste); si baja, la diferencia vuelve a tu saldo. La línea trae price_update { previous_unit_price, unit_price, note, note_es } (null si el precio no cambió), con su unit_price y su total ya al día, y el total del pedido cambia; los avisos del pedido (order.completed, order.failed…) lo traen en order.lines. El movimiento de saldo lleva la misma nota.

Precio al día en lo que espera (1.90.0): si una línea espera (en cola porque ahora no se puede comprar, durante una pausa de compras, esperando existencias o reintentando) y, al salir, su precio de tu catálogo subió 1 centavo o más, no sale con el precio de antes. En los pedidos de la API y el MCP, de fábrica se cancela al momento y lo retenido vuelve a tu saldo: order.failed con failure.code price_changed (fix_and_retry) y los dos precios en failure (previous_unit_price y new_unit_price). En el portal, en Configuración, puedes elegir en cambio que espere a que lo aceptes (como los pedidos del portal, que siempre esperan): la línea sigue en curso con price_confirmation.status pending y status_reason.code price_confirmation; acéptala con POST /orders/{id}/accept-price o cancélala con POST /orders/{id}/cancel. Si nadie elige antes de price_confirmation.expires_at (24 horas de fábrica), se cancela sola y el saldo vuelve. También puedes aceptar solas las subidas de hasta un %, y una línea con max_unit_price se acepta sola si el precio nuevo no pasa de él (en los dos casos, solo si tu saldo alcanza para la diferencia). Si el precio baja, sale al de ahora y la diferencia vuelve a tu saldo (price_update). Lo que ya salió hacia la entrega no se frena.

Para reintentar un pedido fallido, crea uno NUEVO con una Idempotency-Key NUEVA. Mientras un pedido está en proceso, no lo vuelvas a crear.

origin: panel (desde el portal), api, mcp (una IA conectada) o manual (lo entregó el equipo de Hexz a mano y lo registró en tu cuenta, ya entregado; por ejemplo, un pedido de tu API que no llegó).

Tiempos de entrega: cada línea trae delivered_at (cuándo se entregó) y delivery_seconds (cuánto tardó desde que se creó el pedido); el pedido, completed_at (cuándo terminó del todo) y delivery_seconds (de crearlo a la última línea entregada). Son null mientras no se haya entregado nada.

Nota del regalo: en POST /orders, una línea de un producto con accepts_gift_message: true (en GET /catalog; hoy, el pase Booyah, los tokens y las cajas EVO de Free Fire) admite gift_message, la nota que ve el jugador con el regalo: hasta 120 caracteres, con letras, números y signos básicos (los emojis se quitan). En un producto que no la admite, 400 con reason not_supported_for_this_product. La línea la devuelve en gift_message.

Tarda más de lo normal: un pedido en curso trae delayed: true y delayed_since (desde cuándo) cuando ya pasó lo que suele tardar (de fábrica, 20 minutos; más en lo que tarda de por sí, como los pedidos grandes de cajas EVO). Sigue entregándose: no lo vuelvas a crear (si se entregan los dos, se cobran los dos). Si tu cliente necesita una respuesta, escríbenos por WhatsApp al +1 (587) 997-7456 con el reference_code.

Consulta GET /orders/{id} cada 30 segundos los primeros 5 minutos y después cada 5 minutos, o mejor usa webhooks.

Pedido	Significa
confirmed	Saldo retenido, en cola
processing	Entregándose
completed	Todo entregado
partially_completed	Unas líneas sí y otras no (las que no, vuelven al saldo)
failed	Nada entregado; el saldo retenido vuelve completo
cancelled	Cancelado antes de empezar
Webhooks
Configúralos en el portal (Webhooks): URL https (puerto 443 u 8443, nunca una IP privada), eventos y, si quieres, el umbral de saldo bajo. El secreto (whsec_…) se muestra una vez.

Eventos: order.completed, order.partially_completed, order.failed, order.refunded, order.cancelled, order.delayed, order.action_required, order.waiting_for_stock, deposit.credited, balance.low, catalog.price_changed, catalog.stock_out, catalog.stock_back y webhook.test.

order.price_changed (1.90.0): cambió el precio de algo que esperaba. Trae order y changes [{ line_id, product_id, product_name, quantity, status (pending, accepted, auto_accepted, decreased, declined, cancelled, expired o kept), previous_unit_price, new_unit_price, difference, total_difference, expires_at }]. Los webhooks que ya tenías no lo reciben hasta que lo marques en Webhooks.

order.action_required (1.49.0): una línea necesita que el jugador haga algo (hoy, reason mailbox_full: el buzón del juego lleno). Trae order y action { reason, line_id, product_id, product_name, delivered_quantity, requested_quantity, remaining_quantity, message, message_es, since, retry } (retry: la ruta para volver a intentarlo ya). Llega al entrar en ese estado y otra vez si llega una parte más y el buzón se vuelve a llenar. Si ya recibías avisos de pedidos, se te sumó solo (lo puedes quitar en el portal).

Si hay que confirmar que el jugador ya vació el correo del juego (1.110.3), el action de order.action_required trae confirmation_required: true y confirm { method, path, body } en vez de retry.

order.waiting_for_stock (1.49.0): una línea empezó a esperar existencias (al pedirla sin existencias, cuando se acabaron al entregarla o cuando llegó una parte y lo que falta espera). Trae order y line { line_id, product_id, product_name, delivered_quantity, requested_quantity, remaining_quantity, since, message, message_es }. Sigue en curso: no lo repitas. Desde la 1.49.0 el order de cada aviso trae también lines: cada línea con id, product_id, status, quantity, delivered_quantity, remaining_quantity y refunded_amount (en order.partially_completed, cuántas se entregaron de cuántas y cuánto volvió).

order.delayed: un pedido empezó a tardar más de lo normal (una sola vez por pedido). Trae order con delayed: true y delayed_since. Sigue en curso: después llega order.completed, order.partially_completed u order.failed, como siempre.

order.partially_completed en los Robux por usuario (1.66.0): cuando nos consta que una recarga de Robux por usuario llegó en parte (lo confirma el proveedor o el equipo de Hexz), llega order.partially_completed y no order.completed. Su línea en order.lines trae refunded_amount, lo que volvió a tu saldo, y partial_delivery { delivered, requested, unit } cuando se sabe cuánto llegó (si no, esa clave no viene). Si se supo después de entregarla y vuelve algo a tu saldo, llega order.partially_completed aunque ya hubieras recibido order.completed, con una sequence mayor, y el pedido pasa a partially_completed. Eso pasa cuando lo ve el repaso de las 48 horas siguientes a la entrega o cuando el equipo de Hexz cierra en parte un pedido ya entregado. Mientras está en revisión no llega nada; al cerrarla, el aviso que toque.

Cajas y tokens EVO entregados en parte (1.36.1): mientras lo que falta sigue en curso no llega order.partially_completed; al entregarse todo llega order.completed (u order.partially_completed si el equipo de Hexz cierra lo que falta). Cuántas van lo dice GET /orders/{id} (delivered_quantity): su sequence sube con cada tanda que llega. Lo que espera existencias sin nada entregado (en cola hasta que haya) tampoco manda order.failed: espera y, al llegar todo, order.completed.

catalog.stock_out y catalog.stock_back: un producto con existencias (hoy, las cajas, los tokens y los pases EVO de Free Fire, por región) se agotó o volvió a tener. Desde la 1.35.0 no sale del catálogo al agotarse: sigue en GET /catalog con in_stock: false y status: out_of_stock (salvo que hayas elegido ocultar lo agotado). Trae product con product_id, sku, name, family_id, family_name, region, available_stock, in_stock, status y stock_by_region (las existencias de LATAM y US, como en GET /catalog). En el Pase Booyah por existencias, el Token EVO y la Caja EVO (1.36.1) sale uno solo, del artículo (su product_id de siempre): catalog.stock_out cuando ninguna región puede vender y catalog.stock_back cuando vuelve a poder alguna; available_stock es la suma de las dos.

catalog.price_changed: cambió el precio de algo de tu catálogo (tu precio, el mismo de GET /catalog). Trae changes con product_id, previous_product_id (si la oferta pasó a otro producto), sku, name, family_id, region, section, old_price, new_price, change_percent e in_stock; hasta 100 por aviso (part y parts si son más). Un producto que entra o sale del catálogo no cuenta como cambio de precio.

Cabeceras: X-Hexz-Event-Id (deduplica por él), X-Hexz-Event, X-Hexz-Timestamp (segundos Unix), X-Hexz-Delivery-Attempt y X-Hexz-Signature = "sha256=" + HMAC-SHA256(secreto, timestamp + "." + cuerpo crudo) en hexadecimal. Durante 24 h tras rotar el secreto llega también X-Hexz-Signature-Previous.

Rechaza avisos con más de 5 minutos. Responde 2xx en menos de 10 segundos. La entrega es AL MENOS una vez y el orden no está garantizado: quédate con el mayor sequence de cada pedido. Reintentos: ~1 min, 5 min, 30 min, 2 h y 6 h. No seguimos redirecciones.

Los avisos no llevan IDs de jugador ni códigos: para los códigos, GET /orders/{id}/codes. GET /orders/{id} es la fuente de verdad.

Verificar que el aviso es de Hexz
import { createHmac, timingSafeEqual } from 'node:crypto';

function esDeHexz(secreto, timestamp, cuerpoCrudo, firma) {
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const esperada = 'sha256=' + createHmac('sha256', secreto).update(timestamp + '.' + cuerpoCrudo).digest('hex');
  const a = Buffer.from(esperada), b = Buffer.from(String(firma));
  return a.length === b.length && timingSafeEqual(a, b);
}
Copiar
Cuerpo
{
  "event_id": "…", "event": "order.completed", "version": "v1", "sandbox": false, "sequence": 3,
  "occurred_at": "2026-11-11T12:00:05.000Z",
  "order": { "id": "…", "reference_code": "HXD-…", "idempotency_key": "…", "status": "completed",
    "total_amount": "13.4500", "currency": "USD", "items": { "total": 2, "delivered": 2, "not_delivered": 0, "refunded": 0 } }
}
Copiar
IA (MCP)
Para que una IA (Claude, ChatGPT, Cursor, VS Code o tu propio agente) use tu cuenta, con el protocolo MCP (transporte Streamable HTTP), en esta dirección:

https://distribution.hexzrecargas.com/mcp

Con tu llave en Authorization: Bearer hxd_live_… (o hxd_test_… para probar), con sus mismos permisos, IPs y límites; o conectándola con un clic por OAuth desde Claude o ChatGPT. En el portal, Integración › IA (MCP), están los pasos de cada app.

Herramientas: get_balance, list_games, search_products, get_product, validate_player, create_order (con idempotency_key obligatoria y on_failure opcional, como POST /orders), get_order, list_orders, cancel_order (1.83.0: cancela lo que espera en cola, como POST /orders/{id}/cancel) y get_order_codes. Cada una pide el permiso de su ruta de la API. Los pedidos que hace una IA salen con origin: mcp. search_products trae status, min_quantity y stock_by_region, y admite include_out_of_stock (true o false; si no va, lo que elegiste para tu API en Configuración).

accept_price_change (1.90.0): acepta el precio nuevo de lo que esperaba, como POST /orders/{id}/accept-price. create_order admite max_unit_price en cada línea, como POST /orders.

Sandbox
Las llaves hxd_test_… usan el saldo de pruebas (lo pones tú en el portal, en Saldo, con el modo Pruebas) y un proveedor simulado. Nada sale a ningún proveedor real ni toca dinero real. Las respuestas traen "sandbox": true y la cabecera X-Sandbox: true. Los webhooks de pruebas se configuran aparte.

El catálogo y los precios son los reales. Cómo termina el pedido depende del final del primer dato del jugador: …0001 falla con invalid_player; …0002, provider_unavailable; …0004, out_of_stock; …0003 tarda unos segundos y se entrega; cualquier otro se entrega al momento. Los PIN y gift cards salen con códigos TEST-…. En el Pase Booyah por existencias, el Token EVO y la Caja EVO, sandbox acepta el pedido aunque no haya existencias y lo entrega como lo demás (la espera de existencias es solo de lo real).

Precio al día en sandbox (1.90.0): un ID que termina en 0007 simula que la línea esperó y su precio subió un 5 %: pasa por lo que elegiste (cancelar, esperar a que lo aceptes con accept-price, aceptar solas hasta un % o max_unit_price). En pruebas el plazo para aceptar es de 10 minutos.
