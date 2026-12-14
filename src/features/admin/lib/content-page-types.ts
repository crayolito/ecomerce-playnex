/** DTOs de páginas HTML compartidos entre capa server y componentes cliente (solo tipos). */

export type ContentPageStatus = "draft" | "published";
export type ContentPageStatusLabel = "Borrador" | "Publicada" | "Cambios sin publicar";

export type ContentPageListItemDTO = {
  id: string;
  slug: string;
  title: string;
  status: ContentPageStatus;
  version: number;
  publishedVersion: number | null;
  statusLabel: ContentPageStatusLabel;
  updatedAt: string;
  createdAt: string;
};

export type ContentPageEditorDTO = ContentPageListItemDTO & {
  html: string;
  bytes: number;
  slugLocked: boolean;
  publishedAt: string | null;
};

export type ContentPageHistoryItemDTO = {
  id: string;
  version: number;
  title: string;
  bytes: number;
  restoredFromVersion: number | null;
  createdAt: string;
};

export type ContentPageListDTO = {
  items: ContentPageListItemDTO[];
  total: number;
  page: number;
  pageSize: number;
};

export type ContentPageHistoryDTO = {
  items: ContentPageHistoryItemDTO[];
  total: number;
  page: number;
  pageSize: number;
};
