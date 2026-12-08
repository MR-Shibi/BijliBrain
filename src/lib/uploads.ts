/** Upload rules shared by the OCR modal and /api/parse-bill. */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const EXTENSION_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  pdf: "application/pdf",
};

export const ALLOWED_UPLOAD_MIME_TYPES: ReadonlySet<string> = new Set(Object.values(EXTENSION_MIME));

/** `accept` attribute for file inputs. */
export const UPLOAD_ACCEPT = [...ALLOWED_UPLOAD_MIME_TYPES].join(",");

/**
 * Browsers sometimes report an empty type (common for HEIC on Windows);
 * fall back to the file extension. Returns null when unsupported.
 */
export function resolveUploadMimeType(fileName: string, reportedType: string): string | null {
  if (ALLOWED_UPLOAD_MIME_TYPES.has(reportedType)) return reportedType;
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME[ext] ?? null;
}
