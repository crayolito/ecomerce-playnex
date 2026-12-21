"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type FormEvent,
} from "react";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { CLOUDINARY_IMAGE_MAX_BYTES, PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "@/lib/html/constants";
import { buildCoverUrl } from "@/features/category-listing/lib/cover-url";
import {
  createProductAction,
  importProductCoverFromUrlAction,
  listProductProviderImagesAction,
  selectProductProviderImageAction,
  setProductCoverAction,
  signProductCoverUploadAction,
  updateProductAction,
} from "../actions/product-actions";
import type { CategoryOptionDTO, ProductProviderImageDTO, ProductRowDTO } from "../data/catalog-admin-ops";
import { useUnsavedChangesGuard } from "../hooks/use-unsaved-changes-guard";
import {
  SLOT_KEYS,
  buildInitialVariantPayload,
  emptyVariantDraft,
  formatPreviewMoney,
  inputSchemaClientError,
  inputSchemaDraftFromFields,
  isSingleAutomaticManualType,
  normalizedInputSchema,
  previewDerivedPrice,
  productRowFromCreatedData,
  providerImageCoverLabel,
  type InputFieldDraft,
  type InitialVariantPayload,
  type SlotDraft,
  type SlotKey,
  type VariantDraft,
} from "../lib/admin-product-draft";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { AdminCategoryCombobox } from "./admin-category-combobox";
import { ConfigAlert } from "./admin-config-cards";
import { AdminDrawer } from "./admin-drawer";
import { AdminProductVariants } from "./admin-product-variants";
import { AdminUnsavedChangesGuard } from "./admin-unsaved-changes-guard";
import { AdminVariantInputFields } from "./admin-variant-input-fields";
import { HtmlEditor } from "./html-editor";

type ManualFulfillmentChoice = Exclude<ProductRowDTO["manualFulfillmentType"], null> | "";

type ProductDraft = {
  title: string;
  slug: string;
  /** Categorías asignadas en orden de selección (0..N). */
  categoryIds: string[];
  /** Categoría cuya imagen es la portada del producto; vacío = sin portada elegida. */
  coverCategoryId: string;
  manualFulfillmentType: ManualFulfillmentChoice;
  status: "active" | "hidden";
  descriptionHtml: string;
  requirementsTitle: string;
  requirementsHtml: string;
  instructionsTitle: string;
  instructionsHtml: string;
  inputSchema: InputFieldDraft[];
  /** Alta de `account_pool`/`code_pool`: precio y stock de la variante única «Estándar». */
  initialVariant: VariantDraft;
};

type FieldErrors = Record<string, string[]>;

const EMPTY_DRAFT: ProductDraft = {
  title: "",
  slug: "",
  categoryIds: [],
  coverCategoryId: "",
  manualFulfillmentType: "",
  status: "hidden",
  descriptionHtml: "",
  requirementsTitle: "",
  requirementsHtml: "",
  instructionsTitle: "",
  instructionsHtml: "",
  inputSchema: [],
  initialVariant: emptyVariantDraft(),
};

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function legacyTextToHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtmlText(line)}</p>`)
    .join("");
}

function draftOf(row: ProductRowDTO): ProductDraft {
  const categoryIds =
    row.categoryIds.length > 0
      ? [...row.categoryIds]
      : row.categoryId
        ? [row.categoryId]
        : [];
  const coverCategoryId =
    row.coverCategoryId && categoryIds.includes(row.coverCategoryId)
      ? row.coverCategoryId
      : (categoryIds[0] ?? "");
  return {
    title: row.title,
    slug: row.slug,
    categoryIds,
    coverCategoryId,
    manualFulfillmentType: row.manualFulfillmentType ?? "",
    status: row.status,
    descriptionHtml: row.descriptionHtml ?? (row.description ? legacyTextToHtml(row.description) : ""),
    requirementsTitle: row.requirementsTitle ?? "",
    requirementsHtml: row.requirementsHtml ?? (row.requirements ? legacyTextToHtml(row.requirements) : ""),
    instructionsTitle: row.instructionsTitle ?? "",
    instructionsHtml: row.instructionsHtml ?? (row.instructions ? legacyTextToHtml(row.instructions) : ""),
    inputSchema: inputSchemaDraftFromFields(row.inputSchema),
    initialVariant: emptyVariantDraft(),
  };
}

function buyerFieldsVisible(row: ProductRowDTO | null, manualType: ManualFulfillmentChoice): boolean {
  if (row) {
    return row.buyerFieldsMode === "manual_topup" || row.buyerFieldsMode === "provider";
  }
  return manualType === "manual_topup";
}

function normalized(draft: ProductDraft, keepInputSchema: boolean) {
  const text = (value: string) => (value.trim() === "" ? null : value.trim());
  const categoryIds = [...draft.categoryIds];
  const coverCategoryId = categoryIds.includes(draft.coverCategoryId)
    ? draft.coverCategoryId
    : (categoryIds[0] ?? null);
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim(),
    categoryIds,
    coverCategoryId,
    manualFulfillmentType: draft.manualFulfillmentType || null,
    status: draft.status,
    descriptionHtml: text(draft.descriptionHtml),
    requirementsTitle: text(draft.requirementsTitle),
    requirementsHtml: text(draft.requirementsHtml),
    instructionsTitle: text(draft.instructionsTitle),
    instructionsHtml: text(draft.instructionsHtml),
    inputSchema: keepInputSchema ? normalizedInputSchema(draft.inputSchema) : [],
  };
}

function draftsEqual(a: ProductDraft, b: ProductDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

const DRAWER_TAB_CLASS =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 py-2 text-sm font-medium transition-[background-color,color,filter] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action motion-reduce:transition-none disabled:opacity-40";

const CARD_CLASS = "space-y-4 rounded-xl border border-surface bg-surface p-4 shadow-elevate-sm sm:p-5";

const FIELD_LABEL_CLASS = "block space-y-1.5 text-xs font-medium uppercase tracking-wide text-muted";

const CHIP_CLASS =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-surface bg-bg py-1 pl-1.5 pr-2 text-xs font-medium text-text";

const COVER_ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
const COVER_ACCEPT = "image/jpeg,image/png,image/webp,image/avif";

function slotCurrencyFor(key: SlotKey): "BOB" | "USD" {
  return key.endsWith("Bob") ? "BOB" : "USD";
}

function isPreviewableHttpsUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "" || /\s/.test(trimmed)) return false;
  try {
    return new URL(trimmed).protocol === "https:";
  } catch {
    return false;
  }
}

type SignedCoverUpload = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
  maxFileSize: number;
};

/**
 * AC-PROD-03/04/06 + S1..S4 — alta y edición de producto estilo Shopify:
 * imagen propia del producto (subida a Cloudinary o URL https) separada de la
 * portada de categoría, multi-categoría con chips y portada derivada de la
 * categoría elegida, tipo de entrega manual bloqueado tras crear, variantes con
 * orden por arrastre/margen en vivo y campos del comprador a nivel producto.
 * Tras crear el producto queda en modo edición sobre la pestaña Variantes (0 variantes).
 */
export function AdminProductEditor({
  row,
  categories,
  cloudName = null,
  mode = "drawer",
  initialTab = "product",
  returnTo = "/admin/productos",
  usdToBobRate = null,
  priceRoundingStep = "1",
  onClose,
  onSaved,
  onCreated,
}: {
  row: ProductRowDTO | null;
  categories: CategoryOptionDTO[];
  cloudName?: string | null;
  mode?: "drawer" | "page";
  initialTab?: "product" | "variants";
  returnTo?: string;
  usdToBobRate?: string | null;
  priceRoundingStep?: string;
  onClose?: () => void;
  onSaved?: (message: string) => void;
  onCreated?: (message: string) => void;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const closeEditor = useCallback(() => {
    if (onClose) onClose();
    else router.push(returnTo);
  }, [onClose, returnTo, router]);
  const notifySaved = useCallback(
    (message: string) => {
      setNotice(message);
      onSaved?.(message);
      if (mode === "page") router.refresh();
    },
    [mode, onSaved, router],
  );
  const baseId = useId();
  const [createdRow, setCreatedRow] = useState<ProductRowDTO | null>(null);
  const currentRow = row ?? createdRow;
  const [draft, setDraft] = useState<ProductDraft>(() => (row ? draftOf(row) : EMPTY_DRAFT));
  const [pendingCoverPublicId, setPendingCoverPublicId] = useState("");
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState("");
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const coverFileRef = useRef<HTMLInputElement>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"product" | "variants">(initialTab);
  const [pending, startTransition] = useTransition();
  const [variantsDirty, setVariantsDirty] = useState(false);
  const saveVariantsRef = useRef<(() => Promise<boolean>) | null>(null);
  const [providerImagesState, setProviderImagesState] = useState<{
    requestKey: string;
    items?: ProductProviderImageDTO[];
    error?: string;
  } | null>(null);
  const [providerImagesReloadKey, setProviderImagesReloadKey] = useState(0);
  const [providerCoverBusyId, setProviderCoverBusyId] = useState<string | null>(null);
  const [providerCoverFeedback, setProviderCoverFeedback] = useState<{
    productId: string;
    error?: string;
    notice?: string;
  } | null>(null);

  const baseline = useMemo(() => (currentRow ? draftOf(currentRow) : EMPTY_DRAFT), [currentRow]);
  const productDirty = !draftsEqual(draft, baseline) || pendingCoverPublicId.trim() !== "";
  const dirty = productDirty || variantsDirty;
  const baselineFieldsVisible = useMemo(
    () => buyerFieldsVisible(currentRow, baseline.manualFulfillmentType),
    [currentRow, baseline.manualFulfillmentType],
  );
  const showBuyerFields = buyerFieldsVisible(currentRow, draft.manualFulfillmentType);
  const allowNumberFields =
    currentRow !== null
      ? currentRow.buyerFieldsMode === "manual_topup"
      : draft.manualFulfillmentType === "manual_topup";
  const showInitialVariant =
    currentRow === null && isSingleAutomaticManualType(draft.manualFulfillmentType);
  const singleVariantProduct = isSingleAutomaticManualType(currentRow?.manualFulfillmentType);
  const currentRowId = currentRow?.id ?? null;
  const providerRequestKey = currentRowId === null ? null : `${currentRowId}:${providerImagesReloadKey}`;
  const providerLoad =
    providerRequestKey !== null && providerImagesState?.requestKey === providerRequestKey
      ? providerImagesState
      : null;
  const providerImages = providerLoad?.items ?? [];
  const providerImagesError = providerLoad?.error ?? null;
  const providerImagesPending = currentRowId !== null && providerLoad === null;
  const hasProviderImages =
    currentRowId !== null && providerImagesError === null && providerImages.length > 0;
  const providerCoverError =
    providerCoverFeedback !== null && providerCoverFeedback.productId === currentRowId
      ? (providerCoverFeedback.error ?? null)
      : null;
  const providerCoverNotice =
    providerCoverFeedback !== null && providerCoverFeedback.productId === currentRowId
      ? (providerCoverFeedback.notice ?? null)
      : null;

  useEffect(() => {
    if (currentRowId === null) return;
    let active = true;
    const requestKey = `${currentRowId}:${providerImagesReloadKey}`;
    void (async () => {
      try {
        const collected: ProductProviderImageDTO[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const result = await listProductProviderImagesAction({ productId: currentRowId, page });
          if (!active) return;
          if (!result.ok) {
            setProviderImagesState({ requestKey, error: errorLine(result.error) });
            return;
          }
          collected.push(...result.data.items);
          totalPages = result.data.totalPages;
          page += 1;
        } while (page <= totalPages && page <= 500);
        if (!active) return;
        setProviderImagesState({ requestKey, items: collected });
      } catch {
        if (!active) return;
        setProviderImagesState({
          requestKey,
          error: "No se pudieron cargar las imágenes del proveedor.",
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [currentRowId, providerImagesReloadKey]);

  const selectProviderCover = async (imageId: string) => {
    if (currentRowId === null) return;
    setProviderCoverFeedback(null);
    setProviderCoverBusyId(imageId);
    try {
      const result = await selectProductProviderImageAction({ productId: currentRowId, imageId });
      if (!result.ok) {
        setProviderCoverFeedback({ productId: currentRowId, error: errorLine(result.error) });
        return;
      }
      setProviderImagesState((prev) =>
        prev && prev.items
          ? {
              ...prev,
              items: prev.items.map((image) => ({
                ...image,
                isCover: image.id === imageId,
                isEffectiveCover: false,
              })),
            }
          : prev,
      );
      setProviderCoverFeedback({ productId: currentRowId, notice: "Portada actualizada." });
    } catch {
      setProviderCoverFeedback({ productId: currentRowId, error: "No se pudo actualizar la portada." });
    } finally {
      setProviderCoverBusyId(null);
    }
  };

  const setInitialSlot = (key: SlotKey, patch: Partial<SlotDraft>) =>
    setDraft((prev) => ({
      ...prev,
      initialVariant: {
        ...prev.initialVariant,
        slots: {
          ...prev.initialVariant.slots,
          [key]: { ...prev.initialVariant.slots[key], ...patch },
        },
      },
    }));

  const persistProductForm = useCallback(async (): Promise<boolean> => {
    setError(null);
    setFieldErrors({});
    if (showBuyerFields) {
      const schemaError = inputSchemaClientError(draft.inputSchema);
      if (schemaError) {
        setError(schemaError);
        return false;
      }
    }
    const next = normalized(draft, showBuyerFields);

    if (currentRow) {
      const base = normalized(baseline, baselineFieldsVisible);
      const payload: Record<string, unknown> = { id: currentRow.id };
      for (const [key, value] of Object.entries(next)) {
        if (key === "manualFulfillmentType") continue;
        if (JSON.stringify(value) !== JSON.stringify(base[key as keyof typeof base])) {
          payload[key] = value;
        }
      }
      const publicId = pendingCoverPublicId.trim();
      if (Object.keys(payload).length === 1 && publicId === "") return true;

      if (Object.keys(payload).length > 1) {
        const result = await updateProductAction(payload);
        if (!result.ok) {
          setFieldErrors(result.error.fields ?? {});
          setError(errorLine(result.error));
          return false;
        }
      }

      if (publicId !== "") {
        const coverResult = await setProductCoverAction({ productId: currentRow.id, publicId });
        if (!coverResult.ok) {
          setCoverError(errorLine(coverResult.error));
          return false;
        }
        setPendingCoverPublicId("");
      }
      return true;
    }

    if (next.manualFulfillmentType === null) {
      setError("Elegí el tipo de entrega manual.");
      return false;
    }

    let initialVariantPayload: InitialVariantPayload | null = null;
    if (isSingleAutomaticManualType(next.manualFulfillmentType)) {
      const builtInitial = buildInitialVariantPayload(draft.initialVariant);
      if (!builtInitial.ok) {
        setError(builtInitial.message);
        return false;
      }
      initialVariantPayload = builtInitial.payload;
    }
    const createPayload = initialVariantPayload
      ? { ...next, initialVariant: initialVariantPayload }
      : next;

    const result = await createProductAction(createPayload);
    if (!result.ok) {
      setFieldErrors(result.error.fields ?? {});
      setError(errorLine(result.error));
      return false;
    }
    const assigned = next.categoryIds
      .map((id) => categories.find((item) => item.id === id))
      .filter((item): item is CategoryOptionDTO => item !== undefined);
    const created = productRowFromCreatedData(result.data, {
      categoryName: assigned[0]?.name ?? null,
      categoryIds: next.categoryIds,
      categories: assigned,
      coverCategoryId: next.coverCategoryId,
      inputSchema: next.inputSchema,
      provider: null,
      ...(initialVariantPayload
        ? { variantCount: 1, stockAvailable: initialVariantPayload.stockQuantity }
        : {}),
    });
    if (!created) {
      onCreated?.("Producto creado");
      notifySaved("Producto creado");
      return true;
    }
    const coverPublicIdForCreate = pendingCoverPublicId.trim();
    if (coverPublicIdForCreate !== "") {
      const coverResult = await setProductCoverAction({ productId: created.id, publicId: coverPublicIdForCreate });
      if (!coverResult.ok) {
        const withCover = { ...created, productImageSrc: coverPreviewUrl };
        setCreatedRow(withCover);
        setDraft(draftOf(withCover));
        setCoverError(errorLine(coverResult.error));
        return false;
      }
      setPendingCoverPublicId("");
    }
    const createdSingleVariant = initialVariantPayload !== null;
    setCreatedRow(created);
    setDraft(draftOf(created));
    setTab(createdSingleVariant ? "product" : "variants");
    onCreated?.("Producto creado");
    notifySaved("Producto creado");
    if (mode === "page") {
      if (createdSingleVariant) {
        const query = returnTo !== "/admin/productos" ? `?volver=${encodeURIComponent(returnTo)}` : "";
        router.replace(`/admin/productos/${created.id}${query}`);
      } else {
        const volver = returnTo !== "/admin/productos" ? `&volver=${encodeURIComponent(returnTo)}` : "";
        router.replace(`/admin/productos/${created.id}?tab=variants${volver}`);
      }
      router.refresh();
    }
    return true;
  }, [
    baseline,
    baselineFieldsVisible,
    categories,
    coverPreviewUrl,
    currentRow,
    draft,
    mode,
    notifySaved,
    onCreated,
    pendingCoverPublicId,
    returnTo,
    router,
    showBuyerFields,
  ]);

  const persistPending = useCallback(async (): Promise<boolean> => {
    if (variantsDirty && saveVariantsRef.current) {
      const ok = await saveVariantsRef.current();
      if (!ok) return false;
    }
    if (productDirty) {
      const ok = await persistProductForm();
      if (!ok) return false;
    }
    return true;
  }, [persistProductForm, productDirty, variantsDirty]);

  const {
    open: guardOpen,
    busy: guardBusy,
    requestLeave,
    stay,
    discard,
    saveAndLeave,
  } = useUnsavedChangesGuard({
    dirty,
    onSave: persistPending,
  });

  const beforeClose = useCallback(() => {
    if (!dirty) return true;
    if (guardOpen) return false;
    requestLeave(() => closeEditor());
    return false;
  }, [dirty, guardOpen, requestLeave, closeEditor]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      const ok = await persistProductForm();
      if (!ok) return;
      if (currentRow) notifySaved("Producto actualizado");
    });
  };

  const saveCover = () => {
    if (!currentRow) return;
    const publicId = pendingCoverPublicId.trim();
    if (publicId === "") {
      setCoverError("Subí una imagen o importá una URL https primero.");
      return;
    }
    setCoverError(null);
    setError(null);
    startTransition(async () => {
      const result = await setProductCoverAction({ productId: currentRow.id, publicId });
      if (!result.ok) {
        setCoverError(errorLine(result.error));
        return;
      }
      setPendingCoverPublicId("");
      notifySaved("Imagen del producto guardada");
    });
  };

  const onCoverFileSelected = async (file: File | null) => {
    if (!file) return;
    setCoverError(null);
    if (!(COVER_ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
      setCoverError(`${defaultTitleForCode("IMAGE_TYPE_NOT_ALLOWED")} (jpg, png, webp o avif).`);
      if (coverFileRef.current) coverFileRef.current.value = "";
      return;
    }
    if (file.size > CLOUDINARY_IMAGE_MAX_BYTES) {
      setCoverError(defaultTitleForCode("IMAGE_TOO_LARGE"));
      if (coverFileRef.current) coverFileRef.current.value = "";
      return;
    }
    setCoverBusy(true);
    try {
      const signedResult = await signProductCoverUploadAction({});
      if (!signedResult.ok) {
        if (signedResult.error.code === "IMAGE_UPLOAD_NOT_CONFIGURED") {
          setCoverError("La subida de imágenes no está configurada. Podés importar una URL https.");
        } else {
          setCoverError(errorLine(signedResult.error));
        }
        return;
      }
      const signed = signedResult.data as SignedCoverUpload;
      const body = new FormData();
      body.set("file", file);
      body.set("api_key", signed.apiKey);
      body.set("timestamp", String(signed.timestamp));
      body.set("signature", signed.signature);
      body.set("folder", signed.folder);
      body.set("allowed_formats", signed.allowedFormats);
      body.set("max_file_size", String(signed.maxFileSize));

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`,
        { method: "POST", body },
      );
      const payload: unknown = await response.json();
      const record = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : null;
      const secureUrl = record?.secure_url;
      const publicId = record?.public_id;
      if (
        !response.ok ||
        typeof secureUrl !== "string" ||
        !isPreviewableHttpsUrl(secureUrl) ||
        typeof publicId !== "string" ||
        publicId === ""
      ) {
        setCoverError("No se pudo subir la imagen del producto. Intentá de nuevo o importá una URL https.");
        return;
      }
      setPendingCoverPublicId(publicId);
      setCoverPreviewUrl(secureUrl);
      setCoverUrl("");
    } catch {
      setCoverError("No se pudo subir la imagen del producto. Intentá de nuevo o importá una URL https.");
    } finally {
      setCoverBusy(false);
      if (coverFileRef.current) coverFileRef.current.value = "";
    }
  };

  const importCoverFromUrl = () => {
    const trimmed = coverUrl.trim();
    if (!isPreviewableHttpsUrl(trimmed)) {
      setCoverError("Ingresá una URL https válida (sin espacios).");
      return;
    }
    setCoverError(null);
    setCoverBusy(true);
    startTransition(async () => {
      try {
        const result = await importProductCoverFromUrlAction(
          currentRow ? { url: trimmed, productId: currentRow.id } : { url: trimmed },
        );
        if (!result.ok) {
          setCoverError(errorLine(result.error));
          return;
        }
        const data = result.data as { publicId: string; secureUrl: string };
        setCoverPreviewUrl(data.secureUrl);
        setCoverUrl("");
        if (currentRow) {
          setPendingCoverPublicId("");
          notifySaved("Imagen del producto importada");
          return;
        }
        setPendingCoverPublicId(data.publicId);
      } catch {
        setCoverError("No se pudo importar la imagen desde la URL.");
      } finally {
        setCoverBusy(false);
      }
    });
  };

  const fieldError = (key: string) => (fieldErrors[key] ?? [])[0];
  const categoryError = fieldError("categoryIds") ?? fieldError("coverCategoryId") ?? fieldError("categoryId");

  const assignedCategories = useMemo(
    () =>
      draft.categoryIds.map(
        (id) =>
          categories.find((item) => item.id === id) ?? {
            id,
            name: "Categoría no disponible",
            slug: "",
            imageUrl: null as string | null,
          },
      ),
    [categories, draft.categoryIds],
  );
  const availableCategories = useMemo(
    () => categories.filter((item) => !draft.categoryIds.includes(item.id)),
    [categories, draft.categoryIds],
  );
  const coverCategory = assignedCategories.find((item) => item.id === draft.coverCategoryId) ?? null;
  const coverImageUrl = coverCategory?.imageUrl ?? null;
  const urlPreview = isPreviewableHttpsUrl(coverUrl) ? coverUrl.trim() : null;
  const pendingCoverPreview =
    coverPreviewUrl ??
    (pendingCoverPublicId.trim() !== "" && cloudName
      ? buildCoverUrl(cloudName, pendingCoverPublicId.trim(), null)
      : null);
  const productImagePreview = pendingCoverPreview ?? currentRow?.productImageSrc ?? null;

  const addCategory = (categoryId: string) => {
    if (categoryId === "") return;
    setDraft((prev) => {
      if (prev.categoryIds.includes(categoryId)) return prev;
      const nextIds = [...prev.categoryIds, categoryId];
      return {
        ...prev,
        categoryIds: nextIds,
        coverCategoryId: prev.coverCategoryId === "" ? categoryId : prev.coverCategoryId,
      };
    });
  };

  const removeCategory = (categoryId: string) => {
    setDraft((prev) => {
      const nextIds = prev.categoryIds.filter((id) => id !== categoryId);
      const nextCover =
        prev.coverCategoryId === categoryId ? (nextIds[0] ?? "") : prev.coverCategoryId;
      return { ...prev, categoryIds: nextIds, coverCategoryId: nextCover };
    });
  };

  const stepLabel =
    mode === "page"
      ? !currentRow
        ? showInitialVariant
          ? "Alta de producto · Precio y stock de la variante única"
          : "Paso 1 de 2 · Datos del producto"
        : tab === "variants"
          ? "Paso 2 de 2 · Stock y variantes"
          : null
      : null;
  const primarySubmitLabel = pending
    ? "Guardando…"
    : mode === "page" && !currentRow
      ? showInitialVariant
        ? "Guardar producto"
        : "Guardar y continuar al paso 2"
      : "Guardar";

  const footer = (
    <div className="flex flex-wrap justify-end gap-2">
      <button
        type="button"
        onClick={() => requestLeave(() => closeEditor())}
        className={ADMIN_SECONDARY_CTA_CLASS}
        disabled={pending || guardBusy}
      >
        Cancelar
      </button>
      {currentRow && tab === "variants" ? null : (
        <button type="submit" form={`${baseId}-product-form`} className={ADMIN_CTA_CLASS} disabled={pending}>
          {primarySubmitLabel}
        </button>
      )}
    </div>
  );

  const content = (
    <>
      {currentRow ? (
        <div role="tablist" aria-label="Secciones del producto" className="mb-4 flex gap-1 rounded-xl bg-bg/40 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "product"}
            onClick={() => setTab("product")}
            className={`${DRAWER_TAB_CLASS} ${
              tab === "product"
                ? "bg-action text-text shadow-elevate-sm hover:brightness-125 active:brightness-90"
                : "text-muted hover:bg-bg hover:text-text"
            }`}
          >
            Producto
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "variants"}
            onClick={() => setTab("variants")}
            className={`${DRAWER_TAB_CLASS} ${
              tab === "variants"
                ? "bg-action text-text shadow-elevate-sm hover:brightness-125 active:brightness-90"
                : "text-muted hover:bg-bg hover:text-text"
            }`}
          >
            Variantes
          </button>
        </div>
      ) : null}

      {currentRow && tab === "variants" ? (
        <AdminProductVariants
          productId={currentRow.id}
          manualFulfillmentType={currentRow.manualFulfillmentType}
          onDirtyChange={setVariantsDirty}
          registerSaveHandler={(handler) => {
            saveVariantsRef.current = handler;
          }}
          usdToBobRate={usdToBobRate}
          priceRoundingStep={priceRoundingStep}
        />
      ) : (
        <form id={`${baseId}-product-form`} onSubmit={submit} className="space-y-4" aria-busy={pending}>
          {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}

          <section className={CARD_CLASS} aria-labelledby={`${baseId}-basic-title`}>
            <div className="space-y-0.5">
              <h3 id={`${baseId}-basic-title`} className="text-base font-semibold text-text">
                Información básica
              </h3>
              <p className="text-xs leading-relaxed text-muted">
                El título y el slug identifican el producto en la tienda.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={`${FIELD_LABEL_CLASS} sm:col-span-2`}>
                <span>
                  Título <span className="text-danger" aria-hidden="true">*</span>
                </span>
                <input
                  value={draft.title}
                  onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                  maxLength={160}
                  required
                  aria-required="true"
                  disabled={pending}
                  className={ADMIN_INPUT_CLASS}
                />
                {fieldError("title") ? <span className="block text-xs text-danger">Título inválido.</span> : null}
              </label>
              <label className={`${FIELD_LABEL_CLASS} sm:col-span-2`}>
                <span>
                  Slug <span className="text-danger" aria-hidden="true">*</span>
                </span>
                <input
                  value={draft.slug}
                  onChange={(event) => setDraft((prev) => ({ ...prev, slug: event.target.value }))}
                  maxLength={120}
                  required
                  aria-required="true"
                  placeholder="mi-producto"
                  disabled={pending}
                  className={ADMIN_INPUT_CLASS}
                />
                {fieldError("slug") ? (
                  <span className="block text-xs text-danger">Slug inválido (minúsculas, números y guiones).</span>
                ) : null}
              </label>
            </div>
          </section>

          <section className={CARD_CLASS} aria-labelledby={`${baseId}-product-image-title`}>
            <div className="space-y-0.5">
              <h3 id={`${baseId}-product-image-title`} className="text-base font-semibold text-text">
                Imagen del producto
              </h3>
              <p className="text-xs leading-relaxed text-muted">
                {hasProviderImages
                  ? "Imágenes del proveedor: se muestran todas en formato cuadrado y podés elegir cuál es la portada que ve el comprador. Mientras el proveedor traiga imágenes no se sube imagen propia."
                  : "Es la imagen que ven los compradores en las tarjetas y en la página del producto; es distinta de la portada de la categoría. Una sola imagen propia en formato cuadrado (JPG, PNG, WebP o AVIF, máx. 5 MB) o importada desde una URL https. Se guarda en Cloudinary y no se borra la imagen anterior."}
              </p>
            </div>
            {providerImagesPending ? (
              <p role="status" className="text-sm text-muted">
                Cargando imágenes del proveedor…
              </p>
            ) : providerImagesError ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-danger">
                  {providerImagesError}
                </p>
                <button
                  type="button"
                  onClick={() => setProviderImagesReloadKey((value) => value + 1)}
                  className={ADMIN_SECONDARY_CTA_CLASS}
                >
                  Reintentar
                </button>
              </div>
            ) : hasProviderImages ? (
              <div className="space-y-3">
                {providerCoverError ? (
                  <p role="alert" className="text-sm text-danger">
                    {providerCoverError}
                  </p>
                ) : null}
                {providerCoverNotice ? (
                  <p role="status" className="text-sm text-success">
                    {providerCoverNotice}
                  </p>
                ) : null}
                <fieldset>
                  <legend className="sr-only">Portada del producto entre las imágenes del proveedor</legend>
                  <ul
                    className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
                    data-testid="admin-provider-images-grid"
                  >
                    {providerImages.map((image) => {
                      const effective = image.isCover || image.isEffectiveCover;
                      const busy = pending || providerCoverBusyId !== null;
                      return (
                        <li key={image.id} className="space-y-2">
                          <div
                            data-testid="admin-provider-image-preview"
                            className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-surface bg-bg"
                          >
                            {image.src ? (
                              <Image
                                src={image.src}
                                alt="Imagen del proveedor"
                                width={200}
                                height={200}
                                unoptimized
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <p className="px-2 text-center text-xs leading-relaxed text-muted">Sin vista previa</p>
                            )}
                          </div>
                          <label
                            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-[border-color,background-color] duration-150 ease-out ${
                              effective ? "border-action bg-action/10" : "border-surface bg-bg"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`${baseId}-provider-cover`}
                              checked={image.isCover}
                              disabled={busy || image.isCover}
                              onChange={() => void selectProviderCover(image.id)}
                              className="size-4 accent-action"
                              data-testid={`admin-provider-image-cover-${image.id}`}
                            />
                            <span className="font-medium text-text">{providerImageCoverLabel(image)}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
              </div>
            ) : (
              <>
                {coverError ? (
                  <p role="alert" className="text-sm text-danger">
                    {coverError}
                  </p>
                ) : null}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <div
                    data-testid="admin-product-image-preview"
                    className="flex aspect-square w-full max-w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-surface bg-bg"
                  >
                    {productImagePreview ? (
                      <Image
                        src={productImagePreview}
                        alt="Imagen del producto"
                        width={160}
                        height={160}
                        unoptimized
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <p className="px-3 text-center text-xs leading-relaxed text-muted">Sin imagen del producto</p>
                    )}
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={coverFileRef}
                        type="file"
                        accept={COVER_ACCEPT}
                        className="hidden"
                        aria-label="Archivo de imagen del producto"
                        disabled={pending || coverBusy}
                        onChange={(event) => void onCoverFileSelected(event.target.files?.[0] ?? null)}
                      />
                      <button
                        type="button"
                        onClick={() => coverFileRef.current?.click()}
                        className={ADMIN_SECONDARY_CTA_CLASS}
                        disabled={pending || coverBusy}
                      >
                        {coverBusy ? "Procesando…" : "Subir imagen"}
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor={`${baseId}-cover-url`}
                        className="text-xs font-medium uppercase tracking-wide text-muted"
                      >
                        URL https de la imagen
                      </label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          id={`${baseId}-cover-url`}
                          type="url"
                          value={coverUrl}
                          onChange={(event) => {
                            setCoverUrl(event.target.value);
                            setCoverError(null);
                          }}
                          placeholder="https://…"
                          className={ADMIN_INPUT_CLASS}
                          disabled={pending || coverBusy}
                        />
                        <button
                          type="button"
                          onClick={importCoverFromUrl}
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          disabled={pending || coverBusy || !isPreviewableHttpsUrl(coverUrl)}
                        >
                          Importar URL
                        </button>
                      </div>
                      {urlPreview ? (
                        <p className="text-xs text-muted" role="status">
                          Vista previa de la URL https lista para importar.
                        </p>
                      ) : null}
                    </div>
                    {currentRow && pendingCoverPublicId.trim() !== "" ? (
                      <button
                        type="button"
                        onClick={saveCover}
                        className={ADMIN_SECONDARY_CTA_CLASS}
                        disabled={pending || coverBusy}
                      >
                        Guardar imagen
                      </button>
                    ) : null}
                    {cloudName === null && pendingCoverPublicId.trim() !== "" ? (
                      <p className="text-xs text-muted">Sin CLOUDINARY_CLOUD_NAME no hay vista previa desde el public_id.</p>
                    ) : null}
                  </div>
                </div>
              </>
            )}
          </section>

          <section className={CARD_CLASS} aria-labelledby={`${baseId}-categories-title`}>
            <div className="space-y-0.5">
              <h3 id={`${baseId}-categories-title`} className="text-base font-semibold text-text">
                Categorías y portada
              </h3>
              <p className="text-xs leading-relaxed text-muted">
                Un producto puede estar en varias categorías. La portada es la imagen de la categoría de portada,
                distinta de la imagen propia del producto.
              </p>
            </div>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_14rem]">
              <div className="space-y-4">
                <div className="space-y-2">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted">Categorías asignadas</span>
                  {assignedCategories.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-surface bg-bg/40 px-3 py-3 text-xs leading-relaxed text-muted">
                      Sin categorías asignadas. Elegí al menos una para definir la portada del producto.
                    </p>
                  ) : (
                    <ul className="flex flex-wrap gap-2" data-testid="admin-product-categories">
                      {assignedCategories.map((category) => (
                        <li key={category.id} className={CHIP_CLASS}>
                          {category.imageUrl ? (
                            <Image
                              src={category.imageUrl}
                              alt=""
                              width={24}
                              height={24}
                              unoptimized
                              className="h-6 w-6 shrink-0 rounded-full bg-bg object-cover"
                            />
                          ) : null}
                          <span>{category.name}</span>
                          <button
                            type="button"
                            onClick={() => removeCategory(category.id)}
                            aria-label={`Quitar ${category.name}`}
                            disabled={pending}
                            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-full text-muted transition-[color,background-color] duration-150 ease-out hover:bg-surface hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-40"
                          >
                            <span aria-hidden="true">×</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {categoryError ? (
                    <span className="block text-xs text-danger">Revisá las categorías y la portada elegidas.</span>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${baseId}-category-add`}
                    className="text-xs font-medium uppercase tracking-wide text-muted"
                  >
                    Agregar categoría
                  </label>
                  <AdminCategoryCombobox
                    id={`${baseId}-category-add`}
                    options={availableCategories}
                    value=""
                    onChange={addCategory}
                    disabled={pending || availableCategories.length === 0}
                    allowNone={false}
                    ariaLabel="Agregar categoría"
                    placeholder={
                      availableCategories.length === 0 ? "Ya están todas las categorías asignadas" : "Buscar categoría…"
                    }
                  />
                </div>
                <fieldset className="space-y-2">
                  <legend className="text-xs font-medium uppercase tracking-wide text-muted">
                    Categoría de portada
                  </legend>
                  {assignedCategories.length === 0 ? (
                    <p className="text-xs leading-relaxed text-muted">
                      Asigná al menos una categoría para elegir la portada.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {assignedCategories.map((category) => {
                        const selected = draft.coverCategoryId === category.id;
                        return (
                          <li key={category.id}>
                            <label
                              className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-[border-color,background-color] duration-150 ease-out ${
                                selected ? "border-action bg-action/10" : "border-surface bg-bg"
                              }`}
                            >
                              <input
                                type="radio"
                                name={`${baseId}-cover-category`}
                                value={category.id}
                                checked={selected}
                                onChange={() =>
                                  setDraft((prev) => ({ ...prev, coverCategoryId: category.id }))
                                }
                                disabled={pending}
                                className="size-4 accent-action"
                              />
                              {category.imageUrl ? (
                                <Image
                                  src={category.imageUrl}
                                  alt=""
                                  width={40}
                                  height={40}
                                  unoptimized
                                  className="h-10 w-10 shrink-0 rounded-md bg-bg object-cover"
                                />
                              ) : (
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface text-[10px] text-muted">
                                  Sin img.
                                </span>
                              )}
                              <span className="min-w-0 flex-1 truncate font-medium text-text">{category.name}</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </fieldset>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted">Vista previa de portada</span>
                <div
                  data-testid="admin-product-cover-preview"
                  className="flex aspect-[4/5] w-full max-w-56 items-center justify-center overflow-hidden rounded-xl border border-surface bg-bg"
                >
                  {coverImageUrl ? (
                    <Image
                      src={coverImageUrl}
                      alt="Portada del producto"
                      width={224}
                      height={280}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <p className="px-3 text-center text-xs leading-relaxed text-muted">
                      {coverCategory
                        ? `La categoría “${coverCategory.name}” no tiene imagen; elegí otra categoría con imagen para la portada.`
                        : "Sin portada: asigná una categoría y elegila como portada."}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section className={CARD_CLASS} aria-labelledby={`${baseId}-status-title`}>
            <div className="space-y-0.5">
              <h3 id={`${baseId}-status-title`} className="text-base font-semibold text-text">
                Publicación y entrega
              </h3>
              <p className="text-xs leading-relaxed text-muted">
                El estado controla la visibilidad en la tienda. El tipo de entrega manual queda fijo al crear.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={FIELD_LABEL_CLASS}>
                <span>
                  Tipo de entrega manual
                  {currentRow === null ? <span className="text-danger" aria-hidden="true"> *</span> : null}
                </span>
                <select
                  value={draft.manualFulfillmentType}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft((prev) => ({
                      ...prev,
                      manualFulfillmentType:
                        value === "account_pool" || value === "code_pool" || value === "manual_topup"
                          ? value
                          : "",
                    }));
                  }}
                  required={currentRow === null}
                  aria-required={currentRow === null ? "true" : undefined}
                  disabled={pending || currentRow !== null}
                  className={ADMIN_INPUT_CLASS}
                  data-testid="admin-product-fulfillment-type"
                >
                  {currentRow === null ? (
                    <option value="" disabled>
                      Elegí el tipo de entrega manual
                    </option>
                  ) : currentRow.manualFulfillmentType === null ? (
                    <option value="">Sin clasificar (legado)</option>
                  ) : null}
                  <option value="account_pool">Cuentas (correo y contraseña)</option>
                  <option value="code_pool">Códigos o licencias</option>
                  <option value="manual_topup">Recargas manuales</option>
                </select>
                {currentRow !== null ? (
                  <span className="block text-xs font-normal normal-case leading-relaxed tracking-normal text-muted">
                    No se puede cambiar después de crear el producto.
                  </span>
                ) : (
                  <span className="block text-xs font-normal normal-case leading-relaxed tracking-normal text-muted">
                    Se elige una sola vez al crear el producto.
                  </span>
                )}
                {fieldError("manualFulfillmentType") ? (
                  <span className="block text-xs text-danger">Tipo de entrega inválido.</span>
                ) : null}
              </label>
              <label className={FIELD_LABEL_CLASS}>
                Estado
                <select
                  value={draft.status}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, status: event.target.value as "active" | "hidden" }))
                  }
                  disabled={pending}
                  className={ADMIN_INPUT_CLASS}
                >
                  <option value="active">Activo</option>
                  <option value="hidden">Oculto</option>
                </select>
                <span className="block text-xs font-normal normal-case leading-relaxed tracking-normal text-muted">
                  Activo = visible; Oculto = borrador no visible en la tienda.
                </span>
              </label>
            </div>
          </section>

          {showInitialVariant ? (
            <section
              className={CARD_CLASS}
              aria-labelledby={`${baseId}-initial-variant-title`}
              data-testid="admin-product-initial-variant"
            >
              <div className="space-y-0.5">
                <h3 id={`${baseId}-initial-variant-title`} className="text-base font-semibold text-text">
                  Variante única (precio y stock)
                </h3>
                <p className="text-xs leading-relaxed text-muted">
                  Códigos y Cuentas usan una sola variante interna «Estándar» con entrega manual por chat. El stock es
                  obligatorio y se descuenta al crear cada pedido; después podés ajustar precio y stock en la pestaña
                  Variantes.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={FIELD_LABEL_CLASS}>
                  <span>
                    Stock disponible <span className="text-danger" aria-hidden="true">*</span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={draft.initialVariant.stockQuantity}
                    onChange={(event) =>
                      setDraft((prev) => ({
                        ...prev,
                        initialVariant: { ...prev.initialVariant, stockQuantity: event.target.value },
                      }))
                    }
                    required
                    aria-required="true"
                    placeholder="Ej: 10"
                    disabled={pending}
                    className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                    data-testid="admin-product-initial-stock"
                  />
                  <span className="block text-xs font-normal normal-case leading-relaxed tracking-normal text-muted">
                    Entero ≥ 0. Obligatorio; la variante queda agotada sin stock.
                  </span>
                  {fieldError("initialVariant.stockQuantity") ? (
                    <span className="block text-xs text-danger">Stock inválido: usá un entero ≥ 0.</span>
                  ) : null}
                </label>
                <label className={FIELD_LABEL_CLASS}>
                  Costo (USD)
                  <input
                    value={draft.initialVariant.costAmount}
                    onChange={(event) =>
                      setDraft((prev) => ({
                        ...prev,
                        initialVariant: { ...prev.initialVariant, costAmount: event.target.value },
                      }))
                    }
                    inputMode="decimal"
                    placeholder="Costo en dólares"
                    disabled={pending}
                    className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                  />
                  <span className="block text-xs font-normal normal-case leading-relaxed tracking-normal text-muted">
                    Opcional. El margen se calcula sobre este valor.
                  </span>
                </label>
              </div>
              <fieldset className="space-y-2.5 border-t border-surface pt-4">
                <legend className="text-sm font-semibold text-text">Precios por audiencia</legend>
                {SLOT_KEYS.map(({ key, label }) => {
                  const slot = draft.initialVariant.slots[key];
                  const currency = slotCurrencyFor(key);
                  const preview =
                    slot.mode === "derived"
                      ? previewDerivedPrice({
                          costUsd: draft.initialVariant.costAmount,
                          marginPct: slot.marginPct,
                          currency,
                          usdToBobRate,
                          roundingStep: priceRoundingStep,
                        })
                      : null;
                  return (
                    <div key={key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
                      <label className="flex flex-col gap-1 text-xs text-muted">
                        {label}
                        <select
                          value={slot.mode}
                          onChange={(event) => setInitialSlot(key, { mode: event.target.value as SlotDraft["mode"] })}
                          disabled={pending}
                          className={ADMIN_INPUT_CLASS}
                        >
                          <option value="none">Sin definir</option>
                          <option value="manual">Manual (monto)</option>
                          <option value="derived">Por margen</option>
                        </select>
                      </label>
                      {slot.mode === "manual" ? (
                        <input
                          value={slot.amount}
                          onChange={(event) => setInitialSlot(key, { amount: event.target.value })}
                          inputMode="decimal"
                          placeholder="monto > 0"
                          aria-label={`${label} monto`}
                          disabled={pending}
                          className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                        />
                      ) : null}
                      {slot.mode === "derived" ? (
                        <input
                          value={slot.marginPct}
                          onChange={(event) => setInitialSlot(key, { marginPct: event.target.value })}
                          inputMode="decimal"
                          placeholder="margen % 0..1000"
                          aria-label={`${label} margen`}
                          disabled={pending}
                          className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                        />
                      ) : null}
                      {slot.mode === "derived" && preview ? (
                        <p
                          role="status"
                          aria-live="polite"
                          data-testid={`admin-initial-slot-preview-${key}`}
                          className={`text-xs leading-relaxed ${
                            preview.ok ? "font-medium tabular-nums text-text" : "text-muted"
                          }`}
                        >
                          {preview.ok
                            ? formatPreviewMoney(preview.amount, currency)
                            : preview.reason === "missing_rate"
                              ? "Falta tasa USD→BOB"
                              : preview.reason === "missing_cost"
                                ? "Cargá el costo (USD) para ver el precio"
                                : "Margen inválido"}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
                <p className="text-xs leading-relaxed text-muted">
                  Por margen no persiste el importe: el resolvedor lo calcula al leer. Un slot sin definir se omite.
                </p>
              </fieldset>
            </section>
          ) : null}

          <section className={CARD_CLASS} aria-labelledby={`${baseId}-description-title`}>
            <div className="space-y-0.5">
              <h3 id={`${baseId}-description-title`} className="text-base font-semibold text-text">
                Descripción
              </h3>
              <p className="text-xs leading-relaxed text-muted">Se muestra en la ficha del producto en la tienda.</p>
            </div>
            <div className="space-y-1.5">
              {currentRow && currentRow.descriptionHtml === null && currentRow.description && currentRow.description.trim() !== "" ? (
                <p className="text-xs text-muted" role="status">
                  La descripción actual es texto simple; al guardar se mostrará con el formato del editor.
                </p>
              ) : null}
              <HtmlEditor
                value={draft.descriptionHtml}
                onChange={(value) => setDraft((prev) => ({ ...prev, descriptionHtml: value }))}
                maxBytes={PRODUCT_DESCRIPTION_HTML_MAX_BYTES}
                label="Descripción"
                disabled={pending}
              />
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className={CARD_CLASS} aria-labelledby={`${baseId}-requirements-title`}>
              <div className="space-y-0.5">
                <h3 id={`${baseId}-requirements-title`} className="text-base font-semibold text-text">
                  Requisitos
                </h3>
                <p className="text-xs leading-relaxed text-muted">
                  Condiciones que el comprador debe cumplir para recibir la entrega.
                </p>
              </div>
              {currentRow && currentRow.requirementsHtml === null && currentRow.requirements && currentRow.requirements.trim() !== "" ? (
                <p className="text-xs text-muted" role="status">
                  Los requisitos actuales son texto simple; al guardar se mostrarán con el formato del editor.
                </p>
              ) : null}
              <label className={FIELD_LABEL_CLASS}>
                Título de requisitos
                <input
                  value={draft.requirementsTitle}
                  onChange={(event) => setDraft((prev) => ({ ...prev, requirementsTitle: event.target.value }))}
                  maxLength={120}
                  placeholder="Términos y condiciones"
                  disabled={pending}
                  className={ADMIN_INPUT_CLASS}
                />
                {fieldError("requirementsTitle") ? (
                  <span className="block text-xs text-danger">Título inválido (máximo 120 caracteres).</span>
                ) : null}
              </label>
              <HtmlEditor
                value={draft.requirementsHtml}
                onChange={(value) => setDraft((prev) => ({ ...prev, requirementsHtml: value }))}
                maxBytes={PRODUCT_DESCRIPTION_HTML_MAX_BYTES}
                label="Requisitos"
                disabled={pending}
              />
            </section>

            <section className={CARD_CLASS} aria-labelledby={`${baseId}-instructions-title`}>
              <div className="space-y-0.5">
                <h3 id={`${baseId}-instructions-title`} className="text-base font-semibold text-text">
                  Instrucciones
                </h3>
                <p className="text-xs leading-relaxed text-muted">Cómo funciona / cómo canjear el producto.</p>
              </div>
              {currentRow && currentRow.instructionsHtml === null && currentRow.instructions && currentRow.instructions.trim() !== "" ? (
                <p className="text-xs text-muted" role="status">
                  Las instrucciones actuales son texto simple; al guardar se mostrarán con el formato del editor.
                </p>
              ) : null}
              <label className={FIELD_LABEL_CLASS}>
                Título de instrucciones
                <input
                  value={draft.instructionsTitle}
                  onChange={(event) => setDraft((prev) => ({ ...prev, instructionsTitle: event.target.value }))}
                  maxLength={120}
                  placeholder="Cómo funciona / Cómo canjear"
                  disabled={pending}
                  className={ADMIN_INPUT_CLASS}
                />
                {fieldError("instructionsTitle") ? (
                  <span className="block text-xs text-danger">Título inválido (máximo 120 caracteres).</span>
                ) : null}
              </label>
              <HtmlEditor
                value={draft.instructionsHtml}
                onChange={(value) => setDraft((prev) => ({ ...prev, instructionsHtml: value }))}
                maxBytes={PRODUCT_DESCRIPTION_HTML_MAX_BYTES}
                label="Instrucciones"
                disabled={pending}
              />
            </section>
          </div>

          {showBuyerFields ? (
            <section
              className={CARD_CLASS}
              data-testid="admin-product-buyer-fields"
              aria-labelledby={`${baseId}-product-input-fields-title`}
            >
              <AdminVariantInputFields
                fields={draft.inputSchema}
                onChange={(fields) => setDraft((prev) => ({ ...prev, inputSchema: fields }))}
                idPrefix={`${baseId}-product`}
                allowNumber={allowNumberFields}
                disabled={pending}
                description={
                  allowNumberFields
                    ? "Se piden una vez por producto: todas las variantes los heredan. En recargas manuales el admin los recibe en el pedido."
                    : "Se piden una vez por producto: todas las variantes los heredan. El comprador los completa al finalizar la compra."
                }
              />
              {fieldError("inputSchema") ? (
                <span className="block text-xs text-danger">Campos del comprador inválidos.</span>
              ) : null}
            </section>
          ) : null}
        </form>
      )}
    </>
  );

  if (mode === "page") {
    return (
      <>
        <div data-testid="admin-product-editor" className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              {stepLabel ? <p className="text-xs font-medium tracking-wide text-muted">{stepLabel}</p> : null}
              <h2 className="text-lg font-semibold text-text">
                {currentRow ? "Editar producto" : "Nuevo producto"}
              </h2>
              <p className="text-sm text-muted">
                {currentRow
                  ? singleVariantProduct
                    ? "Actualizá los datos del producto; el precio y stock de la variante única se editan en la pestaña Variantes."
                    : "Actualizá el contenido y las variantes del producto."
                  : showInitialVariant
                    ? "Completá los datos, los precios y el stock de la variante única; se crean juntos al guardar."
                    : "Completá los datos del producto; después vas a poder cargar sus variantes."}
              </p>
            </div>
            {footer}
          </div>
          {notice ? (
            <p
              role="status"
              className="rounded-xl border border-success/40 bg-success/10 px-3 py-2.5 text-sm leading-relaxed text-success"
            >
              {notice}
            </p>
          ) : null}
          {content}
        </div>
        <AdminUnsavedChangesGuard
          open={guardOpen}
          busy={guardBusy}
          onSave={() => void saveAndLeave()}
          onDiscard={discard}
          onStay={stay}
        />
      </>
    );
  }

  return (
    <>
      <AdminDrawer
        open
        title={currentRow ? "Editar producto" : "Nuevo producto"}
        onClose={closeEditor}
        beforeClose={beforeClose}
        testId="admin-product-drawer"
        footer={footer}
      >
        {content}
      </AdminDrawer>

      <AdminUnsavedChangesGuard
        open={guardOpen}
        busy={guardBusy}
        onSave={() => void saveAndLeave()}
        onDiscard={discard}
        onStay={stay}
      />
    </>
  );
}

/** Alias histórico del editor en drawer; el alta/edición dedicada usa `mode="page"`. */
export function AdminProductDrawer(props: ComponentProps<typeof AdminProductEditor>) {
  return <AdminProductEditor {...props} mode="drawer" />;
}
