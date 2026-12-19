import "server-only";
import { createHash } from "node:crypto";
import type { Queryable } from "../../entrega";
import {
  CLOUDINARY_IMAGE_MAX_BYTES,
} from "../../../lib/html/constants";
import {
  downloadSafeImage,
  type ImageFormat,
  type SafeImage,
} from "../../../lib/net/safe-image-fetch";
import {
  uploadImageBufferToCloudinary,
  type UploadedCloudinaryImage,
} from "../../../lib/cloudinary/upload-server";
import {
  associateProviderProductImages,
  listPendingProviderImages,
  loadKnownProviderImageAssets,
  markProviderImageAttempts,
  persistProviderImageResults,
  type ProviderImageAsset,
  type ProviderImageResult,
} from "../data/provider-images";

export type ProviderImageIngestionOptions = {
  budgetMs: number;
  monotonicNow?: () => number;
  download?: (sourceUrl: string) => Promise<SafeImage>;
  upload?: (input: {
    buffer: Buffer;
    contentType: string;
    format: ImageFormat;
    publicId: string;
  }) => Promise<UploadedCloudinaryImage>;
};

export type ProviderImageIngestor = (
  db: Queryable,
  provider: string,
  options: ProviderImageIngestionOptions,
) => Promise<{ processed: number }>;

export const PROVIDER_SYNC_DURATION_BUDGET_MS = 25_000;

const MAX_IMAGES_PER_RUN = 2;
const DOWNLOAD_TIMEOUT_MS = 5_000;
const UPLOAD_TIMEOUT_MS = 10_000;
const NETWORK_BUDGET_MS = DOWNLOAD_TIMEOUT_MS + UPLOAD_TIMEOUT_MS;
const DATABASE_RESERVE_MS = 3_000;

/**
 * Processes a small post-sync batch. The mirror transaction has already ended;
 * source state and product associations use short, separate database queries.
 */
export async function ingestProviderImages(
  db: Queryable,
  provider: string,
  options: ProviderImageIngestionOptions,
): Promise<{ processed: number }> {
  const monotonicNow = options.monotonicNow ?? (() => performance.now());
  const startedAt = monotonicNow();
  const download = options.download ?? ((sourceUrl: string) =>
    downloadSafeImage(sourceUrl, {
      timeoutMs: DOWNLOAD_TIMEOUT_MS,
      maxBytes: CLOUDINARY_IMAGE_MAX_BYTES,
    }));
  const upload = options.upload ?? ((input: {
    buffer: Buffer;
    contentType: string;
    format: ImageFormat;
    publicId: string;
  }) => uploadImageBufferToCloudinary(input, { timeoutMs: UPLOAD_TIMEOUT_MS }));

  if (options.budgetMs < NETWORK_BUDGET_MS + DATABASE_RESERVE_MS) {
    await associateProviderProductImages(db, provider);
    return { processed: 0 };
  }

  const candidates = await listPendingProviderImages(db, provider, MAX_IMAGES_PER_RUN);
  if (candidates.length === 0 || options.budgetMs - (monotonicNow() - startedAt) < NETWORK_BUDGET_MS + DATABASE_RESERVE_MS) {
    await associateProviderProductImages(db, provider);
    return { processed: 0 };
  }

  await markProviderImageAttempts(db, provider, candidates);

  const downloaded = await Promise.all(candidates.map(async (candidate) => {
    try {
      const image = await download(candidate.sourceUrl);
      const imageHash = createHash("sha256").update(image.buffer).digest("hex");
      return { candidate, image, imageHash, failed: false as const };
    } catch {
      return { candidate, failed: true as const };
    }
  }));
  const hashes = [...new Set(downloaded.flatMap((result) => result.failed ? [] : [result.imageHash]))];
  const knownAssets = await loadKnownProviderImageAssets(db, provider, hashes);
  const uploadInputs = new Map<string, SafeImage>();
  for (const result of downloaded) {
    if (!result.failed && !knownAssets.has(result.imageHash) && !uploadInputs.has(result.imageHash)) {
      uploadInputs.set(result.imageHash, result.image);
    }
  }

  const uploadedAssets = new Map<string, ProviderImageAsset>();
  const uploadResults = await Promise.all([...uploadInputs.entries()].map(async ([imageHash, image]) => {
    try {
      const uploaded = await upload({
        ...image,
        publicId: `provider-${imageHash}`,
      });
      return { imageHash, asset: toAsset(imageHash, uploaded) };
    } catch {
      return { imageHash, asset: null };
    }
  }));
  for (const result of uploadResults) {
    if (result.asset) uploadedAssets.set(result.imageHash, result.asset);
  }

  const results: ProviderImageResult[] = downloaded.map((result) => {
    if (result.failed) {
      return { candidate: result.candidate, imageHash: null, asset: null };
    }
    return {
      candidate: result.candidate,
      imageHash: result.imageHash,
      asset: knownAssets.get(result.imageHash) ?? uploadedAssets.get(result.imageHash) ?? null,
    };
  });
  await persistProviderImageResults(db, provider, results);
  await associateProviderProductImages(db, provider);
  return { processed: candidates.length };
}

function toAsset(imageHash: string, image: UploadedCloudinaryImage): ProviderImageAsset {
  return {
    imageHash,
    imagePublicId: image.publicId,
    version: image.version,
    width: image.width,
    height: image.height,
    format: image.format,
  };
}
