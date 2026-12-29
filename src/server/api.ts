import type { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { can, type Permission } from "@/services/permissions";
import { ApiError, STATUS, type ErrorCode } from "./api-error";
import { getUser, type CurrentUser } from "./session";

const errorResponse = (code: ErrorCode, fields: string[] = []) =>
  Response.json({ error: code, fields }, { status: STATUS[code] });

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; // Not a browser cross-site request; the cookie is SameSite=Lax too.
  return [process.env.BETTER_AUTH_URL, request.url].some(
    (url) => url && URL.canParse(url) && new URL(url).origin === origin,
  );
}

function toErrorResponse(error: unknown): Response {
  if (error instanceof ApiError) return errorResponse(error.code, error.fields);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return errorResponse("duplicate");
    // P2003: the shift, product or employee it points to does not exist.
    if (error.code === "P2025" || error.code === "P2003") return errorResponse("notFound");
  }
  console.error(error);
  return errorResponse("server");
}

/** Next.js resolves `params` to undefined for routes without a [segment]. */
type Context = { params: Promise<Record<string, string> | undefined> };
type HandlerArgs<T> = { user: CurrentUser; input: T; id: string; request: Request };

/** Wraps every API route: checks session, role, origin and input before the handler runs. */
export function route<S extends z.ZodType | null>(
  permission: Permission,
  schema: S,
  handler: (args: HandlerArgs<S extends z.ZodType ? z.output<S> : null>) => Promise<unknown>,
) {
  return async (request: Request, context?: Context): Promise<Response> => {
    try {
      const user = await getUser(request.headers);
      if (!user) return errorResponse("unauthenticated");
      if (!can(user.role, permission)) return errorResponse("forbidden");
      if (request.method !== "GET" && !isSameOrigin(request)) return errorResponse("forbidden");

      let input: unknown = null;
      if (schema) {
        const parsed = schema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) {
          return errorResponse("invalid", [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")))]);
        }
        input = parsed.data;
      }
      const { id = "" } = (await context?.params) ?? {};
      const result = await handler({ user, input: input as never, id, request });
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}
