import { createHmac, timingSafeEqual } from "node:crypto";
import { InputError } from "./library";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const sessionCookie = "afterword-session";
export const sessionSeconds = 7 * 24 * 60 * 60;

function accessSecret(): string {
  const secret = process.env.AFTERWORD_ACCESS_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpError(503, "Personal access is not configured. Set AFTERWORD_ACCESS_SECRET to a random secret of at least 32 characters.");
  }
  return secret;
}
function equal(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function sign(value: string) {
  return createHmac("sha256", accessSecret()).update(value).digest("hex");
}
export function verifyAccess(value: unknown): boolean {
  const secret = accessSecret();
  return typeof value === "string" && value.length <= 512 && equal(value, secret);
}
export function createSession(now = Date.now()): string {
  const issued = String(Math.floor(now / 1000));
  return `${issued}.${sign(issued)}`;
}
export function validateSession(value: string | undefined, now = Date.now()): boolean {
  accessSecret();
  if (!value || !/^\d{10,12}\.[a-f0-9]{64}$/.test(value)) return false;
  const [issued, signature] = value.split(".");
  const age = Math.floor(now / 1000) - Number(issued);
  return age >= 0 && age < sessionSeconds && equal(signature, sign(issued));
}
export function checkOrigin(request: Request): void {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    throw new HttpError(403, "This request must come from the same website origin.");
  }
}
export async function readJson(request: Request, limit = 2_000_000): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > limit) throw new HttpError(413, "Request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "A JSON request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, "Request is too large.");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) throw new HttpError(400, "Invalid JSON request.");
    throw error;
  }
}
export async function respond(action: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await action(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError || error instanceof InputError) {
      return Response.json({ error: error.message }, {
        status: error instanceof HttpError ? error.status : 400,
        headers: { "Cache-Control": "no-store" },
      });
    }
    console.error("[afterword] Unexpected server failure.", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "An unexpected server error occurred. Please retry." }, { status: 500 });
  }
}
