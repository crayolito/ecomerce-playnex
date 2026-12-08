import type { Queryable } from "./db";

export const DEFAULT_MANUAL_ALERT_MINUTES = 20;

export type SupportContact = {
  email: string | null;
  whatsapp: string | null;
};

export async function getManualAlertMinutes(db: Queryable): Promise<number> {
  const result = await db.query<{ minutes: number }>(
    `SELECT manual_fulfillment_alert_minutes AS minutes FROM store_settings WHERE id = true`,
  );
  return result.rows[0]?.minutes ?? DEFAULT_MANUAL_ALERT_MINUTES;
}

export async function getSupportContact(db: Queryable): Promise<SupportContact> {
  const result = await db.query<{ support_email: string | null; support_whatsapp: string | null }>(
    `SELECT support_email::text AS support_email, support_whatsapp
     FROM store_settings WHERE id = true`,
  );
  const row = result.rows[0];
  return {
    email: row?.support_email ?? null,
    whatsapp: row?.support_whatsapp ?? null,
  };
}
