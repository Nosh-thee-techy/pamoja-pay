import Fastify, { type FastifyServerOptions } from "fastify";
import type { Db } from "./db/index.js";
import { requestLoggerOptions } from "./logger.js";
import { registerHealth } from "./routes/health.js";

export type AppOptions = {
  db: Db;
  logger?: FastifyServerOptions["logger"];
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
  const code = status === 404 ? "not_found" : status >= 500 ? "internal" : "bad_request";
  return {
    error: {
      code,
      message: status >= 500 ? "Internal error" : message,
    },
  };
}

export function buildApp(options: AppOptions) {
  const app = Fastify({
    logger: options.logger === undefined ? requestLoggerOptions() : options.logger,
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send(errorBody(404, "Not found"));
  });

  app.setErrorHandler((error: unknown, request, reply) => {
    const status =
      typeof error === "object" &&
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
  return app;
}
