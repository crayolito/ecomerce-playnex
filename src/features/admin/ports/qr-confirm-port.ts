/**
 * Contrato de la confirmación manual de QR BOB (AC-ORD-17).
 * PURO: sin `pg`, `next/*` ni `server-only`. El tipo de conexión es genérico y el
 * adapter lo fija con el `PoolClient` de la TX de Admin.
 */

export type QrConfirmInput = {
  paymentId: string;
  adminUserId: string;
  ip: string | null;
  correlationId?: string | null;
};

export type QrConfirmResult = {
  paymentId: string;
  orderId: string;
  alreadyConfirmed: boolean;
  outcome: "confirmed" | "late_confirmed";
  lateConfirmationId: string | null;
};

export type QrConfirmPort<Client> = {
  confirmQrBob(client: Client, input: QrConfirmInput): Promise<QrConfirmResult>;
};
