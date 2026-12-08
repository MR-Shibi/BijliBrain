/**
 * POST /api/parse-bill
 *
 * Accepts either:
 *   - multipart/form-data with `file` (image or PDF), optional `demo=true`
 *   - JSON `{ imageBase64, mimeType }` (base64 or data URL), optional `demo: true`
 *
 * With GEMINI_API_KEY (preferred) or OPENAI_API_KEY set, the bill is sent to a
 * vision model for field extraction. Without a key, or with `demo`, it returns
 * clearly-labelled demo values after ~600 ms so the confirmation flow still works.
 *
 * The client must always show extracted values for user confirmation.
 */

import { coerceParsedBillFields } from "@/lib/billFields";
import { MAX_UPLOAD_BYTES, resolveUploadMimeType } from "@/lib/uploads";
import type { ParseBillResponse, ParseBillSource, ParsedBillFields } from "@/types/bijli";

const FALLBACK_DELAY_MS = 600;
const VISION_TIMEOUT_MS = 45_000;
const GEMINI_ATTEMPT_TIMEOUT_MS = 25_000;
const GEMINI_TOTAL_BUDGET_MS = 90_000;
/** Statuses where another model may succeed: retired (404), rate-limited (429), overloaded (5xx). */
const RETRYABLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

/**
 * Gemini models tried in order (GEMINI_MODEL, if set, goes first). The lite model reads a
 * 1.2 MB bill PDF in ~15 s; the others are fallbacks for when it is overloaded or retired.
 */
const GEMINI_MODELS: readonly string[] = [
  ...new Set(
    [process.env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"]
      .map((m) => m?.trim() ?? "")
      .filter((m) => m !== ""),
  ),
];
const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";

/** Realistic demo extraction (a KE winter ToU bill without solar). */
const FALLBACK_FIELDS: ParsedBillFields = {
  provider: "K-Electric",
  season: "winter",
  billingMonth: "2026-11",
  unitsConsumedTotal: 512,
  unitsPeak: 168,
  unitsOffPeak: 344,
  unitsExportedSolar: 0,
  batteryCapacityKwh: 0,
  energyChargesPkr: 21980,
  taxesAndSurchargesPkr: 5140,
  totalBillPkr: 27120,
};

const EXTRACTION_PROMPT = `You are reading a Pakistani electricity bill (K-Electric or a WAPDA/DISCO such as LESCO, IESCO, FESCO, MEPCO, GEPCO, PESCO, HESCO, SEPCO, QESCO).
Extract these fields and reply with ONLY a JSON object using exactly these keys:
{
  "provider": "K-Electric" or "WAPDA_DISCO",
  "season": "winter" (Nov–Mar) or "summer" (Apr–Oct), based on the billing month,
  "billingMonth": "YYYY-MM",
  "unitsConsumedTotal": total units (kWh) billed this month,
  "unitsPeak": peak-hour units (0 if the bill has no peak/off-peak split),
  "unitsOffPeak": off-peak units (equal to the total if there is no split),
  "unitsExportedSolar": units exported to the grid by solar / net metering (0 if none),
  "batteryCapacityKwh": 0 (bills do not show this),
  "energyChargesPkr": cost of electricity / energy charges in PKR, before taxes,
  "taxesAndSurchargesPkr": sum of GST, electricity duty, TV fee, FC surcharge, FPA, QTA and other taxes/surcharges in PKR,
  "totalBillPkr": amount payable within due date in PKR
}
Use plain numbers without commas or currency symbols. If a value is not visible, use 0. Do not guess.`;

interface BillInput {
  base64: string;
  mimeType: string;
  fileName: string;
}

interface ParsedRequest {
  input: BillInput | null;
  demo: boolean;
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function json(body: ParseBillResponse, status = 200): Response {
  return Response.json(body, { status });
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateInput(input: BillInput, byteLength: number): BillInput {
  const mimeType = resolveUploadMimeType(input.fileName, input.mimeType);
  if (!mimeType) {
    throw new RequestError("Unsupported file type. Upload a JPG, PNG, WEBP, HEIC image or a PDF.", 415);
  }
  if (byteLength === 0) throw new RequestError("The uploaded file is empty.", 400);
  if (byteLength > MAX_UPLOAD_BYTES) throw new RequestError("File is larger than 10 MB.", 413);
  return { ...input, mimeType };
}

async function readRequest(request: Request): Promise<ParsedRequest> {
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const demo = form.get("demo") === "true";
    const file = form.get("file");
    if (!(file instanceof File)) return { input: null, demo };
    const buffer = Buffer.from(await file.arrayBuffer());
    const input = validateInput(
      { base64: buffer.toString("base64"), mimeType: file.type, fileName: file.name || "bill" },
      buffer.byteLength,
    );
    return { input, demo };
  }

  if (contentType.includes("application/json")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new RequestError("Invalid JSON body.", 400);
    }
    if (!isRecord(body)) throw new RequestError("Invalid JSON body.", 400);
    const demo = body.demo === true;
    if (typeof body.imageBase64 !== "string" || body.imageBase64.length === 0) return { input: null, demo };

    // Accept raw base64 or a data URL.
    const dataUrl = body.imageBase64.match(/^data:([^;]+);base64,([\s\S]*)$/);
    const base64 = (dataUrl ? dataUrl[2] : body.imageBase64).replace(/\s/g, "");
    const mimeType = typeof body.mimeType === "string" ? body.mimeType : (dataUrl?.[1] ?? "");
    const byteLength = Math.floor((base64.length * 3) / 4);
    return { input: validateInput({ base64, mimeType, fileName: "bill" }, byteLength), demo };
  }

  throw new RequestError("Send multipart/form-data (file) or JSON (imageBase64, mimeType).", 415);
}

/** Pull the first JSON object out of model text (tolerates ```json fences). */
function parseModelJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("Model reply contained no JSON object.");
  return JSON.parse(text.slice(start, end + 1));
}

/** A failed vision call; `retryable` means a different model may still succeed. */
class VisionError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** Best-effort `error.message` from a Google/OpenAI error body (never contains the key). */
async function apiErrorDetail(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (isRecord(body) && isRecord(body.error) && typeof body.error.message === "string") {
      return body.error.message.slice(0, 200);
    }
  } catch {
    // non-JSON error body
  }
  return "";
}

async function callGeminiModel(apiKey: string, input: BillInput, model: string, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: EXTRACTION_PROMPT }, { inline_data: { mime_type: input.mimeType, data: input.base64 } }],
            },
          ],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    throw new VisionError(timedOut ? `${model} timed out` : `${model} could not be reached`, true);
  }

  if (!res.ok) {
    const detail = await apiErrorDetail(res);
    throw new VisionError(
      `${model} returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
      RETRYABLE_STATUSES.has(res.status),
    );
  }

  const data: unknown = await res.json();
  const candidates = isRecord(data) && Array.isArray(data.candidates) ? data.candidates : [];
  const content = isRecord(candidates[0]) ? candidates[0].content : undefined;
  const parts = isRecord(content) && Array.isArray(content.parts) ? content.parts : [];
  // Skip "thought" parts some models return alongside the answer.
  const text = parts
    .map((p: unknown) => (isRecord(p) && p.thought !== true && typeof p.text === "string" ? p.text : ""))
    .join("");
  try {
    return parseModelJson(text);
  } catch {
    throw new VisionError(`${model} returned no usable JSON`, true);
  }
}

/** Try each Gemini model until one succeeds, within an overall time budget. */
async function extractWithGemini(apiKey: string, input: BillInput): Promise<{ raw: unknown; model: string }> {
  const deadline = Date.now() + GEMINI_TOTAL_BUDGET_MS;
  let lastError = "Gemini did not respond in time";
  for (const [index, model] of GEMINI_MODELS.entries()) {
    const remaining = deadline - Date.now();
    if (remaining < 5_000) break;
    // Lite models answer a bill in ~15 s, so give up early and try the next one;
    // the last model gets whatever budget is left (the full model can take ~35 s).
    const isLast = index === GEMINI_MODELS.length - 1;
    try {
      const raw = await callGeminiModel(apiKey, input, model, isLast ? remaining : Math.min(GEMINI_ATTEMPT_TIMEOUT_MS, remaining));
      return { raw, model };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(`[parse-bill] ${lastError}`);
      // Bad-request or auth errors (400/401/403) will not improve with another model.
      if (err instanceof VisionError && !err.retryable) break;
    }
  }
  throw new Error(lastError);
}

async function callOpenAI(apiKey: string, input: BillInput): Promise<unknown> {
  const dataUrl = `data:${input.mimeType};base64,${input.base64}`;
  const attachment =
    input.mimeType === "application/pdf"
      ? { type: "file", file: { filename: input.fileName.endsWith(".pdf") ? input.fileName : "bill.pdf", file_data: dataUrl } }
      : { type: "image_url", image_url: { url: dataUrl } };

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: [{ type: "text", text: EXTRACTION_PROMPT }, attachment] }],
    }),
    signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = await apiErrorDetail(res);
    throw new Error(`${OPENAI_MODEL} returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }

  const data: unknown = await res.json();
  const choices = isRecord(data) && Array.isArray(data.choices) ? data.choices : [];
  const message = isRecord(choices[0]) ? choices[0].message : undefined;
  const text = isRecord(message) && typeof message.content === "string" ? message.content : "";
  return parseModelJson(text);
}

export async function POST(request: Request): Promise<Response> {
  let parsed: ParsedRequest;
  try {
    parsed = await readRequest(request);
  } catch (err) {
    if (err instanceof RequestError) return json({ ok: false, error: err.message }, err.status);
    return json({ ok: false, error: "Could not read the upload." }, 400);
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (parsed.demo || (!geminiKey && !openaiKey)) {
    await delay(FALLBACK_DELAY_MS);
    return json({
      ok: true,
      fields: FALLBACK_FIELDS,
      fallbackUsed: true,
      source: "demo_fallback",
      notes: parsed.demo
        ? "Sample extraction: these demo values were not read from a file."
        : "No vision API key is configured, so these are demo values, not read from your file. Edit them to match your bill.",
    });
  }

  if (!parsed.input) {
    return json({ ok: false, error: "Attach a bill image or PDF to read." }, 400);
  }

  const succeed = (raw: unknown, source: ParseBillSource, model: string) =>
    json({
      ok: true,
      fields: coerceParsedBillFields(raw, currentMonth()),
      fallbackUsed: false,
      source,
      notes: `Read automatically by ${model}. Check every value against your bill before applying.`,
    });

  let reason = "unknown error";
  if (geminiKey) {
    try {
      const { raw, model } = await extractWithGemini(geminiKey, parsed.input);
      return succeed(raw, "gemini", model);
    } catch (err) {
      reason = err instanceof Error ? err.message : reason;
    }
  }
  if (openaiKey) {
    try {
      return succeed(await callOpenAI(openaiKey, parsed.input), "openai", OPENAI_MODEL);
    } catch (err) {
      reason =
        err instanceof Error && err.name === "TimeoutError" ? `${OPENAI_MODEL} timed out` : err instanceof Error ? err.message : reason;
    }
  }

  console.error(`[parse-bill] extraction failed: ${reason}`);
  return json(
    { ok: false, error: `Could not read the bill automatically (${reason}). Try again, use a clearer photo, or enter the values manually.` },
    502,
  );
}
