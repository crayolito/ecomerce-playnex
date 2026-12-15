"use client";

import { useEffect, useState } from "react";
import type { OrderStateView } from "./contract";
import {
  startOrderStatusPoll,
  type OrderStatusResult,
} from "./order-status-poller";
import { clearPendingOrderIfToken } from "./pending-order-storage";

export type OrderStatusState = {
  data: OrderStateView;
  errorCode: string | null;
  /** `true` mientras el último poll terminó en error. */
  isStale: boolean;
};

/**
 * Face de datos de `/pedido/[token]`: RSC entrega el estado inicial y el hook
 * refresca cada 5 s (AC-SF-14). El componente no hace `fetch`.
 */
export function useOrderStatus(
  token: string,
  initial: OrderStateView,
): OrderStatusState {
  const [data, setData] = useState<OrderStateView>(initial);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    const apply = (result: OrderStatusResult) => {
      if (result.data) {
        setData(result.data);
        setErrorCode(null);
        if (result.data.order.status !== "pending_payment") {
          clearPendingOrderIfToken(token);
        }
        return;
      }
      if (result.errorCode === "ORDER_NOT_FOUND") {
        clearPendingOrderIfToken(token);
      }
      setErrorCode(result.errorCode);
    };

    return startOrderStatusPoll({ token, fetchImpl: fetch, onResult: apply });
  }, [token]);

  return { data, errorCode, isStale: errorCode !== null };
}
