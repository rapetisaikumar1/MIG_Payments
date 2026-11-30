import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "@/lib/errors";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function handleError(error: unknown) {
  if (error instanceof AppError) {
    return json({ error: error.message }, error.status);
  }
  if (error instanceof ZodError) {
    return json({ error: error.issues[0]?.message ?? "Check the form and try again" }, 400);
  }
  // request.json() throws SyntaxError on a malformed body; that is a bad request, not a 500.
  if (error instanceof SyntaxError) {
    return json({ error: "Check the form and try again" }, 400);
  }
  console.error(error);
  return json({ error: "Something went wrong. Try again." }, 500);
}
