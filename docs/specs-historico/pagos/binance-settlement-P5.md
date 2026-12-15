# P5 — Binance Pay settlement currency

**Estado: NO VERIFICADO** (2026-12-07)

- Create usa `fiatCurrency=USD` / `fiatAmount=orders.total`.
- Confirmación compara Query Order: `status=PAID` + `currency=USD` + `orderAmount` vs `payments.amount_expected`.
- **No** se compara `totalFee` (posible settlement/USDT) contra el total USD.
- Verificación con credenciales sandbox / doc oficial pendiente antes de fijar moneda de liquidación.

Pendiente: correr create+query con `BINANCE_PAY_*` en CI y documentar el campo real de settlement.
