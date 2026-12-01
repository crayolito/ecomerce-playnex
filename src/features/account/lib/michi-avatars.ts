/** Avatares default (michis) — única fuente para presets y fallback sin foto. */
export const MICHI_AVATAR_SRCS = [
  "/michis/michi1.jpg",
  "/michis/michi2.jpg",
  "/michis/michi3.jpg",
  "/michis/michi4.jpg",
  "/michis/michi5.jpg",
  "/michis/michi6.jpg",
  "/michis/michi7.jpg",
  "/michis/michi8.jpg",
  "/michis/michi9.jpg",
  "/michis/michi10.jpg",
] as const;

export type MichiAvatarSrc = (typeof MICHI_AVATAR_SRCS)[number];

/** Elección estable a partir de una semilla (evita mismatch SSR/cliente). */
export function pickMichiAvatar(seed: string): MichiAvatarSrc {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash + seed.charCodeAt(i) * (i + 1)) % MICHI_AVATAR_SRCS.length;
  }
  return MICHI_AVATAR_SRCS[hash] ?? MICHI_AVATAR_SRCS[0];
}

/** Random real (solo en handlers cliente: p. ej. al quitar una foto subida). */
export function randomMichiAvatar(): MichiAvatarSrc {
  const index = Math.floor(Math.random() * MICHI_AVATAR_SRCS.length);
  return MICHI_AVATAR_SRCS[index] ?? MICHI_AVATAR_SRCS[0];
}
