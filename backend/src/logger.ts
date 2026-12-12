import type { FastifyServerOptions } from "fastify";

type LoggerOptions = Exclude<FastifyServerOptions["logger"], boolean | undefined>;

type DestinationStream = {
  write: (chunk: string) => void;
};

// Request logs keep method and url only. Bodies, cookies, and Authorization
// headers are where a session token or a pasted phrase would show up, so they
// are not serialized. Redaction is a second line of defence if a later change
// logs a wider object by mistake.
export function requestLoggerOptions(stream?: DestinationStream): LoggerOptions {
  return {
    level: "info",
    stream,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.body",
        "body",
        "password",
        "mnemonic",
        "token",
      ],
      censor: "[redacted]",
    },
    serializers: {
      // Replacing Fastify's default req serializer is what keeps the header
      // map and the parsed body out of the log line.
      req(request: { method: string; url: string }) {
        return { method: request.method, url: request.url };
      },
    },
  };
}
