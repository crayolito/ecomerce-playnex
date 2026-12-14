/** Tipos del stub de `next/cache` usado por los tests de Server Actions. */

export declare const revalidatedPaths: string[];
export declare function resetRevalidations(): void;
export declare function revalidatePath(path: string): void;
export declare function revalidateTag(): void;
export declare function unstable_cache<T extends (...args: never[]) => Promise<unknown>>(
  callback: T,
  keyParts?: string[],
  options?: { revalidate?: number | false; tags?: string[] },
): T;
export declare function updateTag(): void;
export declare function refresh(): void;
