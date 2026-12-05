export type Role = "admin" | "board" | "team";

export const ROLES: readonly Role[] = ["admin", "board", "team"];

export interface Actor {
  personId: number;
  role: Role;
  email: string;
  displayName: string;
  csrfToken: string;
}

/** Hono environment: `c.get("actor")` is set by the authenticator, undefined when signed out. */
export type AppEnv = { Variables: { actor?: Actor } };
