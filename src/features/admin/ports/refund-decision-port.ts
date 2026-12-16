/**
 * Contrato de decisión de reembolsos (AC-ORD-8/9/9b/10). PURO: sin `pg`,
 * `next/*` ni `server-only`. La ejecución (lock, prorrateo, ledger, outbox y
 * audit de dinero) es de Pagos; Admin solo dispara dentro de su TX.
 */

export type RefundApproveInput = {
  refundId: string;
  actorUserId: string;
  destination: "wallet" | "original_method";
  externalRef?: string | null;
  ip: string | null;
  correlationId?: string | null;
};

export type RefundApproveOutcome = {
  refundId: string;
  status: "approved" | "done";
  destination: "wallet" | "original_method";
  credited: boolean;
};

export type RefundRejectInput = {
  refundId: string;
  actorUserId: string;
  reason: string;
  ip: string | null;
  correlationId?: string | null;
};

export type RefundRejectOutcome = {
  refundId: string;
  status: "rejected";
};

export type RefundMarkDoneInput = {
  refundId: string;
  adminUserId: string;
  externalRef: string;
  ip: string | null;
  correlationId?: string | null;
};

export type RefundMarkDoneOutcome = {
  refundId: string;
  alreadyDone: boolean;
};

export type RefundDecisionPort<Client> = {
  approve(client: Client, input: RefundApproveInput): Promise<RefundApproveOutcome>;
  reject(client: Client, input: RefundRejectInput): Promise<RefundRejectOutcome>;
  markDone(client: Client, input: RefundMarkDoneInput): Promise<RefundMarkDoneOutcome>;
};
