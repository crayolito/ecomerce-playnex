# schema/ — Virtumall.shop

La fuente de verdad del esquema **de este proyecto** es Prisma:

[`prisma/schema.prisma`](../../../prisma/schema.prisma)

No uses el catálogo de visualización que vivía acá (sitio sin carrito). Si `schema.sql` y Prisma divergen, **manda Prisma**.

Motor: PostgreSQL. Modelos de negocio: `Offer` (`offers`), `Order` / `OrderItem`, `Ticket` / `TicketMessage`, `ChatConversation` / `ChatMessage`, `SellerProfile` / `KYCDocument`, `OfferVote`.
