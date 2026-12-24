/**
 * The Clothsy HTTP API as it appears on the wire: request and response bodies, error codes and limits.
 * Taken from the clothsy-ai SDK (0.1.1) and its README. The simulator in tests and our live adapter
 * both read this file, so they cannot drift apart.
 */
import { z } from "zod";

// ------------------------------------------------------------------ errors
export const CLOTHSY_ERROR_CODES = [
  "MISSING_IDEMPOTENCY_KEY",
  "INVALID_IMAGE_URL",
  "IMAGE_DOWNLOAD_FAILED",
  "UNSUPPORTED_IMAGE",
  "INVALID_IMAGE_ID",
  "INVALID_API_KEY",
  "INSUFFICIENT_CREDITS",
  "CONSENT_REQUIRED",
  "NOT_FOUND",
  "METHOD_NOT_ALLOWED",
  "IMAGE_TOO_LARGE",
  "PERSON_PHOTO_REJECTED",
  "IMAGE_REJECTED",
  "GARMENT_REJECTED",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "START_FAILED",
  "UNAVAILABLE",
] as const;
export const ClothsyErrorCodeSchema = z.enum(CLOTHSY_ERROR_CODES);
export type ClothsyErrorCode = z.infer<typeof ClothsyErrorCodeSchema>;

export interface ClothsyErrorInfo {
  status: number;
  /** True only when the same request may succeed later: 429 and 5xx. */
  retryable: boolean;
  meaning: string;
}

export const CLOTHSY_ERRORS = {
  MISSING_IDEMPOTENCY_KEY: {
    status: 400,
    retryable: false,
    meaning: "The Idempotency-Key header is missing or not 8 to 128 characters of A-Z, a-z, 0-9, _ or -.",
  },
  INVALID_IMAGE_URL: { status: 400, retryable: false, meaning: "An image URL is missing or is not a public https:// URL." },
  IMAGE_DOWNLOAD_FAILED: { status: 400, retryable: false, meaning: "An image URL could not be downloaded." },
  UNSUPPORTED_IMAGE: { status: 400, retryable: false, meaning: "Only JPEG and PNG images are supported." },
  INVALID_IMAGE_ID: { status: 400, retryable: false, meaning: "The image id is unknown or has expired." },
  INVALID_API_KEY: { status: 401, retryable: false, meaning: "The API key is missing, malformed or revoked." },
  INSUFFICIENT_CREDITS: { status: 402, retryable: false, meaning: "The account has no credits left." },
  CONSENT_REQUIRED: { status: 403, retryable: false, meaning: "consent must be true: the person in the photo must agree." },
  NOT_FOUND: { status: 404, retryable: false, meaning: "Nothing exists at this path or id." },
  METHOD_NOT_ALLOWED: { status: 405, retryable: false, meaning: "This path does not accept that HTTP method." },
  IMAGE_TOO_LARGE: { status: 413, retryable: false, meaning: "The image is larger than 4 MB." },
  PERSON_PHOTO_REJECTED: { status: 422, retryable: false, meaning: "The person photo cannot be used for a try-on." },
  IMAGE_REJECTED: { status: 422, retryable: false, meaning: "An image cannot be used for a try-on." },
  GARMENT_REJECTED: { status: 422, retryable: false, meaning: "The garment photo cannot be used for a try-on." },
  RATE_LIMITED: { status: 429, retryable: true, meaning: "Too many requests. Wait for the Retry-After seconds." },
  INTERNAL_ERROR: { status: 500, retryable: true, meaning: "Something went wrong at Clothsy." },
  START_FAILED: { status: 502, retryable: true, meaning: "The try-on engine could not start the try-on." },
  UNAVAILABLE: { status: 503, retryable: true, meaning: "The service is down for now." },
} as const satisfies Record<ClothsyErrorCode, ClothsyErrorInfo>;

/** Every non-2xx response from the API has this body. */
export const ErrorBodySchema = z.object({
  error: z.string().min(1),
  code: ClothsyErrorCodeSchema,
});
export type ErrorBody = z.infer<typeof ErrorBodySchema>;

// ------------------------------------------------------------------ limits
export const CLOTHSY_LIMITS = {
  startsPerMinute: 12,
  uploadsPerMinute: 30,
  /** The docs disagree: one page says 60 per account, another 600. We use the stricter. */
  pollsPerMinute: 60,
  maxImageBytes: 4 * 1024 * 1024,
  titleMax: 120,
  /** How long an uploaded image id stays usable. */
  idHours: 24,
  /** How long a result URL stays public. */
  resultHours: 24,
} as const;

/** Same rule the SDK enforces before sending. */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

// ------------------------------------------------------------------ bodies
const isoDateTime = z.iso.datetime({ offset: true });

/** POST /images (multipart field `file`). */
export const UploadResponseSchema = z.object({
  id: z.string().startsWith("img_"),
  expiresAt: isoDateTime,
});
export type UploadResponse = z.infer<typeof UploadResponseSchema>;

const httpsUrl = z.url({ protocol: /^https$/ });
const imageId = z.string().min(1);

/** POST /tryons and POST /tryons/sync. Each side is a public https URL or an uploaded image id, never both. */
export const CreateTryOnBodySchema = z
  .object({
    personImageUrl: httpsUrl.optional(),
    personImageId: imageId.optional(),
    garmentImageUrl: httpsUrl.optional(),
    garmentImageId: imageId.optional(),
    title: z.string().max(CLOTHSY_LIMITS.titleMax).optional(),
    consent: z.literal(true),
  })
  .refine((body) => (body.personImageUrl === undefined) !== (body.personImageId === undefined), {
    message: "Send exactly one of personImageUrl or personImageId.",
    path: ["personImageUrl"],
  })
  .refine((body) => (body.garmentImageUrl === undefined) !== (body.garmentImageId === undefined), {
    message: "Send exactly one of garmentImageUrl or garmentImageId.",
    path: ["garmentImageUrl"],
  });
export type CreateTryOnBody = z.infer<typeof CreateTryOnBodySchema>;

/** A newly started try-on. */
export const CreatedTryOnSchema = z.object({
  id: z.string().min(1),
  status: z.literal("pending"),
  pollUrl: z.string().min(1),
});
export type CreatedTryOn = z.infer<typeof CreatedTryOnSchema>;

export const TRY_ON_STATUSES = ["pending", "success", "failed"] as const;

/** GET /tryons/{id}. A failed try-on is still HTTP 200: status "failed", resultUrl null and a message. */
export const TryOnStatusBodySchema = z.object({
  id: z.string().min(1),
  status: z.enum(TRY_ON_STATUSES),
  resultUrl: z.url().nullable(),
  message: z.string().optional(),
});
export type TryOnStatusBody = z.infer<typeof TryOnStatusBodySchema>;

/**
 * A start with an Idempotency-Key already used, or a finished /tryons/sync call: the existing try-on
 * with its current status, which may already be "success" or "failed".
 */
export const ReplayedTryOnSchema = TryOnStatusBodySchema.extend({ pollUrl: z.string().min(1) });
export type ReplayedTryOn = z.infer<typeof ReplayedTryOnSchema>;

/** GET /account. */
export const AccountBodySchema = z.object({ credits: z.number().int().min(0) });
export type AccountBody = z.infer<typeof AccountBodySchema>;
