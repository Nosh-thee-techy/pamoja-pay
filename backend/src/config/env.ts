import { z } from "zod";

// Secrets are optional here so a health check and the test suite can boot
// without them. The server process requires DATABASE_URL before it listens.
// A recovery phrase is not a config key and must not become one.
const schema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
  JWT_SECRET: z.string().min(1).optional(),
  DEMETER_API_KEY: z.string().min(1).optional(),
  LLM_API_KEY: z.string().min(1).optional(),
  LLM_MODEL: z.string().min(1).optional(),
  MSINGI_API_KEY: z.string().min(1).optional(),
  MSINGI_BASE_URL: z.string().url().optional(),
  MSINGI_VOICE: z.string().min(1).max(40).optional(),
  WEB_ORIGIN: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(3000),
  // Demo clock unless this is explicitly production. Fee stays inside 0..100.
  CLOCK: z.enum(["demo", "production"]).default("demo"),
  FEE_BPS: z.coerce.number().int().min(0).max(100).default(50),
  CARDANO_NETWORK: z.string().min(1).default("preprod"),
  SIM_ENABLED: z.enum(["true", "false"]).optional(),
});

export type AppConfig = z.infer<typeof schema>;

function blankToUndefined(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  return schema.parse({
    DATABASE_URL: blankToUndefined(env.DATABASE_URL),
    JWT_SECRET: blankToUndefined(env.JWT_SECRET),
    DEMETER_API_KEY: blankToUndefined(env.DEMETER_API_KEY),
    LLM_API_KEY: blankToUndefined(env.LLM_API_KEY),
    LLM_MODEL: blankToUndefined(env.LLM_MODEL),
    MSINGI_API_KEY: blankToUndefined(env.MSINGI_API_KEY),
    MSINGI_BASE_URL: blankToUndefined(env.MSINGI_BASE_URL),
    MSINGI_VOICE: blankToUndefined(env.MSINGI_VOICE),
    WEB_ORIGIN: blankToUndefined(env.WEB_ORIGIN),
    PORT: env.PORT === undefined || env.PORT.trim() === "" ? undefined : env.PORT,
    CLOCK: blankToUndefined(env.CLOCK),
    FEE_BPS: blankToUndefined(env.FEE_BPS),
    CARDANO_NETWORK: blankToUndefined(env.CARDANO_NETWORK),
    SIM_ENABLED: blankToUndefined(env.SIM_ENABLED),
  });
}
