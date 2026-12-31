import { requireAccess } from "@/lib/access";
import { parseEntries, record } from "@/lib/library";
import { checkOrigin, HttpError, readJson, respond } from "@/lib/server";
import { loadLibrary, saveLibrary } from "@/lib/storage";

export async function GET() {
  return respond(async () => {
    await requireAccess();
    return loadLibrary();
  });
}
export async function POST(request: Request) {
  return respond(async () => {
    checkOrigin(request);
    await requireAccess();
    const data = record(await readJson(request));
    if (typeof data.revision !== "number") throw new HttpError(400, "A collection revision is required.");
    return saveLibrary(parseEntries(data.entries), data.revision);
  });
}
