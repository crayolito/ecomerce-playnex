# Central One API v1 — documentación de referencia

> Fuente: documentación oficial copiada por el dev desde el portal de Central One (2026-12-29/30).

OK SE IRA VEMPER VAMOS INTEGRAR OTRAS 2 NUEVAS ME AVISAS SI SE ADAPTAN O NO 

Documentación de la API
Versión 1
Todo lo necesario para conectar tu propia página, bot o punto de venta con Central One. Servidor a servidor, JSON de ida y de vuelta.

Integración
Las llaves con lista solo aceptan sus IP
Una llave con lista solo acepta peticiones desde sus IP; cualquier otra recibe 403 ip_not_allowed con la IP que vimos. Una llave sin lista sigue funcionando desde cualquier IP, sin esa protección.

Cómo hacerlo
URL base
https://portal.centraloneglobal.com/api/v1
Copiar
Todas las rutas de abajo cuelgan de esta base. Los ejemplos de esta página ya usan la dirección desde la que la estás leyendo.

Integración mínima
Esta API deja que tu propio sistema lea tu catálogo y tu saldo, cree pedidos y consulte su estado, sin que nadie tenga que abrir el portal. Es una API REST sencilla: una llave en una cabecera, JSON de ida y JSON de vuelta.

1
GET /health
¿Hay servicio?
2
GET /ping
¿Mi llave sirve?
3
GET /catalog
Guarda una copia en tu sistema
4
GET /balance
Muestra lo disponible
5
POST /player/validate
Opcional: comprueba el ID del jugador antes de cobrarle a tu cliente
6
POST /orders
Con Idempotency-Key. Devuelve 201 y el id del pedido
7
GET /orders/{id}
Consulta hasta completed o failed. Revisa delivered_count en cada línea
8
GET /orders/{id}/codes
Solo si delivered_count es mayor que 0. Aquí obtienes los códigos
Sobre el último paso: consulta cada 30 segundos los primeros 5 minutos, y después cada 5 minutos. No consultes en bucle cerrado: vas a alcanzar el límite.

Autenticación
Cada petición lleva la llave en la cabecera Authorization. El acceso a la API es para cuentas de revendedor que Central One activó: con la cuenta activa creas y gestionas tus propias llaves en Integración, en el portal, hasta el máximo de llaves activas, y Central One puede suspender o revocar cualquier llave. Una llave nueva se muestra una sola vez: guardamos únicamente una huella suya, igual que una contraseña, así que nadie puede volver a mostrártela, ni nosotros. Si la pierdes, revócala y crea otra.

Además, cada llave puede limitarse a las IP de tu servidor. Ver IP permitidas.

Authorization: Bearer co_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
Copiar
La llave va en tu servidor, nunca en el navegador
Esto no es una recomendación, es un requisito. La llave autoriza a gastar todo el saldo de tu cuenta. Si aparece en el JavaScript de tu página, en el HTML, o dentro de una aplicación móvil, cualquier persona puede abrirla con el inspector y comprar con tu dinero.

Navegador del comprador  ->  Tu backend  ->  API de Central One
    (nunca ve la llave)  (la llave vive aquí)    (co_live_...)
Tres cosas que la API nunca acepta
Llamadas desde un navegador. La API no habilita CORS, y es deliberado.
La llave en el query string (?api_key=...). Nunca se lee, ni siquiera para rechazarla con un mensaje distinto: los query strings quedan en los registros de cualquier proxy intermedio.
Cualquier esquema de Authorization que no sea Bearer.
IP permitidas
Cada llave puede tener una lista de IP o rangos permitidos. Cuando Central One exija la lista, una llave con lista solo funcionará desde esas IP: una llave filtrada no sirve desde ningún otro lugar. Una llave sin lista sigue funcionando desde cualquier IP, sin esa protección: Central One no se hace responsable de compras no autorizadas hechas por una filtración o vulnerabilidad de sus credenciales.

La lista se administra en Integración, en «IP permitidas», llave por llave. Ahí mismo el portal muestra las IP que usaron cada llave en los últimos 7 días, listas para agregar con un clic. Agrega solo las que reconozcas: si alguien más está usando tu llave, su IP también aparece ahí.

Plazo de aviso y la cabecera X-CentralOne-IP-Notice
Central One anuncia la fecha de corte en Novedades con al menos 7 días de anticipación. Hasta esa fecha no se rechaza nada: todo funciona como antes. Durante ese plazo, cada respuesta a una petición que llega desde una IP que no está en la lista de la llave lleva esta cabecera, con la fecha de corte en ISO 8601 (UTC):

X-CentralOne-IP-Notice: unregistered-ip; enforced-from=2026-01-01T00:00:00.000Z
Copiar
Regístrala en tus logs: si aparece, alguna llamada está saliendo desde una IP que todavía no registraste. Las peticiones desde una IP de la lista nunca la llevan. Una llave sin lista lleva en cambio X-CentralOne-IP-Notice: no-allowlist; not-enforced, antes y después del corte: no se corta, solo no está protegida.

Después del corte: 403 ip_not_allowed
Desde la fecha de corte, una petición desde una IP que no está en la lista de la llave se rechaza con 403 y el código ip_not_allowed. Una llave sin lista no se rechaza. Se comprueba justo después de la llave, antes que los permisos: no se crea ningún pedido ni se retiene saldo. error.ip es la IP que vimos, que es justamente la que hay que registrar. No reintentes: primero registra la IP.

Respuesta
{
  "error": {
    "code": "ip_not_allowed",
    "message": "This API key is not allowed from this IP address. Add the IP to the key's allowed IPs in the portal.",
    "request_id": "11111111-1111-4111-8111-111111111111",
    "ip": "203.0.113.10"
  }
}
Copiar
Cómo saber la IP de salida de tu servidor
Ejecuta esto DESDE el servidor que llama a la API, no desde tu computadora: imprime la IP pública con la que el resto de internet lo ve, que es la que hay que registrar. Si tus llamadas pasan por un relay o proxy, registra la IP del relay.

curl https://api.ipify.org
Copiar
Más fácil todavía: haz una llamada con la llave (por ejemplo GET /ping) y abre Integración. La IP aparece entre las IP que usaron esa llave.

Límites
Hasta 20 entradas por llave, cada una con una etiqueta opcional (hasta 60 caracteres).
Una IP sola (203.0.113.10) o un rango en notación CIDR (203.0.113.0/24). Un rango escrito con bits de host se guarda como su red.
Rangos no más amplios que /16 en IPv4 y /48 en IPv6.
No se aceptan direcciones privadas, locales ni reservadas (10.x, 192.168.x, 127.0.0.1, fc00::/7…): un servidor nunca llega a la API con ellas.
Si tu servidor no tiene una IP fija
Algunos hostings serverless cambian la IP de salida de una llamada a otra. En ese caso la lista no puede protegerte: envía tus llamadas a través de un relay o proxy con IP fija y registra esa IP.

Si eso no es posible, puedes dejar esa llave sin lista: sigue funcionando desde cualquier IP, bajo tu responsabilidad. Cuídala todavía más y cancélala apenas sospeches una filtración.

Permisos
Cada llave se emite con un conjunto explícito de permisos. Pedir un endpoint fuera del scope devuelve 403 insufficient_scope.

Permiso	Habilita	Si se filtra
catalog:read	GET /catalog, POST /player/validate, GET /player/validate/coverage	Quedan a la vista tus precios y tu catálogo. Con este permiso solo no se puede comprar ni gastar nada.
balance:read	GET /balance	Queda a la vista tu saldo. Con este permiso solo no se puede gastar nada.
orders:read	GET /orders, GET /orders/{id}	Queda a la vista tu historial: qué compraste, cuándo y por cuánto. No muestra los códigos entregados: para eso hace falta codes:read.
orders:write	POST /orders	GASTA TU DINERO. Quien la tenga puede comprar contra tu saldo hasta agotarlo. Es la que hay que cuidar.
codes:read	GET /orders/{id}/codes	Revela los códigos de gift card que ya compraste. Un código es valor al portador: quien lo lee puede canjearlo, y después no se puede anular. Márcalo solo si tu sistema de verdad entrega códigos a clientes finales.
Dale a cada llave lo mínimo que necesite. Si tu integración solo consulta precios, marca catalog:read y nada más. Una llave de lectura filtrada es un incidente; una con orders:write es una pérdida, y una con codes:read entrega mercancía que ya pagaste.

codes:read es el único permiso que NO viene marcado al crear una llave. Está disponible para ti: márcalo a propósito al crear la llave si tu integración entrega códigos a clientes.

Límites de uso
Ventanas fijas de 60 segundos, contadas por llave y por IP de forma independiente.

Límite	Alcance
60 peticiones / 60 s	por llave, endpoints de lectura
50 peticiones / 60 s	por llave, POST /orders
150 peticiones / 60 s	por IP, antes de autenticar
30 peticiones / 60 s	por cuenta (todas tus llaves juntas), POST /player/validate
Los contadores de lectura y de escritura son separados: consultar el estado de tus pedidos nunca te consume la capacidad de comprar.

X-RateLimit-Limit: 60
X-RateLimit-Remaining: 57
Copiar
Al pasarte recibes 429 rate_limited con Retry-After en segundos. Espera ese tiempo; no reintentes en bucle.

Errores
Todas las respuestas de error usan el mismo sobre.

{
  "error": {
    "code": "invalid_request",
    "message": "The request could not be processed as specified.",
    "request_id": "8f3a1c2e-..."
  }
}
Copiar
HTTP	code	Qué pasó	¿Reintentar?
400	invalid_request	El cuerpo o los parámetros no cumplen el contrato	No, sin corregir
401	invalid_api_key	Llave ausente, inválida, suspendida, revocada o cuenta inactiva	No
403	insufficient_scope	La llave es válida pero no tiene el permiso	No
403	ip_not_allowed	La llave es válida, pero la petición vino de una IP que no está entre las IP permitidas de la llave (solo cuando la lista ya se exige, y solo en una llave que tiene lista). La respuesta agrega error.ip: la IP que vimos	No, primero registra esa IP en el portal
403	client_not_recognized	Solo en POST /orders. La compra llegó con un programa (User-Agent) Y una referencia (forma de la Idempotency-Key) que tu cuenta nunca había usado, y esta llave ya tiene 3 compras (o 50 US$) esperando tu confirmación. Las primeras no se rechazan: se crean y esperan hasta 30 minutos a que confirmes en el portal. Por esta no se cobró nada	Sí, después de responder «Fui yo» en el portal (Integración → Alertas de seguridad); las que esperaban se procesan solas
404	not_found	El recurso no existe, o no es tuyo	No
409	insufficient_balance	El saldo disponible no cubre el pedido	Sí, después de recargar
409	insufficient_stock	No hay inventario suficiente	Sí, más tarde
409	price_changed	El precio actual es mayor que tu items[].expected_unit_price. No se cobró nada; error.price_changes trae el precio nuevo de cada línea	Sí, con el nuevo expected_unit_price
422	idempotency_key_reused	La Idempotency-Key ya se usó para otro pedido	No, usa una llave nueva
429	rate_limited	Superaste el límite	Sí, tras Retry-After
500	internal_error	Falla interna	Sí, con espera creciente
503	service_unavailable	Servicio no disponible temporalmente	Sí, con espera creciente
503	maintenance_mode	Mantenimiento: la operación comercial está suspendida (no se crean pedidos ni se inicia nada). No se envía Retry-After porque no se anuncia hora de regreso	Sí, más tarde y con espera creciente; la misma Idempotency-Key no duplica nada
Dos propiedades del contrato que conviene conocer
Todos los fallos de credencial son idénticos. Una llave inexistente, una suspendida, una revocada, una cuenta inactiva y una cabecera mal formada devuelven exactamente el mismo 401 invalid_api_key, con el mismo cuerpo y las mismas cabeceras. Es intencional: evita usar la API como oráculo para adivinar llaves. No intentes distinguirlos, no puedes.
404 no distingue “no existe” de “no es tuyo”. El pedido de otro revendedor devuelve la misma respuesta que un id inventado.
Los mensajes son fijos y genéricos. Nunca contienen datos de tu petición, nombres de tablas, ni errores de la base de datos.
X-Request-Id
Toda respuesta incluye X-Request-Id. Puedes enviarlo tú (se respeta si es un token corto y seguro) o lo genera el servidor. Guárdalo en tu log: es lo que permite que soporte encuentre tu petición exacta.

Endpoints
GET
/api/v1/health
sin llave
Comprobación de vida, sin autenticar. Sirve para monitoreo.

curl https://portal.centraloneglobal.com/api/v1/health
Copiar
Respuesta
{ "status": "ok", "request_id": "..." }
Copiar
GET
/api/v1/ping
catalog:read
Prueba autenticada. Confirma que tu llave sirve. No devuelve ningún dato de negocio.

curl https://portal.centraloneglobal.com/api/v1/ping \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{ "ok": true, "request_id": "..." }
Copiar
GET
/api/v1/catalog
catalog:read
Los productos habilitados para ti, con tu precio. Un producto que no tienes habilitado no aparece.

product_id es el valor que mandas como catalog_item_id al crear un pedido. Es el mismo identificador con dos nombres: uno nombra el producto y el otro la línea que estás comprando.
Guarda el catálogo en tu sistema y actualízalo cada cierto tiempo; cada 15 minutos alcanza. No lo pidas en cada visita de un comprador: vas a alcanzar el límite de 60 peticiones por minuto.
Nuestro servidor también guarda el catálogo de cada cuenta hasta 60 segundos: dos pedidos dentro de ese minuto pueden recibir la misma copia, y un producto que se habilitó o deshabilitó hace un momento puede tardar hasta un minuto en reflejarse. El precio que se cobra siempre lo fija POST /orders.
Los precios pueden cambiar durante el día, a veces varias veces. Una copia de hace un día puede estar lejos del precio real. price_updated_at dice cuándo se fijó el precio actual; si tu copia es anterior, actualízala. updated_at es la fecha del registro del producto, no la del precio. En cualquier caso, lo que se cobra es el total_sale_amount que devuelve POST /orders.
in_stock dice si el producto se puede comprar ahora. available_stock es cuántas unidades hay; null significa que no hay una cantidad informada: no se sabe, que no es lo mismo que cero. Usa in_stock para decidir si ofreces el producto, y available_stock sólo como tope cuando trae un número. El stock es una lectura reciente, no una reserva, así que un pedido igual puede recibir 409 insufficient_stock.
display_name es el nombre para mostrar a tus compradores, con la terminología oficial del juego en el idioma que pidas: agrega ?lang=es o ?lang=en, o manda la cabecera Accept-Language (?lang manda sobre la cabecera). Sin ninguno de los dos, display_name llega en inglés. Si no hay traducción para ese idioma, display_name es igual a name. name no cambia con el idioma: sigue usando name (o mejor, product_id) como tu clave, y display_name solo para mostrarlo.
Agrupa por product_family_id, nunca parseando el nombre ni el SKU. Todos los productos de un mismo juego traen el mismo product_family_id, así que puedes mostrar un juego con sus denominaciones debajo. El nombre puede cambiar; el formato del SKU a propósito no es un contrato. El sku es un código con la forma C1-XXXXXXXX que identifica el producto y no cambia; siempre compras con product_id.
product_family_id se deriva del nombre de la familia, no es una clave permanente. Si la familia cambia de nombre, el id cambia con ella. Úsalo para agrupar el catálogo que acabas de pedir; no lo guardes como clave fija de tu lado.
requires_target y target_fields te dicen qué necesita el producto para poder entregarse. false con la lista vacía es que no necesita nada: una gift card se entrega sin datos del comprador. true significa que cada nombre de la lista es una clave OBLIGATORIA dentro de items[].target_payload al crear el pedido. target_schema es esa misma lista con lo que cada campo acepta de verdad: el tipo "text" es texto libre, y el tipo "select" significa que sólo se aceptan los valores de sus options — se manda el value de la opción, no su label. Cualquier otro valor hace fallar la entrega, con el pedido ya cobrado. target_fields sigue funcionando igual que siempre; target_schema se agrega.
Léelos por producto desde target_schema, no los escribas fijos. Los campos cambian de un producto a otro y pueden cambiar con el tiempo. Una lista copiada en tu código se desactualiza en silencio y te enteras cuando una compra falla.
Si mandas un target_payload al que le falta un campo obligatorio, el pedido se rechaza antes de que se mueva dinero: no se retiene ni se cobra nada.
Los precios traen CUATRO decimales y viajan como texto. No los redondees a dos: conserva los cuatro decimales tal como llegan, y compáralos y súmalos con una librería decimal.
curl https://portal.centraloneglobal.com/api/v1/catalog \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "items": [
    {
      "product_id": "11111111-2222-3333-4444-555555555555",
      "sku": "C1-00000001",
      "name": "Example gift card",
      "display_name": "Example gift card",
      "category": "gift_card",
      "product_type": "gift_card",
      "market": "GLOBAL",
      "region": "GLOBAL",
      "currency": "USD",
      "reseller_price": "12.3400",
      "status": "active",
      "updated_at": "2026-01-01T12:00:00.000000Z",
      "product_family_id": "example-gift-card",
      "product_family_name": "Example gift card",
      "requires_target": false,
      "target_fields": [],
      "target_schema": [],
      "in_stock": true,
      "available_stock": 100,
      "price_updated_at": "2026-01-01T12:00:00.000000Z"
    },
    {
      "product_id": "22222222-3333-4444-5555-666666666666",
      "sku": "C1-00000002",
      "name": "Example game 100 gems",
      "display_name": "Example game 100 gems",
      "category": "gaming_topup",
      "product_type": "game_topup",
      "market": "GLOBAL",
      "region": "GLOBAL",
      "currency": "USD",
      "reseller_price": "1.2300",
      "status": "active",
      "updated_at": "2026-01-01T12:00:00.000000Z",
      "product_family_id": "example-game",
      "product_family_name": "Example game",
      "requires_target": true,
      "target_fields": ["player_id", "server"],
      "target_schema": [
        { "key": "player_id", "label": "Player ID", "type": "text", "options": null },
        {
          "key": "server",
          "label": "Server",
          "type": "select",
          "options": [
            { "value": "region_a", "label": "Region A" },
            { "value": "region_b", "label": "Region B" },
            { "value": "region_c", "label": "Region C" }
          ]
        }
      ],
      "in_stock": true,
      "available_stock": null,
      "price_updated_at": "2026-01-01T12:00:00.000000Z"
    }
  ]
}
Copiar
GET
/api/v1/balance
balance:read
Tu saldo, en exactamente cuatro campos.

held_balance es el dinero retenido por pedidos en curso. Un pedido nuevo se paga contra available_balance, no contra total_balance.
Todos los importes de la API son strings con cuatro decimales, nunca números de punto flotante. Parsea con una librería decimal, no con parseFloat. Cuatro y no dos: los precios se guardan con cuatro decimales, y redondearlos cambia el importe.
curl https://portal.centraloneglobal.com/api/v1/balance \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "available_balance": "470.0000",
  "held_balance": "30.0000",
  "total_balance": "500.0000",
  "currency": "USD"
}
Copiar
POST
/api/v1/player/validate
catalog:read
Comprueba que la cuenta de un jugador existe para un producto, antes de comprarlo. No crea ningún pedido, no reserva nada, no toca tu saldo y no cuesta nada.

Manda exactamente lo que vas a mandar a POST /orders: el product_id de GET /catalog y un target_payload con todas las claves de su target_fields (un campo select solo acepta uno de los value de sus opciones). Las claves que el producto no declara se ignoran y no se envían a ningún lado.
Lee status, no solo el código HTTP. valid: la cuenta existe, y player.name es el apodo público que muestra el juego (null si el juego no lo da). invalid: la cuenta no existe para ese producto; comprar con ese ID termina en una recarga fallida. unverified: no se pudo comprobar, y eso NO es un "no existe". reason not_supported es que el producto no tiene comprobación de cuenta (ver GET /player/validate/coverage); reason temporarily_unavailable es que la comprobación no respondió a tiempo y puedes reintentar en unos segundos.
Un producto fuera de tu catálogo (no habilitado para ti, en pausa o inexistente) responde 404 not_found, lo mismo que no verlo en GET /catalog. Un producto que no pide datos del jugador, como una gift card, responde 400 con reason product_takes_no_player_data. Un cuerpo mal formado responde 400 invalid_request y error.fields dice qué campo y por qué.
Llámalo desde tu servidor, nunca desde el navegador: tu página le pregunta a tu backend, y tu backend llama a este endpoint con la llave. Valida cuando tu cliente termina de escribir el ID, no en cada tecla: el límite es de 30 por minuto para toda tu cuenta.
valid es informativo: no reserva nada ni garantiza la entrega, y no prueba que la cuenta sea de quien la escribió, solo que existe. La forma vieja por juego (game, player_id, server_id) no se acepta: responde 400 pidiendo product_id.
Cuerpo de la petición
Campo	Tipo	Obligatorio	Reglas
product_id	texto	sí	El product_id que devuelve GET /catalog (un UUID). catalog_item_id se acepta como sinónimo
target_payload	objeto	sí	Todas las claves de target_fields del producto. Valores de texto (un ID numérico puede ir como entero), hasta 64 caracteres. Máx. 2 KB
curl -X POST https://portal.centraloneglobal.com/api/v1/player/validate \
  -H "Authorization: Bearer $CO_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
        "product_id": "22222222-3333-4444-5555-666666666666",
        "target_payload": { "player_id": "123456789", "server": "region_a" }
      }'
Copiar
Respuesta
{
  "success": true,
  "status": "valid",
  "product_id": "22222222-3333-4444-5555-666666666666",
  "player": { "name": "Example Player" }
}

{ "success": true, "status": "invalid", "product_id": "22222222-3333-4444-5555-666666666666" }

{ "success": true, "status": "unverified", "product_id": "22222222-3333-4444-5555-666666666666", "reason": "not_supported" }
Copiar
GET
/api/v1/player/validate/coverage
catalog:read
Qué juegos tienen comprobación de cuenta, y qué productos de tu catálogo caen en ellos. Úsalo para decidir dónde mostrar un botón "Validar ID". No consulta ninguna cuenta.

En esos productos la respuesta normal de POST /player/validate es valid o invalid. Otros productos pueden responder igual, pero no se garantiza: espera unverified. Cambia poco: guárdalo unas horas, igual que el catálogo.
curl https://portal.centraloneglobal.com/api/v1/player/validate/coverage \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "success": true,
  "games": [
    { "game": "Example game", "regions": ["GLOBAL"], "requires_server": true }
  ],
  "products": [
    {
      "product_id": "22222222-3333-4444-5555-666666666666",
      "name": "Example game 100 gems",
      "region": "GLOBAL",
      "game": "Example game"
    }
  ]
}
Copiar
POST
/api/v1/orders
orders:write
Crea un pedido, retiene el saldo y reserva el inventario en una sola transacción.

La cabecera Idempotency-Key es obligatoria. Ver la sección de Idempotencia más abajo.
Si una compra llega con un programa (User-Agent) y una referencia (forma de la Idempotency-Key) que tu cuenta nunca había usado, la retenemos por precaución: el pedido se crea y el saldo queda retenido, pero no se compra nada hasta que confirmes con «Fui yo» en el portal (Integración → Alertas de seguridad). Mientras tanto queda en processing. Si nadie confirma en 30 minutos, se cancela y el saldo vuelve a ti. Si mantienes el mismo User-Agent y la misma forma de referencia, esto no pasa nunca.
No puedes fijar el precio. El importe lo calcula el servidor leyendo el catálogo. Una línea que traiga un campo desconocido (price, total, reseller_id) se rechaza entera con 400, en vez de ignorarlo en silencio: si lo ignorara, creerías que compraste a un precio que nunca cotizaste.
Los precios se vuelven a comprobar en vivo justo antes de cobrar, así que el precio puede ser distinto del que leíste en GET /catalog. Manda items[].expected_unit_price (el precio unitario que le mostraste a tu cliente) para poner un techo: si el precio actual es mayor, la respuesta es 409 price_changed, no se cobra nada y error.price_changes trae cada línea con expected_unit_price y current_unit_price. Vuelve a mandar el pedido con el precio nuevo para comprar. Si el precio es igual o menor, el pedido se crea al precio actual.
El 201 siempre trae price_changes: una entrada por cada producto cuyo precio subió o bajó respecto de tu expected_unit_price (o, si no lo mandaste, del precio del catálogo antes de la comprobación en vivo), con previous_unit_price, unit_price y direction (up o down). Una lista vacía es que nada cambió. Un reintento con la misma Idempotency-Key devuelve el mismo pedido y price_changes vacío.
Límites de la petición: cuerpo máximo 16 KB, Content-Type: application/json.
Una petición mal formada responde 400 invalid_request y error.fields trae cada campo que falló y por qué, por ejemplo { "field": "items[0].player_id", "reason": "move_inside_target_payload" }. Los datos del jugador van dentro de target_payload, nunca sueltos en la línea.
Un producto que entrega un código (un PIN o una gift card, requires_target false en el catálogo) no va a ninguna cuenta. Si le mandas un player_id, responde 400 con el motivo not_accepted_this_product_delivers_a_code_not_a_direct_topup y no se cobra nada. Cuando el producto tiene una recarga directa gemela, otra entrada te dice su id: for_a_direct_topup_use_product_id_<id>. Elige los productos por su product_id fijo, nunca buscando por el nombre: un producto nuevo con un nombre parecido se compraría en su lugar.
Cuerpo de la petición
Campo	Tipo	Obligatorio	Reglas
items	arreglo	sí	de 1 a 20 elementos
items[].catalog_item_id	texto	sí	El product_id que devuelve GET /catalog (un UUID). También puedes mandarlo como product_id, el mismo nombre que usa el catálogo
items[].quantity	entero	sí	de 1 a 1000. Entero de verdad: 1.5 y "2" se rechazan
items[].target_payload	objeto	según el producto	Obligatorio cuando el producto trae requires_target: true en GET /catalog, y entonces tiene que llevar exactamente las claves de su target_fields. Si no, no hace falta. Máx. 2 KB
items[].expected_unit_price	número	no	El precio unitario más alto que aceptas (un número JSON, 0 o más, p. ej. 2.8902). Si el precio actual es mayor: 409 price_changed y no se cobra nada. Nunca baja el precio
note	texto	no	Máx. 500 caracteres. Tu referencia interna
curl -X POST https://portal.centraloneglobal.com/api/v1/orders \
  -H "Authorization: Bearer $CO_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: pedido-ejemplo-0001" \
  -d '{
        "items": [
          { "catalog_item_id": "11111111-2222-3333-4444-555555555555",
            "quantity": 2 },
          { "catalog_item_id": "22222222-3333-4444-5555-666666666666",
            "quantity": 1,
            "target_payload": { "player_id": "123456789",
                                "server": "region_a" } }
        ],
        "note": "pedido del cliente 42"
      }'
Copiar
Respuesta
{
  "order": {
    "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "reference_code": "CO-ORD-20260101-000001",
    "status": "confirmed",
    "total_sale_amount": "25.9100",
    "currency": "USD",
    "created_at": "2026-01-01T12:00:00.000000Z"
  },
  "price_changes": []
}
Copiar
GET
/api/v1/orders
orders:read
Tus pedidos, del más reciente al más antiguo.

Paginación: si next_cursor es una cadena, pide la siguiente página con ?cursor=<ese valor>. Cuando llega null, terminaste. El cursor es opaco y se valida byte a byte: no lo construyas ni lo modifiques.
Un status inválido, un limit fuera de rango o un cursor manipulado invalidan TODA la petición con 400. No se ignoran en silencio.
Cada pedido trae refund (si el dinero volvió a tu saldo) y failure (el motivo de su primera línea fallida, o null). El detalle de cada línea está en GET /orders/{id}. Ver Estados, Por qué falló una línea.
Parámetros
Campo	Tipo	Obligatorio	Reglas
limit	entero	no	de 1 a 50. Por defecto 20
status	texto	no	Uno o varios estados de pedido separados por coma
cursor	texto	no	Opaco. Devuélvelo tal cual vino
curl "https://portal.centraloneglobal.com/api/v1/orders?limit=10&status=confirmed,processing" \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "orders": [
    {
      "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "reference_code": "CO-ORD-20260101-000001",
      "status": "confirmed",
      "total_sale_amount": "25.9100",
      "currency": "USD",
      "line_count": 2,
      "reseller_note": "pedido del cliente 42",
      "created_at": "2026-01-01T12:00:00.000000Z",
      "updated_at": "2026-01-01T12:00:00.000000Z",
      "refund": {
        "refunded": false,
        "scope": "none",
        "amount": "0.0000",
        "currency": "USD",
        "refunded_line_count": 0,
        "refunded_at": null
      },
      "failure": null
    }
  ],
  "pagination": { "limit": 10, "next_cursor": "eyJjcmVhdGVkX2F0Ijoi..." }
}
Copiar
GET
/api/v1/orders/{id}
orders:read
Un pedido con sus líneas. Este es el endpoint de estado: el que consultas después de crear un pedido.

Si una línea falla, dice por qué en failure: { code, message, message_es, action }. code es estable y es lo que tu sistema debe leer; la lista completa está en Estados, Por qué falló una línea. refund: { refunded, amount, currency, refunded_at } dice si el dinero de esa línea ya volvió a tu saldo. El status del pedido NO cambia por un reembolso: un pedido que falló entero sigue en failed, con refund.scope full.
refund.refunded pasa a true cuando el dinero está en tu saldo disponible. El saldo se retiene por pedido y se libera cuando el pedido se cierra: mientras otra línea del mismo pedido sigue en proceso, una línea fallida ya trae su failure pero todavía dice refunded: false.
delivered_count te dice si esta línea tiene códigos esperando. 0 significa que no entrega ninguno — una recarga directa al ID del jugador no deja nada que revelar. Mayor que 0 significa que hay esa cantidad esperando en GET /orders/{id}/codes.
Los códigos NO vienen en esta respuesta, a propósito. Un código es valor al portador: quien lo lee puede canjearlo. Vive detrás de su propio permiso y cada revelación queda registrada.
curl https://portal.centraloneglobal.com/api/v1/orders/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "order": {
    "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "reference_code": "CO-ORD-20260101-000001",
    "status": "confirmed",
    "total_sale_amount": "25.9100",
    "currency": "USD",
    "line_count": 2,
    "reseller_note": "pedido del cliente 42",
    "created_at": "2026-01-01T12:00:00.000000Z",
    "updated_at": "2026-01-01T12:00:00.000000Z",
    "items": [
      {
        "id": "cccccccc-dddd-eeee-ffff-000000000000",
        "product_sku": "C1-00000001",
        "product_name": "Example gift card",
        "category": "gift_card",
        "product_type": "gift_card",
        "region": "GLOBAL",
        "quantity": 2,
        "unit_sale_price": "12.3400",
        "total_sale_price": "24.6800",
        "status": "reserved",
        "created_at": "2026-01-01T12:00:00.000000Z",
        "delivered_count": 0,
        "refund": { "refunded": false, "amount": "0.0000", "currency": "USD", "refunded_at": null },
        "failure": null
      },
      {
        "id": "dddddddd-eeee-ffff-0000-111111111111",
        "product_sku": "C1-00000002",
        "product_name": "Example game 100 gems",
        "category": "gaming_topup",
        "product_type": "game_topup",
        "region": "GLOBAL",
        "quantity": 1,
        "unit_sale_price": "1.2300",
        "total_sale_price": "1.2300",
        "status": "reserved",
        "created_at": "2026-01-01T12:00:00.000000Z",
        "delivered_count": 0,
        "refund": { "refunded": false, "amount": "0.0000", "currency": "USD", "refunded_at": null },
        "failure": null
      }
    ],
    "refund": {
      "refunded": false,
      "scope": "none",
      "amount": "0.0000",
      "currency": "USD",
      "refunded_line_count": 0,
      "refunded_at": null
    },
    "failure": null
  }
}
Copiar
GET
/api/v1/orders/{id}/codes
codes:read
Los códigos que compraste: códigos de gift card y PIN. Aquí es donde se entrega el producto.

Pídelo cuando GET /orders/{id} muestre delivered_count mayor que 0 en una línea. Solo las líneas completed tienen códigos; una que sigue en reserved o processing todavía no tiene nada.
Necesita el scope codes:read, que es el ÚNICO permiso que no viene marcado al crear una llave. Si vendes gift cards o PIN lo necesitas: márcalo al crear la llave. Sin él este endpoint responde 403 insufficient_scope.
Cada llamada queda en la auditoría, con qué llave leyó qué pedido. Es a propósito: es el registro de quién manipuló un código que se canjea una sola vez.
Las órdenes de más de 72 horas tienen un tope: cada llave puede leer los códigos de hasta 30 órdenes viejas distintas cada 24 horas. Volver a leer una que ya leyó no suma. Pasado el tope responde 429 rate_limited y te avisamos, porque una ráfaga de códigos viejos es justo lo que hace una llave robada. Las órdenes recientes no tienen tope, y el portal muestra todos los códigos.
Algunos PIN vienen con un serial. En ese caso el código llega como "PIN - SERIAL": la primera parte es la que canjea tu cliente, la segunda es un número de control.
curl https://portal.centraloneglobal.com/api/v1/orders/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/codes   -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "order": {
    "order_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    "reference_code": "CO-ORD-20260101-000001",
    "items": [
      {
        "id": "cccccccc-dddd-eeee-ffff-000000000000",
        "product_sku": "C1-00000001",
        "product_name": "Example gift card",
        "product_type": "gift_card",
        "status": "completed",
        "quantity": 2,
        "delivered_at": "2026-01-01T12:00:05.000000Z",
        "codes": ["EXAMPLE-CODE-0000-0001", "EXAMPLE-CODE-0000-0002"]
      }
    ]
  }
}
Copiar
GET
/api/v1/webhooks
orders:read
Tu endpoint de webhooks: URL, eventos suscritos y estado. El secreto nunca se devuelve.

Crear el endpoint, cambiar su URL o eventos, pausarlo y rotar el secreto se hace en el portal (Integración → Webhooks), no con una llave de API: la URL recibe códigos de gift card, y una llave que puede comprar no debe poder redirigirlos.
Las cuatro rutas /webhooks responden 404 not_found hasta que Central One active las funciones nuevas de webhooks para tu cuenta. Mientras tanto, tu endpoint actual sigue recibiendo avisos.
curl https://portal.centraloneglobal.com/api/v1/webhooks \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "webhook": {
    "existe": true,
    "url": "https://example.com/webhooks/central-one",
    "events": ["order.delivered", "order.failed"],
    "status": "active",
    "incluir_codigos": true,
    "previous_secret_expires_at": null
  },
  "request_id": "..."
}
Copiar
GET
/api/v1/webhooks/deliveries
orders:read
Tu historial de entregas, de la más nueva a la más vieja: qué se envió, el estado HTTP que contestaste, intentos y próximo reintento. Nunca el cuerpo.

Parámetros: limit (1-100, por defecto 30), status (pending | delivering | delivered | exhausted), before (un created_at, para paginar hacia atrás).
curl "https://portal.centraloneglobal.com/api/v1/webhooks/deliveries?status=exhausted&limit=20" \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{
  "deliveries": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "event": "order.delivered",
      "order_reference": "CO-ORD-20260101-000001",
      "status": "exhausted",
      "attempts": 6,
      "sequence": 12,
      "last_http_status": 503,
      "last_error": "el endpoint respondio 503",
      "next_attempt_at": null,
      "delivered_at": null,
      "created_at": "2026-01-01T12:00:05.000+00:00"
    }
  ],
  "request_id": "..."
}
Copiar
POST
/api/v1/webhooks/test
orders:write
Deja en cola un evento webhook.test hacia tu URL registrada. Máximo 5 por hora.

curl -X POST https://portal.centraloneglobal.com/api/v1/webhooks/test \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{ "delivery": { "id": "...", "status": "pending" }, "request_id": "..." }
Copiar
POST
/api/v1/webhooks/deliveries/{id}/replay
orders:write
Vuelve a poner en cola una entrega tuya. Manda el mismo aviso otra vez a la misma URL; no cambia nada de la orden. Si su último intento fue hace menos de un minuto, o el endpoint ya tiene 20 avisos en cola, responde rate_limited.

curl -X POST https://portal.centraloneglobal.com/api/v1/webhooks/deliveries/00000000-0000-4000-8000-000000000001/replay \
  -H "Authorization: Bearer $CO_API_KEY"
Copiar
Respuesta
{ "delivery": { "id": "00000000-...", "status": "pending" }, "request_id": "..." }
Copiar
Idempotencia
POST /orders exige la cabecera Idempotency-Key. Formato: de 8 a 255 caracteres de A-Z a-z 0-9 _ -.

Idempotency-Key: pedido-ejemplo-0001
Copiar
Reenviar la misma llave devuelve el mismo pedido, sin crear uno nuevo y sin cobrar dos veces. Esa es toda la razón por la que es obligatoria: si tu conexión se cae después de que el servidor retuvo el saldo, no sabes si compraste o no. Con la llave, reintentar es seguro; sin ella, reintentar gasta el saldo dos veces.

Reglas
Genera una llave por intento de compra, no una por petición HTTP. El reintento tiene que usar la misma.
La llave es única por revendedor. La tuya no colisiona con la de nadie.
Un reintento devuelve 201 igual que la creación original, con el mismo cuerpo. La API no distingue una creación de una repetición, y no debería importarte: lo que garantiza es que el pedido es uno solo.
La misma llave con una compra DISTINTA (otro producto, otra cantidad u otro target_payload) devuelve 422 idempotency_key_reused y no crea nada. No importa el orden de las líneas ni el de los campos de target_payload, y tampoco la nota. Nunca reutilices una llave para una compra nueva.
Estados del pedido
Estado	Significa
created	Creado, sin saldo retenido todavía (transitorio)
confirmed	Saldo retenido y líneas reservadas. Estado normal de un pedido recién creado
processing	En ejecución
completed	Entregado completo
partially_completed	Algunas líneas entregadas y otras no
failed	Falló; el saldo retenido se libera
cancelled	Cancelado
Estados de cada línea
Estado	Significa
pending	Aceptada, todavía sin reservar. Transitorio: casi nunca lo verás
reserved	Tu saldo está retenido por esta línea y está en cola para entregarse. Todavía no se cobró nada
processing	Se está entregando ahora mismo. No reintentes: el pedido ya existe
completed	Entregada. Es cuando se te cobra de verdad y el importe sale de retenido
failed	No se entregó, y la retención se libera completa. No se te cobró: tu saldo queda igual que antes
refunded	SÍ se entregó y se cobró, y después se devolvió el importe como un asiento aparte. No es lo mismo que failed: el cargo original queda en los libros
cancelled	Cancelada antes de que empezara la entrega; la retención se libera completa
Los cuatro estados sobre los que conviene ramificar son completed, failed, refunded y cancelled. Los otros tres significan que la línea sigue avanzando sola y va a llegar a uno de esos sin que hagas nada.

Cómo se mueve el dinero
1
Creas el pedido: el importe pasa de available_balance a held_balance.
2
Se entrega: se debita de verdad y sale de retenido.
3
Falla: se libera y vuelve a disponible cuando el pedido se cierra. Es una retención que se suelta, no un cobro devuelto; la API lo informa igual en refund (refunded: true, el importe y la hora) y el motivo en failure.
Por qué falló una línea: failure.code
Código	Significa	action	Qué hacer
invalid_player	La cuenta del jugador no existe, es de otra región o servidor, o falta o está mal un dato del jugador.	fix_and_retry	Corrige el ID, la región o el servidor y vuelve a comprar. Puedes comprobarlo antes con POST /player/validate.
not_eligible	La cuenta no puede recibir este producto (por ejemplo, un pase que no le corresponde).	do_not_retry	No reintentes el mismo producto en la misma cuenta.
quantity_not_supported	Este producto se compra de a una unidad por línea.	fix_and_retry	Envía una línea por unidad (quantity: 1).
price_changed	El precio cambió antes de completar la compra.	fix_and_retry	Consulta GET /catalog y vuelve a comprar.
out_of_stock	El producto no está disponible en este momento.	retry_later	Reintenta más tarde; GET /catalog te dice in_stock.
provider_unavailable	No se pudo procesar ahora: mantenimiento o una falla temporal.	retry_later	Reintenta más tarde (minutos u horas) con los mismos datos.
provider_rejected	La recarga fue rechazada y no se entregó, sin un motivo más preciso. También es el código de una línea entregada que después se reembolsó.	retry_later	Puedes reintentar una vez; si se repite, escribe a soporte con el reference_code.
cancelled	La línea se canceló antes de comprarse.	do_not_retry	Nada: el importe ya se devolvió.
unknown	No hay un motivo que permita decidir.	contact_support	Escribe a soporte con el reference_code.
Lee code y action; message (inglés) y message_es son para mostrar y pueden mejorar con el tiempo. Trata un código que no conoces como unknown: esta lista puede crecer dentro de v1. failure nunca incluye quién cumple el pedido, su mensaje, sus referencias ni costos.

Si un pedido falla: qué hacer
failed: no hay nada que pedir. La retención se libera sola y el importe completo vuelve a available_balance (refund.refunded: true). Nunca se te cobró, así que no hay nada que reembolsar. Lee failure.action antes de reintentar: retry_later, fix_and_retry (corrige antes el ID del jugador, la cantidad o el precio), do_not_retry o contact_support. Para reintentar, crea un pedido nuevo con una cabecera Idempotency-Key NUEVA (con la misma te devolvemos el pedido fallido).
refunded: la línea SÍ se entregó y se cobró, y después Central One te devolvió el importe como un crédito aparte (por ejemplo, cuando la entrega se revirtió). No se pide: ocurre de nuestro lado y te llega order.refunded.
Sigue en proceso mucho rato: algunas entregas tardan en confirmarse. Central One verifica la entrega hasta saber con certeza y recién ahí cierra la línea: completed (cobrada) o failed (liberada). Suele resolverse en minutos y puede tardar hasta un par de horas. Mientras tanto tu dinero queda retenido, no cobrado. No vuelvas a crear el mismo pedido mientras está en proceso: podrías recibirlo dos veces.
Gift cards y PIN: algunos códigos se emiten uno o dos minutos después de la compra. La línea sigue en proceso hasta que el código existe; cuando cierra, el código llega en el aviso order.delivered y en GET /orders/{id}/codes.
Se entregó pero al jugador no le llegó, o el código no funciona: escribe a soporte con el reference_code. Es el único caso que necesita a una persona.
Webhooks
En lugar de consultar, registra una URL en Integración → Webhooks y te hacemos un POST cuando una de tus órdenes se cierra, cambia tu saldo, o cambian los precios y el stock de tu catálogo. Consultar GET /orders/{id}, GET /balance y GET /catalog sigue funcionando y queda como respaldo.

Eventos
order.created	Se creó la orden. Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta. Todavía no trae resumen de líneas: léelas con GET /orders/{id}.
order.processing	Reservado para una orden que empieza a ejecutarse (estado "processing"). Hoy una orden pasa de confirmada directo a su estado final, así que este evento no se envía: sigue una orden con order.created y los eventos de cierre (entregada, entregada en parte, fallida).
order.delivered	La orden se entregó completa.
order.failed	No se entregó nada. El saldo se devolvió. No siempre es definitivo: si la entrega se confirma después, la misma orden puede recibir más tarde order.delivered (ver Reglas).
order.partially_delivered	Se entregaron unas líneas y otras no. Las no entregadas se devolvieron a tu saldo.
order.refunded	Una línea que ya estaba entregada se reembolsó: el importe volvió a tu saldo. Se envía la primera vez que se reembolsa una línea de la orden; GET /orders/{id} da el estado de cada línea.
order.cancelled	Reservado para una orden cancelada antes de ejecutarse (con la retención de tu saldo liberada). Hoy una orden que no se puede hacer se rechaza al crearla, y una que no se puede entregar termina en order.failed, así que este evento no se envía.
deposit.approved	Se acreditó un pago a tu saldo: un depósito que declaraste en el portal y Central One aprobó, un pago que Central One registró como recibido, o una recarga por la pasarela Zeno. Trae lo acreditado (credited_amount) y tu saldo disponible. rebate_amount es el bono acreditado con ese pago, si lo hubo; no lo sumes tú: balance.available ya incluye todo lo acreditado, y credited_amount es el pago. Un aviso por cada pago acreditado (un pago de Zeno hecho en dos partes son dos pagos y dos avisos). Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta.
deposit.rejected	Se rechazó un depósito que declaraste en el portal. Trae el motivo que también ves en el portal. Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta.
balance.credited	Central One te acreditó saldo con un ajuste manual (una corrección, una bonificación o un pago recibido por fuera del portal cargado como ajuste). Trae el monto, la categoría y, si fue un pago recibido por fuera, su referencia y su monto en la moneda original. Un pago acreditado nunca envía este: envía deposit.approved. Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta.
balance.low	Tu saldo disponible bajó del umbral que fijaste en Integración → Webhooks. Se envía una vez por cruce: se vuelve a armar cuando tu saldo regresa al umbral o más. Se revisa más o menos una vez por minuto. Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta.
product.price_changed	Cambió el precio de uno o más productos de tu catálogo. En lotes: como mucho una vuelta cada 5 minutos, hasta 200 productos por aviso, con tu propio precio (el mismo reseller_price de GET /catalog) y el anterior. Un precio que sube y vuelve a bajar dentro de la misma vuelta no envía nada. Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta.
product.stock_changed	Uno o más productos de tu catálogo se agotaron, volvieron a tener stock, o entraron o salieron de tu catálogo (activados, desactivados, o con el acceso dado o quitado). Mismos lotes que product.price_changed. Un cambio solo de la cantidad no lo envía: cruzar el cero, sí. Hay que pedirlo, y antes Central One tiene que activar los eventos nuevos para tu cuenta.
webhook.test	Se envía desde el portal para comprobar tu endpoint. No pertenece a ninguna orden.
Cuerpo
{
  "event_id": "00000000-0000-4000-8000-000000000001",
  "event": "order.partially_delivered",
  "version": "v1",
  "sequence": 12,
  "occurred_at": "2026-01-01T12:00:05Z",
  "order": {
    "reference_code": "CO-ORD-20260101-000001",
    "idempotency_key": "pedido-ejemplo-0001",
    "status": "partially_completed",
    "total_sale_amount": "25.9100",
    "currency": "USD",
    "created_at": "2026-01-01T12:00:00Z",
    "items": { "total": 2, "delivered": 1, "not_delivered": 1 },
    "codes": [
      {
        "id": "cccccccc-dddd-eeee-ffff-000000000000",
        "product_sku": "C1-00000001",
        "product_name": "Example gift card",
        "product_type": "gift_card",
        "quantity": 2,
        "codes": ["XXXX-XXXX-XXXX", "XXXX-XXXX-XXXX"]
      }
    ]
  }
}
Copiar
order.codes llega en order.delivered y order.partially_delivered: una entrada por cada línea entregada que tenga códigos (gift cards y PIN; una recarga directa no tiene, así que no aparece). Viene activado y puedes apagarlo en Integración → Webhooks. Un código es dinero: el mismo aviso puede llegar más de una vez, así que deduplica por event_id y protege los registros de tu servidor. Si lo apagas, pídelos con GET /orders/{id}/codes. El aviso no lleva IDs de jugador.

Cuerpos de los avisos de catálogo
// product.price_changed
{
  "event_id": "00000000-0000-4000-8000-000000000008",
  "event": "product.price_changed",
  "version": "v1",
  "sequence": 17,
  "occurred_at": "2026-01-01T20:00:00Z",
  "batch": { "part": 1, "parts": 1, "count": 1 },
  "products": [
    {
      "product_id": "00000000-0000-4000-8000-000000000009",
      "sku": "C1-00000001",
      "name": "Example gift card",
      "currency": "USD",
      "reseller_price": "9.8700",
      "previous_reseller_price": "10.1200",
      "in_stock": true,
      "previous_in_stock": true,
      "available_stock": null,
      "in_catalog": true,
      "previous_in_catalog": true,
      "price_updated_at": "2026-01-01T19:58:12Z"
    }
  ]
}

// product.stock_changed
{
  "event_id": "00000000-0000-4000-8000-000000000010",
  "event": "product.stock_changed",
  "version": "v1",
  "sequence": 18,
  "occurred_at": "2026-01-01T20:05:00Z",
  "batch": { "part": 1, "parts": 1, "count": 2 },
  "products": [
    {
      "product_id": "00000000-0000-4000-8000-000000000011",
      "sku": "C1-00000003",
      "name": "Example top-up 100",
      "currency": "USD",
      "reseller_price": "1.0500",
      "previous_reseller_price": "1.0500",
      "in_stock": false,
      "previous_in_stock": true,
      "available_stock": 0,
      "in_catalog": true,
      "previous_in_catalog": true,
      "price_updated_at": "2026-01-01T08:00:00Z"
    },
    {
      "product_id": "00000000-0000-4000-8000-000000000012",
      "sku": "C1-00000004",
      "name": "Example gift card 50",
      "currency": "USD",
      "reseller_price": null,
      "previous_reseller_price": "48.9000",
      "in_stock": false,
      "previous_in_stock": true,
      "available_stock": null,
      "in_catalog": false,
      "previous_in_catalog": true,
      "price_updated_at": null
    }
  ]
}
Copiar
product_id es el catalog_item_id con el que compras, y sku, name, currency, reseller_price, in_stock y available_stock significan exactamente lo mismo que en GET /catalog. Los campos previous_* son lo último que te avisamos. in_catalog: false significa que el producto salió de tu catálogo (reseller_price llega en null y ya no se puede comprar); previous_in_catalog: false, que acaba de entrar. Un lote de más de 200 productos llega en varios avisos (batch.part de batch.parts), cada uno completo por sí solo. Al suscribirte no llega nada por el estado actual: tómalo una vez de GET /catalog, y desde ahí recibes solo los cambios. Una vez por hora también comparamos contra tu catálogo entero, así que un cambio puede llegarte hasta una hora tarde, pero no se pierde. Cada aviso lleva solo lo que ya te muestra GET /catalog.

Cuerpos de los avisos de saldo
// deposit.approved
{
  "event_id": "00000000-0000-4000-8000-000000000003",
  "event": "deposit.approved",
  "version": "v1",
  "sequence": 13,
  "occurred_at": "2026-01-01T14:00:00Z",
  "deposit": {
    "reference_code": "CO-PAY-20260101-000001",
    "status": "approved",
    "source": "gateway",
    "method": "zeno",
    "network": null,
    "tx_hash": null,
    "external_reference": "ref-ejemplo-1",
    "amount": "250.0000",
    "currency": "USD",
    "created_at": "2026-01-01T14:00:00Z",
    "reviewed_at": "2026-01-01T14:00:00Z",
    "credited_amount": "250.0000",
    "rebate_amount": "0.0000"
  },
  "balance": { "available": "1250.0000", "currency": "USD" }
}

// deposit.rejected
{
  "event_id": "00000000-0000-4000-8000-000000000004",
  "event": "deposit.rejected",
  "version": "v1",
  "sequence": 14,
  "occurred_at": "2026-01-01T15:00:00Z",
  "deposit": {
    "reference_code": "CO-PAY-20260101-000002",
    "status": "rejected",
    "source": "reseller",
    "method": "binance_pay",
    "network": null,
    "tx_hash": null,
    "external_reference": "ref-ejemplo-2",
    "amount": "100.0000",
    "currency": "USD",
    "created_at": "2026-01-01T13:00:00Z",
    "reviewed_at": "2026-01-01T15:00:00Z",
    "reason": "El monto no coincide con el comprobante"
  }
}

// balance.credited
{
  "event_id": "00000000-0000-4000-8000-000000000005",
  "event": "balance.credited",
  "version": "v1",
  "sequence": 15,
  "occurred_at": "2026-01-01T16:00:00Z",
  "credit": {
    "id": "00000000-0000-4000-8000-000000000006",
    "amount": "250.0000",
    "currency": "USD",
    "category": "offline_payment",
    "created_at": "2026-01-01T16:00:00Z",
    "payment": {
      "kind": "transferencia",
      "reference_number": "ref-ejemplo-3",
      "external_amount": "250.00",
      "external_currency": "USD"
    }
  },
  "balance": { "available": "1500.0000", "currency": "USD" }
}

// balance.low
{
  "event_id": "00000000-0000-4000-8000-000000000007",
  "event": "balance.low",
  "version": "v1",
  "sequence": 16,
  "occurred_at": "2026-01-01T19:00:00Z",
  "balance": { "available": "45.0000", "threshold": "100.0000", "currency": "USD" }
}
Copiar
Los montos son texto con 4 decimales, como en el resto de la API (external_amount, en la moneda original, lleva 2). deposit.source es reseller (lo declaraste en el portal), central_one (Central One registró un pago que recibió) o gateway (Zeno); deposit.method es binance_pay, usdt_onchain, bank_transfer, other o zeno. credit.category es offline_payment, correction, promotion, chargeback u other, y credit.payment es null cuando el ajuste no es un pago recibido por fuera del portal. balance.available es tu saldo disponible justo después de ese movimiento, la misma cifra que GET /balance en ese momento. Ningún aviso lleva el nombre, el teléfono, la cédula ni el banco del pagador, ni notas internas. Estos avisos solo existen si los marcas, y solo te llegan cuando Central One activa los eventos nuevos para tu cuenta; antes de eso no se envían y se cierran a la hora, para que no lleguen todos de golpe.

Cabeceras
X-CentralOne-Event-Id	El mismo valor que event_id. Deduplica por él.
X-CentralOne-Timestamp	Segundos Unix del envío. Es parte de lo firmado.
X-CentralOne-Signature	sha256=HMAC-SHA256(secreto, timestamp + "." + cuerpo crudo), en hexadecimal.
X-CentralOne-Signature-Previous	Solo durante las 24 horas siguientes a rotar el secreto: la misma firma calculada con el secreto anterior, para que despliegues el nuevo sin perder avisos.
X-CentralOne-Event	El nombre del evento, p. ej. order.delivered. El mismo valor que event en el cuerpo.
X-CentralOne-Delivery-Attempt	1 en el primer intento, 2 en el primer reintento, y así.
Verificar la firma
// Node.js
import { createHmac, timingSafeEqual } from "node:crypto";

function esDeCentralOne(secreto, timestamp, cuerpoCrudo, firma) {
  const esperada = "sha256=" + createHmac("sha256", secreto)
    .update(`${timestamp}.${cuerpoCrudo}`)
    .digest("hex");
  const a = Buffer.from(esperada);
  const b = Buffer.from(firma);
  return a.length === b.length && timingSafeEqual(a, b);
}
Copiar
// PHP
function esDeCentralOne($secreto, $timestamp, $cuerpoCrudo, $firma) {
  $esperada = "sha256=" . hash_hmac("sha256", $timestamp . "." . $cuerpoCrudo, $secreto);
  return hash_equals($esperada, $firma);
}
// $cuerpoCrudo = file_get_contents("php://input");
// $timestamp   = $_SERVER["HTTP_X_CENTRALONE_TIMESTAMP"];
// $firma       = $_SERVER["HTTP_X_CENTRALONE_SIGNATURE"];

# Python
import hashlib, hmac

def es_de_central_one(secreto: str, timestamp: str, cuerpo_crudo: bytes, firma: str) -> bool:
    mac = hmac.new(secreto.encode(), timestamp.encode() + b"." + cuerpo_crudo, hashlib.sha256)
    return hmac.compare_digest("sha256=" + mac.hexdigest(), firma)
Copiar
Reglas
Firma el cuerpo CRUDO tal como llega, antes de interpretarlo. Volver a serializar el JSON cambia los bytes y la firma deja de coincidir.
Rechaza los avisos con un timestamp de más de 5 minutos. El timestamp va dentro de la firma para que un aviso capturado no se pueda reenviar después.
Responde cualquier 2xx en menos de 10 segundos. Haz el trabajo después de responder: un endpoint lento cuenta como fallo.
La entrega es AL MENOS UNA vez, no exactamente una. El mismo event_id puede llegar dos veces: procésalo una sola.
Si tu endpoint falla, reintentamos con esperas crecientes y algo aleatorias (alrededor de 5 y 25 minutos, después 2 horas, y luego 10 horas dos veces) y abandonamos a los 6 intentos. Un Retry-After en un 429 o 503 se respeta, hasta una hora. Puedes reenviar cualquier aviso desde el portal o con POST /webhooks/deliveries/{id}/replay.
El aviso sale apenas cambia la orden: por lo general en unos pocos segundos, más lo que tarde tu servidor en responder. Si ese envío inmediato no se puede hacer, lo envía una tarea que corre más o menos una vez por minuto, así que en el peor caso espera alrededor de un minuto. Los reintentos tras un fallo siguen las esperas de arriba. No uses los webhooks como única fuente de verdad: GET /orders/{id} es el respaldo.
El aviso se envía cuando la orden se CIERRA (entregada, entregada en parte o fallida), por lo general unos pocos segundos después del cierre (alrededor de un minuto como mucho). Algunas órdenes pueden seguir en proceso durante horas (por ejemplo, algunos pases semanales o mensuales), y en el modo por defecto no hay ningún evento intermedio: no llega nada hasta que se cierra. Mientras tanto, GET /orders/{id} te dice en qué estado está.
order.failed no siempre es definitivo. Si la entrega se confirma después del reembolso, la misma orden puede recibir más tarde order.delivered, y se cobra de nuevo. Quédate siempre con el ÚLTIMO estado de cada orden (el mayor sequence, cuando viene), deduplica por event_id y, ante la duda, consulta GET /orders/{id}: es la fuente de verdad.
El orden no está garantizado. Cuando los eventos nuevos están activados para tu cuenta, cada aviso trae los campos version y sequence (hasta entonces los avisos conservan su forma original: no los exijas). El número sequence crece con cada cambio de estado de la orden: guarda el mayor que procesaste por orden e ignora lo menor. Un order.processing tardío nunca debe pisar un order.delivered.
order.failed, order.partially_delivered, order.cancelled y order.refunded traen, cuando los eventos nuevos están activados para tu cuenta, el mismo refund y failure que GET /orders/{id}, y además lines: una entrada por línea con id, product_sku, status, refund y failure. Los avisos con su forma original no los traen: no los exijas.
En los avisos de saldo, GET /balance es la fuente de verdad. sequence crece en todos tus avisos: si dos avisos de saldo llegan desordenados, el de sequence mayor trae el balance.available más reciente. Acredita a tu propio cliente a partir de deposit.approved o balance.credited usando event_id como llave de idempotencia, nunca a partir de balance.available.
Rota el secreto sin cortes: rota en el portal, despliega el secreto nuevo y, mientras no esté desplegado, verifica con la cabecera X-CentralOne-Signature-Previous y tu secreto anterior. El secreto anterior deja de firmar a las 24 horas, o cuando lo revocas.
Diagnóstico: 'la firma no coincide' casi siempre es un cuerpo re-serializado o un secreto recortado; 'HTTP 4xx' significa que tu servidor lo rechazó, y el historial muestra el estado de cada intento; 'no llega nada' significa que el webhook está pausado, el evento no está marcado, o el envío todavía no está activado para tu cuenta (el portal lo dice). Revisa el historial en Integración → Webhooks, o GET /webhooks/deliveries.
Para tiendas y bots: confirma primero (2xx) y encola el trabajo después. Usa event_id como llave de idempotencia de tu propia acción (acreditar al cliente, marcar el pedido como enviado) y guarda el mayor sequence por orden. Tu integración nunca debería actuar sobre un aviso sin poder releer la orden con GET /orders/{id}. El aviso no trae ese id (un UUID): guárdalo de la respuesta 201 al crear la orden, o recorre GET /orders hasta dar con ese reference_code (la lista no filtra por referencia; cada orden trae su id y su reference_code).
La URL tiene que ser https, en el puerto 443 u 8443, y con un dominio público. Las redirecciones no se siguen, y las direcciones de redes privadas se rechazan. Tiene que ser TU servidor: una dirección del propio portal de Central One (como la URL base de la API, que es donde llamas a la API) se rechaza, porque ahí no hay nada que reciba los avisos.
Lo que esta versión no hace
Dicho de frente para que nadie lo descubra a mitad de una integración.

No hay modo sandbox. No existe todavía una llave de prueba con saldo ficticio: cualquier pedido contra esta API mueve saldo real.
La entrega es automática, pero no siempre instantánea: empieza en cuanto llega el pedido, y algunos pedidos tardan más que otros. Muestra "en proceso" y actualízalo cuando llegue el aviso de pedido cerrado, en lugar de prometer un plazo.
No hay endpoint de cancelación ni de reembolso. Un pedido fallido no lo necesita: su retención se libera sola. Cualquier otro caso se gestiona por soporte (ver "Si un pedido falla" en Estados).
No hay widget ni snippet para incrustar. La integración es servidor a servidor.
Soporte
Al reportar un problema, incluye: el X-Request-Id de la respuesta, la hora aproximada con zona horaria, el endpoint, y el reference_code si es sobre un pedido.

Nunca envíes tu llave de API
Ni completa ni parcial, ni a soporte ni a nadie que te la pida. Soporte no la necesita y de todos modos no puede leerla: solo se guarda su huella. Quien te la pida no es Central One.
