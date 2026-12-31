import { getBookDetails } from "@/lib/catalog";
import { respond } from "@/lib/server";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return respond(async () => getBookDetails((await context.params).id));
}
