import { NextRequest, NextResponse } from "next/server";
import { record } from "@/lib/library";
import { checkOrigin, createSession, HttpError, readJson, respond, sessionCookie, sessionSeconds, verifyAccess } from "@/lib/server";

export async function POST(request: NextRequest) {
  let session = "";
  const result = await respond(async () => {
    checkOrigin(request);
    const data = record(await readJson(request, 2048));
    if (!verifyAccess(data.token)) throw new HttpError(401, "The personal link is invalid. Open your original link, or check the server configuration.");
    session = createSession();
    return { connected: true };
  });
  if (result.ok) {
    const response = new NextResponse(result.body, { status: result.status, headers: result.headers });
    response.cookies.set(sessionCookie, session, {
      httpOnly: true, secure: process.env.NODE_ENV === "production",
      sameSite: "strict", path: "/", maxAge: sessionSeconds,
    });
    return response;
  }
  return result;
}

export async function DELETE(request: NextRequest) {
  const result = await respond(async () => {
    checkOrigin(request);
    return { connected: false };
  });
  if (!result.ok) return result;
  const response = new NextResponse(result.body, { headers: result.headers });
  response.cookies.delete(sessionCookie);
  return response;
}
