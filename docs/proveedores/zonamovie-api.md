API pública
Automatiza tu venta: crea y renueva líneas o gestiona tu red desde tu tienda, un bot o tu propio sistema.

Nueva clave
Tus claves
Todavía no hay claves.

Cómo usarla
Envía la clave en la cabecera X-API-Key. Las respuestas son JSON. Los errores traen un campo «detail» con el motivo.

curl -H "X-API-Key: ak_…" https://zone593.com:2096/api/v1/public/me

curl -X POST -H "X-API-Key: ak_…" -H "Content-Type: application/json" \
     -d '{"plan_id": 3}' https://zone593.com:2096/api/v1/public/lines
Método	Ruta	Permiso	Qué hace
GET	/me	—	Tu usuario, saldo y permisos de la clave
GET	/plans	plans:read	Planes disponibles con su precio en créditos y sus bouquets ("bouquets": [{id, name}], los que puedes elegir al crear la línea); "is_trial": true marca los planes de prueba (para crear demos)
GET	/lines?status=active&expiring_days=7	lines:read	Líneas de tu red con notas y contacto. Filtros: status (active, expired, disabled, banned, trial), expiring_days, username (exacto), owner_id (un dueño de tu red; con clave de administrador, cualquiera), page (desde 1) y per_page (máx. 200)
GET	/lines/{id}	lines:read	Usuario, contraseña, servidor, enlaces M3U/EPG y bouquets ("bouquets": [{id, name}]) de una línea. Exige el permiso «Ver credenciales de líneas» y cuenta para el tope de contraseñas por hora
GET	/lines/{id}?credentials=false	lines:read	La ficha de la línea sin la contraseña ni los enlaces que la llevan (con servidor y bouquets). No exige el permiso de credenciales, no cuenta para el tope por hora y no queda como revelación en la auditoría
POST	/lines	lines:create	Crear una línea: {"plan_id": 3}; opcionales: username, password, bouquet_ids (dentro del plan; sin él, todos los del plan), notes, contact_email, contact_phone y owner_id (solo administradores). Para un demo, usa el plan_id de un plan de prueba. Usuario y contraseña se generan si no los envías; si tu nivel no puede elegirlos, los que envíes se ignoran y se generan: guarda siempre los que vienen en la respuesta. Sin el permiso «Ver credenciales de líneas», si la contraseña la genera el sistema responde 403 antes de cobrar (la línea no se podría entregar). Acepta Idempotency-Key
POST	/lines/{id}/renew	lines:renew	Renovar con el plan de la línea, o con {"plan_id": N} otro plan activo (la línea pasa a él). Una prueba no se renueva: se convierte. Una línea baneada responde 409 antes de cobrar (levanta el baneo primero). Acepta Idempotency-Key
POST	/lines/{id}/convert	lines:renew	Convertir una prueba en línea de pago: {"plan_id": N} (plan de pago) y, opcional, "bouquet_ids" (dentro del plan; sin ellos, todos los del plan). Vence según el plan desde hoy y conserva usuario y contraseña. Una línea baneada responde 409 antes de cobrar. Acepta Idempotency-Key
PATCH	/lines/{id}	lines:edit	Cambiar la contraseña con "password" o con {"regenerate_password": true} (la única forma con contraseñas automáticas; no las dos juntas; sin el permiso «Ver credenciales de líneas», regenerar responde 403 sin cambiar nada), activar/desactivar (is_active), notes, contact_email y contact_phone. El vencimiento solo cambia renovando. El usuario de la línea no se cambia por la API: un "username" distinto del actual responde 403
PUT	/lines/{id}/bouquets	lines:edit	Cambiar los bouquets de la línea: {"bouquet_ids": [1, 2]} (al menos uno; un revendedor solo entre los del plan de la línea). Devuelve los que quedaron
POST	/lines/{id}/ban	lines:edit	Banear o levantar el baneo: {"banned": true, "reason": "…"} o {"banned": false}. Banear corta sus conexiones; un revendedor no levanta los baneos de la administración ni del sistema (403)
GET	/resellers	resellers:read	Sub-resellers de tu red
POST	/resellers	resellers:create	Crear un sub-reseller (sin saldo): {"username": "…", "password": "…"} (mínimo 10 caracteres). "approval_status" indica si espera la aprobación de la administración
POST	/resellers/{id}/credits	credits:transfer	Transferir créditos: {"amount": 50}. Acepta Idempotency-Key
GET	/credits	credits:read	Saldo y movimientos de créditos
Crear y renovar descuentan créditos con las mismas reglas que el panel (saldo, cuota de pruebas, tope de ventas): paga el dueño de la llave, también cuando opera las líneas de su red. Si superas el límite por minuto, la respuesta es 429 con la cabecera Retry-After.

Idempotency-Key: en lo que cobra (crear, renovar, convertir y transferir) envía la cabecera con un valor único por operación; un reintento con el mismo valor durante 10 minutos devuelve la misma respuesta sin volver a cobrar. Si el cuerpo de POST /lines o PATCH /lines/{id} trae campos que no se usan, la respuesta los lista en «ignored_fields».