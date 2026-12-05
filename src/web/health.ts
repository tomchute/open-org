import type { Hono } from "hono";
import type { Db } from "../db/connection.js";
import type { AppEnv } from "./types.js";

/** `/healthz`: 200 while the database answers, 503 otherwise. Public; reveals nothing else. */
export function registerHealth(app: Hono<AppEnv>, db: Db): void {
  app.get("/healthz", (c) => {
    try {
      db.prepare("select 1").get();
      return c.json({ status: "ok" });
    } catch {
      return c.json({ status: "unavailable" }, 503);
    }
  });
}
