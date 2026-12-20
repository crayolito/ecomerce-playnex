import {
  MICHI_AVATAR_SRCS,
  pickMichiAvatar,
  type MichiAvatarSrc,
} from "./michi-avatars";

const PRESET_SET = new Set<string>(MICHI_AVATAR_SRCS);

/** true solo si el valor pertenece a la allowlist de presets `/michis/michiN.jpg`. */
export function isMichiAvatarPreset(value: unknown): value is MichiAvatarSrc {
  return typeof value === "string" && PRESET_SET.has(value);
}

/**
 * Avatar visible para una persona: usa el preset persistido si es válido y,
 * si es `null` (o un valor legado fuera de la allowlist), cae al michi estable
 * derivado de la semilla (nunca aleatorio en render SSR/cliente).
 */
export function resolveUserAvatar(
  avatar: string | null | undefined,
  seed: string,
): MichiAvatarSrc {
  if (isMichiAvatarPreset(avatar)) return avatar;
  return pickMichiAvatar(seed);
}
