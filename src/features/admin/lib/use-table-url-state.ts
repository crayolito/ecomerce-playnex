"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useTransition } from "react";
import {
  parseTableSearchParams,
  serializeTableSearchParams,
  tableSearchParamsEqual,
  type TableSortDir,
  type TableUrlState,
} from "./table-search-params";

/**
 * Estado de tabla anclado a searchParams.
 * replace (no push) para no apilar historial en cada tecla/filtro.
 */
export function useTableUrlState(): {
  state: TableUrlState;
  setState: (patch: Partial<TableUrlState>) => void;
  isPending: boolean;
} {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const state = useMemo(
    () => parseTableSearchParams(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );

  const setState = useCallback(
    (patch: Partial<TableUrlState>) => {
      const nextState: TableUrlState = {
        ...state,
        ...patch,
        facets: patch.facets ?? state.facets,
      };
      const current = new URLSearchParams(searchParams.toString());
      const next = serializeTableSearchParams(nextState, current);
      if (tableSearchParamsEqual(current, next)) return;
      const qs = next.toString();
      startTransition(() => {
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    },
    [state, searchParams, pathname, router],
  );

  return { state, setState, isPending };
}

export type { TableSortDir, TableUrlState };
