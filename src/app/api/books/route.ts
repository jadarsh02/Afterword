import { searchBooks } from "@/lib/catalog";
import { respond } from "@/lib/server";

export async function GET(request: Request) {
  return respond(async () => ({ books: await searchBooks(new URL(request.url).searchParams.get("q") ?? "") }));
}
