import { cookies } from "next/headers";
import { HttpError, sessionCookie, validateSession } from "./server";

export async function requireAccess() {
  const jar = await cookies();
  if (!validateSession(jar.get(sessionCookie)?.value)) {
    throw new HttpError(401, "Open your personal access link on this device to connect your collection.");
  }
}
