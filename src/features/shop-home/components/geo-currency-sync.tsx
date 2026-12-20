"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { isInsideBolivia } from "@/lib/currency/bolivia-boundary";
import {
  GEO_COUNTRY_COOKIE,
  GEO_COUNTRY_COOKIE_MAX_AGE_SEC,
  type GeoCountryCookie,
} from "@/lib/currency/geo-cookie";

const GEOLOCATION_OPTIONS: PositionOptions = {
  timeout: 8000,
  maximumAge: 86_400_000,
};

function writeGeoCountryCookie(value: GeoCountryCookie): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${GEO_COUNTRY_COOKIE}=${value}; Path=/; Max-Age=${GEO_COUNTRY_COOKIE_MAX_AGE_SEC}; SameSite=Lax${secure}`;
}

/**
 * Pide ubicación al navegador una sola vez cuando el servidor no pudo resolver
 * el país (sin cookie de moneda/geo y sin país por IP). Con las coordenadas
 * decide BO u OTHER y refresca la página para que el server re-resuelva la
 * moneda. Si el navegador no soporta geolocalización no escribe nada; si el
 * usuario rechaza o falla, marca OTHER para no volver a preguntar.
 */
export function GeoCurrencySync({ shouldPrompt }: { shouldPrompt: boolean }) {
  const router = useRouter();
  const startedRef = useRef(false);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!shouldPrompt || startedRef.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    startedRef.current = true;

    const finalize = (value: GeoCountryCookie) => {
      if (doneRef.current) return;
      doneRef.current = true;
      writeGeoCountryCookie(value);
      router.refresh();
    };

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          finalize(
            isInsideBolivia(
              position.coords.latitude,
              position.coords.longitude,
            )
              ? "BO"
              : "OTHER",
          );
        },
        () => {
          finalize("OTHER");
        },
        GEOLOCATION_OPTIONS,
      );
    } catch {
      finalize("OTHER");
    }
  }, [shouldPrompt, router]);

  return null;
}
