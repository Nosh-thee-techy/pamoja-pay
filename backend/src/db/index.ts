// The only database surface the rest of the app is allowed to use.
// `pg` implements it in the server. Tests implement it with PGlite, so
// `just test` does not need a Postgres process.

export type QueryResult<T> = {
  rows: T[];
};

export interface Db {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
}
