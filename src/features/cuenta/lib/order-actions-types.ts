export type BadgeTone = "neutral" | "action" | "success" | "warning" | "danger" | "brand";

export type AccountOrderDTO = {
  id: string;
  publicCode: string;
  status: string;
  createdAt: string;
  currency: string;
  total: string;
  items: Array<{
    id: string;
    productTitle: string;
    variantName: string;
    quantity: number;
    fulfillmentStatus: string;
    deliveredAt: string | null;
    productSlug: string | null;
    imagePublicId: string | null;
    imageVersion: number | null;
    imageWidth: number | null;
    imageHeight: number | null;
    hasDigitalContent: boolean;
  }>;
};
