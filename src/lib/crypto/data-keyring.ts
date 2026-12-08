import "server-only";
import { CONFIG_MISSING, KEYRING_INVALID } from "../errors/codes";
import { BusinessError } from "../errors/problem";

/**
 * Cargador server-only ÚNICO del keyring de datos (AC-E3, AC-E15).
 *
 * Contrato de `PLAYNEX_DATA_KEYRING` (operativo, NO VERIFICADO contra material
 * real: la clave la aporta/rota el DEV en Dokploy o `.env.local`):
 *
 *   base64( [u8 versión activa] + N × ( [u8 versión] + 32 bytes de clave AES-256 ) )
 *
 * - La primera clave debe ser distinta por despliegue/tienda.
 * - El byte de versión permite rotar: lo nuevo se cifra con la activa y lo
 *   viejo se descifra con la versión que corresponda.
 * - NUNCA se genera, deriva ni persiste la clave desde código.
 * - Ningún valor del keyring viaja en errores, logs, audit ni DTO.
 */

const KEY_LENGTH = 32;
const ENTRY_LENGTH = 1 + KEY_LENGTH;
const MAX_VERSION = 255;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export type DataKey = { version: number; key: Buffer };

type ParsedKeyring = { activeVersion: number; keys: Map<number, Buffer> };

let cached: { raw: string; parsed: ParsedKeyring } | null = null;

function invalidKeyring(): never {
  // Detalle fijo: jamás el valor recibido ni su longitud.
  throw new BusinessError(KEYRING_INVALID);
}

function isNodeBuffer(value: unknown): value is Buffer {
  return Buffer.isBuffer(value);
}

function parse(raw: string): ParsedKeyring {
  const value = raw.trim();
  if (!value || value.length % 4 !== 0 || !BASE64_RE.test(value)) {
    return invalidKeyring();
  }
  const blob = Buffer.from(value, "base64");
  if (blob.length < 1 + ENTRY_LENGTH) return invalidKeyring();
  if ((blob.length - 1) % ENTRY_LENGTH !== 0) return invalidKeyring();

  const activeVersion = blob[0];
  if (activeVersion < 1 || activeVersion > MAX_VERSION) return invalidKeyring();

  const keys = new Map<number, Buffer>();
  for (let offset = 1; offset < blob.length; offset += ENTRY_LENGTH) {
    const version = blob[offset];
    if (version < 1 || version > MAX_VERSION || keys.has(version)) {
      return invalidKeyring();
    }
    keys.set(version, Buffer.from(blob.subarray(offset + 1, offset + ENTRY_LENGTH)));
  }
  if (!keys.has(activeVersion)) return invalidKeyring();
  return { activeVersion, keys };
}

function loadKeyring(): ParsedKeyring {
  const raw = process.env.PLAYNEX_DATA_KEYRING ?? "";
  if (!raw.trim()) {
    throw new BusinessError(CONFIG_MISSING);
  }
  if (cached && cached.raw === raw) return cached.parsed;
  const parsed = parse(raw);
  cached = { raw, parsed };
  return parsed;
}

/** Versión de clave con la que se cifra contenido nuevo. */
export function getActiveKeyVersion(): number {
  return loadKeyring().activeVersion;
}

/** Keyring completo (versiones disponibles) para descifrar con rotación. */
export function getKeyringVersions(): number[] {
  return [...loadKeyring().keys.keys()];
}

function copyKey(key: Buffer | undefined): Buffer {
  if (!isNodeBuffer(key)) return invalidKeyring();
  return Buffer.from(key);
}

/** Clave activa (copia: el caller no puede mutar el keyring en memoria). */
export function getActiveKey(): Buffer {
  const keyring = loadKeyring();
  return copyKey(keyring.keys.get(keyring.activeVersion));
}

/** Clave de una versión puntual; versión inexistente → KEYRING_INVALID. */
export function getKeyByVersion(version: number): Buffer {
  if (!Number.isInteger(version) || version < 1 || version > MAX_VERSION) {
    return invalidKeyring();
  }
  return copyKey(loadKeyring().keys.get(version));
}
