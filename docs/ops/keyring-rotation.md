# Rotación de `PLAYNEX_DATA_KEYRING` y respaldo fuera del servidor

> Runbook operativo (AC-S5). **Nunca** pegar claves reales en este documento,
> commits, chat, tickets ni logs. Solo se documentan nombres, comandos y
> procedimientos; los valores viven en el gestor de secretos del DEV o en
> archivos `0600` fuera del repo.

## Contrato del keyring (único lector: `src/lib/crypto/data-keyring.ts`)

```
base64( [u8 versión activa] + N × ( [u8 versión] + 32 bytes de clave AES-256 ) )
```

- La versión activa (primer byte) es la que cifra contenido nuevo; las versiones
  restantes quedan solo para descifrar y verificar.
- Cada versión debe ser única (`1..255`); el parser rechaza duplicados, bytes
  faltantes o `base64` inválido (`KEYRING_INVALID`).
- El blob cifrado (`.cursor`/design, `scripts/keyring-blob.mjs`) es:
  `1 byte versión de layout (=1) | 12 bytes nonce | ciphertext | 16 bytes tag`.
  **El primer byte del blob es la versión de layout, no la versión de clave**;
  por eso `scripts/keyring-rotate.mjs` prueba las claves del keyring y nunca
  infiere la versión de clave leyendo el blob.
- `contentHashKey()` usa **siempre la versión 1** (`src/features/admin/infra/crypto.ts`).
  La versión 1 **no se retira** mientras existan `content_hash` o columnas
  cifradas que aún la referencien; la versión activa puede avanzar a 2+ sin
  eliminar la 1.
- Columnas cifradas con este keyring:
  - `deliveries.content_enc` (bytea, JSON UTF-8)
  - `stock_units.payload_enc` (bytea, texto UTF-8)
  - `payment_method_credentials.value_enc` (bytea, texto UTF-8)

## Respaldo del keyring — opciones A/B/C (postura: A recomendada)

El keyring es tan crítico como la base de datos: sin él los blobs cifrados no se
pueden descifrar. La copia actual conocida en el VPS
(`docs/ops/despliegue-1.md`, `/root/playnex-secrets/PLAYNEX_DATA_KEYRING.despliegue-1.env`)
es **staging local**, no un backup off-server.

| Opción | Control | RPO/RTO | Esfuerzo / costo cualitativo | Dependencias | Restauración |
|---|---|---|---|---|---|
| **A (recomendada)** | Dos copias cifradas en gestor de secretos/password manager fuera del VPS, con control de acceso y auditoría | Mejor (copias inmediatas; RPO/RTO dependen del gestor) | Bajo-medio; costo según gestor `[NO VERIFICADO]` | Cuenta/gestor del DEV, MFA y roles de acceso | Descargar keyring cifrado en proceso aislado y descifrar un blob de prueba |
| **B** | Medio offline/air-gapped cifrado (USB/almacén con cifrado propio), copias rotadas | Depende de la periodicidad de copia; RTO manual | Medio; costo de custodia física/medio `[NO VERIFICADO]` | Custodia y procedimiento de acceso del DEV | Restaurar copia offline en máquina aislada y verificar blob de prueba |
| **C** | Solo copia local del VPS (`/root/playnex-secrets/...`) | Se pierde con el disco/VPS; no es backup off-server | Ninguno | El mismo VPS | No aplica como recuperación ante pérdida del servidor |

**Regla de oro:** guardar el keyring **separado** del dump de la base de datos
(nunca en el mismo bucket/carpeta/archivo), y nunca en el repo. La copia debe
permitir una **prueba de recuperación** verificable: en un proceso aislado,
descifrar un blob de prueba con `decodeKeyringBlob` y comprobar que el plaintext
esperado coincide (sin imprimir la clave ni el plaintext real).

**Herramienta/gestor concreto del DEV:** `[NO VERIFICADO]` — queda como casilla
del DEV elegir y declarar el gestor/medio (A o B) antes de go-live. El agente no
crea cuentas, no sube claves ni lee secretos de producción.

## Generación de una versión nueva y armado del keyring combinado

1. Generar 32 bytes aleatorios **sin imprimirlos** en pantalla; escribir directo
   a un archivo temporal con permisos restrictivos (o al gestor de secretos):

   ```bash
   umask 077
   openssl rand -base64 32 > /tmp/playnex-key-vN.b64
   chmod 600 /tmp/playnex-key-vN.b64
   ```

2. Verificar el largo (debe ser 32 bytes) sin mostrar el valor:

   ```bash
   node -e 'const b=Buffer.from(require("fs").readFileSync("/tmp/playnex-key-vN.b64","utf8").trim(),"base64"); if (b.length!==32) process.exit(1); console.log("longitud_ok")'
   ```

3. Armar el blob combinado **nueva activa + viejas** con un proceso que lea la
   variable/archivo existente y la nueva clave, y escriba el resultado
   directamente en el gestor/archivo de destino (no a stdout en una terminal
   compartida, ni a historial). Formato:

   ```text
   [N] [N][32 bytes nueva] [old active][32 bytes vieja] [otras versiones viejas...]
   ```

   Ejemplo local seguro (stdout a archivo `0600`, sin eco en consola):

   ```bash
   node --input-type=module \
     -e 'import {readFileSync,writeFileSync} from "node:fs"; const cur=Buffer.from(readFileSync("/ruta/al/keyring.env","utf8").trim().split("=").slice(1).join("="),"base64"); const nueva=Buffer.from(readFileSync("/tmp/playnex-key-vN.b64","utf8").trim(),"base64"); if(nueva.length!==32) throw new Error("clave nueva invalida"); const activa=cur[0]; const version=activa+1; if(version>255) throw new Error("sin versiones"); const entradas=cur.subarray(1); writeFileSync("/tmp/playnex-keyring-combinado.b64", Buffer.concat([Buffer.from([version,nueva]),entradas]).toString("base64"), {mode:0o600});' 2>&1
   ```

   Ajustar ruta/versión según la copia vigente; **no** guardar el resultado en el
   repo ni pegarlo en chat. Verificar la versión activa resultante y que la vieja
   versión 1 siga presente mientras haya `content_hash`.

4. Desplegar `PLAYNEX_DATA_KEYRING` combinado en Dokploy (panel de variables de
   la app) o en `.env.local` del entorno correspondiente, sin imprimir el valor.
   El keyring **combinado** debe quedar activo en todas las instancias antes de
   ejecutar el re-cifrado; si algo falla, permite seguir descifrando con viejas.

## Secuencia de rotación (con la app ya leyendo el keyring combinado)

Usar siempre la base correcta (`DATABASE_URL`) y el keyring combinado
(`PLAYNEX_DATA_KEYRING`); el script nunca lee claves/DSN por argv y no imprime
secretos ni plaintext. Script: `npm run keyring:rotate -- <modo>` o
`node scripts/keyring-rotate.mjs <modo>`.

1. **Dry-run** (solo lectura; reporta por tabla `total`, `active`, `old`,
   `updated=0`, `corrupt`):

   ```bash
   npm run keyring:rotate -- --dry-run
   ```

   Si `corrupt > 0`, **detenerse**: hay blobs que no descifran con ninguna clave
   del keyring; el comando sale no-cero y no se debe continuar hasta investigar
   (backup/dump previo y revisión de datos; no borrar filas).

2. **Apply** (re-cifra solo blobs que descifran con clave vieja; lotes keyset con
   transacción por lote, nonce nuevo, preserva plaintext exacto y no cambia otras
   columnas; una fila corrupta no se toca y hace fallar el comando):

   ```bash
   npm run keyring:rotate -- --apply
   ```

   Es idempotente: una segunda corrida debe reportar `updated=0 old=0`.

3. **Verify** (exige que todas las filas no nulas de las 3 columnas descifren
   con la clave activa; reporta `old_references=0` y `corrupt=0`; sale no-cero
   si queda alguna referencia vieja o corrupta):

   ```bash
   npm run keyring:rotate -- --verify
   ```

4. **Retirar la clave vieja** solo cuando `--verify` esté verde
   (`old_references=0`, `corrupt=0`) y, si la vieja incluye la versión 1 con
   `content_hash`, solo cuando ya no existan `content_hash` que dependan de ella.
   Publicar el keyring sin la versión retirada en Dokploy/`.env.local` (sin
   imprimir el valor) y reiniciar/redeplegar la app. Volver a correr
   `--verify` con el keyring final.

## Rollback

- Si falla `--apply` o `--verify`: **no** retirar la clave vieja. El keyring
  combinado (nueva activa + viejas) sigue desplegado y permite descifrar tanto
  blobs nuevos como viejos; corregir la causa (fila corrupta, DB, etc.) y
  reintentar `--dry-run → --apply → --verify` sin pérdida.
- Si se desplegó un keyring sin una versión todavía referenciada, volver al
  keyring combinado anterior (misma variable en Dokploy/`.env.local`) y
  redeplegar; no se pierden datos porque los blobs no se tocaron.
- Restauración del keyring: descargar la copia off-server (A o B) al entorno
  aislado, verificar formato con `parseKeyringEnv` y probar descifrar un blob de
  prueba con `decodeKeyringBlob`; nunca imprimir el valor ni subirlo al repo.

## Prueba de recuperación (aislada)

En una máquina/proceso aislado (sin acceso a la DB de producción), con una copia
off-server del keyring y un blob cifrado de prueba (creado para el ejercicio):

1. Confirmar que el keyring restaurado pasa el parseo de 32 bytes por versión y
   versión activa presente.
2. Descifrar el blob de prueba y comparar contra el plaintext esperado **sin
   imprimir** clave ni plaintext.
3. Registrar fecha, responsable y resultado OK/FALLA en el gestor/bitácora del
   DEV (nunca el valor de la clave).

## Pruebas automáticas

```bash
npm run test:keyring
```

Incluye el test de `scripts/keyring-rotate.test.mjs` (claves efímeras, base
efímera local): dry-run sin escritura, apply con plaintext exacto y nonce nuevo,
idempotencia, verify con `old_references=0`, fila corrupta que falla sin
actualizar ni filtrar secretos/DSN/plaintext.
