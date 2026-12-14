import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyServerOptions } from "fastify";
import type { Db } from "./db/index.js";
import { HttpError } from "./http.js";
import { requestLoggerOptions } from "./logger.js";
import { registerAccount } from "./routes/account.js";
import { registerAgent } from "./routes/agent.js";
import { registerAuth } from "./routes/auth.js";
import { registerHealth } from "./routes/health.js";
import { registerPayments } from "./routes/payments.js";
import { defaultRuntime, type Runtime } from "./services/runtime.js";

export type AppOptions = {
  db: Db;
  logger?: FastifyServerOptions["logger"];
  runtime?: Partial<Runtime>;
  /** The built web app. Defaults to web/dist under the working directory. */
  webDist?: string;
};

// The web app calls the API under /api, and its own screens use paths such
// as /goals that are also API routes. A request that arrived under /api is
// marked here so it is never answered with a screen.
const viaApi = new WeakSet<object>();

// One error shape for every response that is not a successful payload.
// 500 messages stay generic so a driver error cannot leak a connection string.
export type ErrorBody = {
  error: {
    code: string;
    message: string;
  };
};

export function errorBody(status: number, message: string): ErrorBody {
  const code =
    status === 404
      ? "not_found"
      : status === 401
        ? "unauthorized"
        : status === 403
          ? "forbidden"
          : status === 409
            ? "conflict"
            : status === 429
              ? "rate_limited"
              : status >= 500
                ? "internal"
                : "bad_request";
  return {
    error: {
      code,
      message: status >= 500 ? "Internal error" : message,
    },
  };
}

export function buildApp(options: AppOptions) {
  const runtime = defaultRuntime(options.runtime);
  const app = Fastify({
    logger: options.logger === undefined ? requestLoggerOptions() : options.logger,
    rewriteUrl(request) {
      const url = request.url ?? "/";
      if (url !== "/api" && !url.startsWith("/api/") && !url.startsWith("/api?")) return url;
      viaApi.add(request);
      return url.slice("/api".length) || "/";
    },
  });
  // Plugins are flushed by ready(). Cookie and CORS apply to every route.
  app.register(cookie);
  app.register(cors, {
    origin: runtime.webOrigin ?? false,
    credentials: true,
  });
  app.register(rateLimit, { global: false });

  // A browser opening or refreshing a screen gets the web app, even when the
  // same path is an API route. Calls under /api, and /health, are never a screen.
  const webDist = options.webDist ?? join(process.cwd(), "web", "dist");
  app.addHook("onRequest", (request, reply, done) => {
    if (request.method !== "GET" || viaApi.has(request.raw)) return done();
    const path = request.url.split("?")[0] ?? "/";
    if (path === "/health") return done();
    const served = serveWeb(webDist, path, request.headers.accept ?? "");
    if (!served) return done();
    reply.type(served.type).send(served.stream);
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send(errorBody(404, "Not found"));
  });

  app.setErrorHandler((error: unknown, request, reply) => {
    const status =
      error instanceof HttpError
        ? error.statusCode
        : typeof error === "object" &&
            error !== null &&
            "statusCode" in error &&
            typeof error.statusCode === "number"
          ? error.statusCode
          : 500;
    const message = error instanceof Error ? error.message : "Internal error";
    // Log the status and the path, not the request body or headers.
    request.log.error({ status, url: request.url }, "request failed");
    reply.code(status).send(errorBody(status, message));
  });

  registerHealth(app, options.db);
  registerAuth(app, options.db, runtime);
  registerAccount(app, options.db, runtime);
  registerPayments(app, options.db, runtime);
  registerAgent(app, options.db, runtime);
  return app;
}

const webTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

/**
 * A file from the built web app, or its index page for a browser navigation.
 * Null when there is no build, or when the request is not for the web app.
 */
function serveWeb(
  dist: string,
  path: string,
  accept: string,
): { type: string; stream: ReturnType<typeof createReadStream> } | null {
  if (!existsSync(dist)) return null;
  const relative = path.replace(/^\/+/, "");
  const candidate = relative.length === 0 ? "index.html" : relative;
  const root = dist.endsWith(sep) ? dist : dist + sep;
  const file = normalize(join(dist, candidate));
  // A path that climbs out of the build folder is never read.
  if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
    return { type: webTypes[extname(file)] ?? "application/octet-stream", stream: createReadStream(file) };
  }
  if (accept.includes("text/html")) {
    const index = join(dist, "index.html");
    if (existsSync(index)) return { type: webTypes[".html"]!, stream: createReadStream(index) };
  }
  return null;
}
