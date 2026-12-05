import { raw } from "hono/html";
import type { PropsWithChildren } from "hono/jsx";
import type { Actor, Role } from "../types.js";
import { CsrfField } from "./csrf-field.js";

export interface NavItem {
  label: string;
  href: string;
}

/** The navigation a role sees. People and Settings are Admin only (AC-8.7). */
export function navFor(role: Role): NavItem[] {
  const items: NavItem[] = [
    { label: "Home", href: "/" },
    { label: "My record", href: "/me" },
    { label: "Help", href: "/help" },
  ];
  if (role === "admin") items.push({ label: "People", href: "/people" }, { label: "Settings", href: "/settings" });
  return items;
}

export interface LayoutProps {
  title: string;
  /** Signed-in person; omit on signed-out pages (no navigation is shown). */
  actor?: Actor;
  /** A message already mapped from a fixed list (see `flash`). */
  notice?: string;
}

export function Layout(props: PropsWithChildren<LayoutProps>) {
  const { title, actor, notice, children } = props;
  return (
    <>
      {raw("<!DOCTYPE html>")}
      <html lang="en-GB">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title} - Open Org</title>
          <link rel="stylesheet" href="/static/style.css" />
        </head>
        <body>
          <a class="skip" href="#main">
            Skip to content
          </a>
          <header class="site-header">
            <span class="brand">Open Org</span>
            {actor ? (
              <>
                <nav aria-label="Main">
                  <ul>
                    {navFor(actor.role).map((item) => (
                      <li>
                        <a href={item.href}>{item.label}</a>
                      </li>
                    ))}
                  </ul>
                </nav>
                <div class="who">
                  <span>{actor.displayName}</span>
                  <form method="post" action="/logout">
                    <CsrfField token={actor.csrfToken} />
                    <button type="submit">Sign out</button>
                  </form>
                </div>
              </>
            ) : null}
          </header>
          <main id="main">
            {notice ? (
              <p class="notice" role="status">
                {notice}
              </p>
            ) : null}
            <h1>{title}</h1>
            {children}
          </main>
        </body>
      </html>
    </>
  );
}
