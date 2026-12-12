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
};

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
  });
  // Plugins are flushed by ready(). Cookie and CORS apply to every route.
  app.register(cookie);
  app.register(cors, {
    origin: runtime.webOrigin ?? false,
    credentials: true,
  });
  app.register(rateLimit, { global: false });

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
