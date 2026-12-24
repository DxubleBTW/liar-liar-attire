/**
 * Turns Clothsy SDK errors into our Failure kinds. Messages are fixed text written for a shop worker:
 * the SDK's own message can hold server text, so it is never copied.
 */
import {
  AuthenticationError,
  ClothsyError,
  ConnectionError,
  InsufficientCreditsError,
  RateLimitError,
  ServerError,
  TryOnTimeoutError,
  ValidationError,
} from "clothsy-ai";
import { CLOTHSY_ERROR_CODES, type ClothsyErrorCode } from "@/server/clothsy/contract";
import type { FailureText } from "./progress";

const text = (kind: FailureText["kind"], message: string, retryable: boolean): FailureText => ({ kind, message, retryable });

export const FAILURES = {
  notConfigured: text("not-configured", "The try-on service is not set up correctly. Ask the person who set up this app to check the Clothsy settings.", false),
  noCredits: text("no-credits", "The Clothsy account has no credits left. Add credits, then try again.", false),
  budgetBlocked: text("budget-blocked", "This try-on would go over the credit budget, so it was not started.", false),
  rateLimited: text("rate-limited", "The try-on service is busy. Wait a minute, then try again.", true),
  serviceDown: text("service-down", "The try-on service is not answering right now. Try again in a few minutes.", true),
  timeout: text("timeout", "This try-on is taking longer than usual. Check again later; it will not be paid for twice.", true),
  personRefused: text("photo-refused", "The try-on service could not use the person photo. Try a clear, front-facing photo.", false),
  photoRefused: text("photo-refused", "The try-on service could not use one of the photos. Try different photos.", false),
  garmentRefused: text("garment-refused", "The try-on service could not use the garment picture. Try a different picture of this item.", false),
  badInput: text("bad-image", "One of the photos is too large or is not a JPEG or PNG.", false),
  badResult: text("bad-image", "The finished picture was damaged, so we could not use it.", false),
  expiredResult: text("expired-result", "The finished picture can no longer be downloaded. Results are kept for 24 hours only.", false),
  photosExpired: text("failed", "The uploaded photos expired before the try-on started. Please try again.", true),
  tryOnFailed: text("failed", "The try-on service could not make this picture. You can try again.", true),
  rejected: text("failed", "The try-on service turned down our request. Ask the person who set up this app for help.", false),
  unsafeResult: text("failed", "The try-on finished, but we could not safely download the picture. Ask the person who set up this app for help.", false),
  unknownTryOn: text("failed", "We have no record of this try-on, so we did not check on it.", false),
  lostResult: text("failed", "We could not find the saved picture for this try-on. Ask the person who set up this app for help.", false),
  deletedResult: text("failed", "This picture was deleted on request. Start a new try-on to make another one.", true),
  unknown: text("failed", "The try-on service gave an answer we do not understand. Ask the person who set up this app for help.", false),
} as const satisfies Record<string, FailureText>;

/** Every code in the contract. A new code fails to compile until it is listed here. */
const BY_CODE: Record<ClothsyErrorCode, FailureText> = {
  MISSING_IDEMPOTENCY_KEY: FAILURES.rejected,
  INVALID_IMAGE_URL: FAILURES.rejected,
  IMAGE_DOWNLOAD_FAILED: FAILURES.rejected,
  UNSUPPORTED_IMAGE: FAILURES.badInput,
  INVALID_IMAGE_ID: FAILURES.photosExpired,
  INVALID_API_KEY: FAILURES.notConfigured,
  INSUFFICIENT_CREDITS: FAILURES.noCredits,
  CONSENT_REQUIRED: FAILURES.rejected,
  NOT_FOUND: FAILURES.rejected,
  METHOD_NOT_ALLOWED: FAILURES.rejected,
  IMAGE_TOO_LARGE: FAILURES.badInput,
  PERSON_PHOTO_REJECTED: FAILURES.personRefused,
  IMAGE_REJECTED: FAILURES.photoRefused,
  GARMENT_REJECTED: FAILURES.garmentRefused,
  RATE_LIMITED: FAILURES.rateLimited,
  INTERNAL_ERROR: FAILURES.serviceDown,
  START_FAILED: FAILURES.serviceDown,
  UNAVAILABLE: FAILURES.serviceDown,
};

const isKnownCode = (code: string): code is ClothsyErrorCode => (CLOTHSY_ERROR_CODES as readonly string[]).includes(code);

/** The SDK class decides first, as the SDK documents; the code then picks the exact case. */
export function failureFor(error: unknown): FailureText {
  if (error instanceof AuthenticationError) return FAILURES.notConfigured;
  if (error instanceof InsufficientCreditsError) return FAILURES.noCredits;
  if (error instanceof RateLimitError) return FAILURES.rateLimited;
  if (error instanceof ServerError || error instanceof ConnectionError) return FAILURES.serviceDown;
  if (error instanceof TryOnTimeoutError) return FAILURES.timeout;
  if (error instanceof ClothsyError && isKnownCode(error.code)) return BY_CODE[error.code];
  return FAILURES.unknown;
}

/**
 * True when Clothsy refused with a 4xx, or the SDK refused before sending, so nothing was charged.
 * A dropped connection, a 5xx or an unreadable 2xx may come after the try-on started, so those stay unknown.
 */
export function surelyNotStarted(error: unknown): boolean {
  if (error instanceof ValidationError && error.status === undefined) return true;
  return error instanceof ClothsyError && error.status !== undefined && error.status >= 400 && error.status < 500;
}
