import type { Hono } from "hono";
import type { PropsWithChildren } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import type { Panel } from "../../web/panels.js";
import type { AppEnv } from "../../web/types.js";
import { Layout } from "../../web/views/layout.js";

export interface HelpPage {
  slug: string;
  title: string;
  body: () => JSX.Element;
}

type P = PropsWithChildren;
const Section = (props: P) => <section>{props.children}</section>;

/**
 * The help pages are fixed content about Open Org itself. They hold no organisation name, domain, ID or secret, so
 * they read the same on every install.
 */
export const HELP_PAGES: readonly HelpPage[] = [
  {
    slug: "getting-started",
    title: "Getting started",
    body: () => (
      <Section>
        <p>
          Open Org is the place where your organisation keeps its governance together. You sign in with your Google Workspace account, and
          you land on the Control Centre, which is the home page.
        </p>
        <h2>The Control Centre</h2>
        <p>
          The Control Centre is made of panels. Everyone who is signed in sees the Links panel, which collects the Drive folders,
          calendars, Discord channels and documents that your Admin has chosen, and the Help panel, which lists these pages. Admins also
          see further panels and the Settings and People pages.
        </p>
        <h2>My record</h2>
        <p>
          Choose My record in the navigation to see what Open Org holds about you: your name, your email address, your role and any
          account you have linked.
        </p>
        <h2>If you cannot sign in</h2>
        <p>
          Open Org only lets in people who are active in your organisation's Google Workspace directory and who have been given a role.
          If you are turned away, ask your Admin to check that you are in the directory.
        </p>
      </Section>
    ),
  },
  {
    slug: "link-discord",
    title: "Link your Discord account",
    body: () => (
      <Section>
        <p>
          Linking your Discord account lets Open Org know which Discord member is you. It does not give Open Org any access to your
          messages.
        </p>
        <ol>
          <li>Join your organisation's Discord server, using the invitation your Admin gave you.</li>
          <li>Open Open Org and choose My record in the navigation.</li>
          <li>Press Link Discord.</li>
          <li>
            Discord asks you to approve a read-only identity request. Open Org asks only to see who you are on Discord (your Discord
            user ID and username). Approve it to finish.
          </li>
        </ol>
        <h2>If your direct messages are closed</h2>
        <p>
          In this release the only direct message Open Org sends is the test message an Admin can send you to check that it can reach
          you. If you have closed direct messages from members of the server, that message cannot be delivered, and your Admin sees
          that it failed. To fix it, allow direct messages from server members in your Discord privacy settings for that server.
        </p>
        <h2>Unlinking</h2>
        <p>
          To remove your Discord account from your record, choose My record, then press Remove under Discord. You can link it again
          later from the same page. An Admin can also remove the link.
        </p>
      </Section>
    ),
  },
  {
    slug: "roles",
    title: "Roles: what each person can see",
    body: () => (
      <Section>
        <p>Every person in Open Org has exactly one role. The role decides which pages and panels you see.</p>
        <h2>Team member</h2>
        <p>
          A Team member sees the Control Centre with the Links and Help panels, their own record, and the help pages. This is the
          starting role.
        </p>
        <h2>Board member</h2>
        <p>
          A Board member sees everything a Team member sees. Later features for the board are restricted to this role and to Admins; in
          this release a Board member's home page is the same as a Team member's.
        </p>
        <h2>Admin</h2>
        <p>
          An Admin sees everything above and also the Status panel, the People page, the Settings pages and the page for managing links.
          Only an Admin can change anyone's role, add or remove links, or change settings.
        </p>
        <h2>Hidden is not the same as allowed</h2>
        <p>
          A page that is hidden from you is also refused if you type its address. A link on the Control Centre only takes you to a
          place; it never gives you access to what is behind it. Whether you can open a Drive folder or a document is decided by Google,
          not by Open Org.
        </p>
      </Section>
    ),
  },
  {
    slug: "what-open-org-stores",
    title: "What Open Org stores about you",
    body: () => (
      <Section>
        <p>Open Org keeps a small record for each person. It holds:</p>
        <ul>
          <li>your name and your work email address, taken from your organisation's Google Workspace directory;</li>
          <li>your role: Admin, Board member or Team member;</li>
          <li>whether you are active, and when your record was created and last changed;</li>
          <li>the accounts you have linked, such as your Discord user ID and username;</li>
          <li>your Google directory ID and the sign-in subject Google gave Open Org when you first signed in, which together make sure
            the same person is always matched to the same record;</li>
          <li>a history of changes to your record: who changed your role or your links, and when;</li>
          <li>a log entry for each test message sent to you (when it was sent and whether it was delivered, never its text);</li>
          <li>your current sign-in sessions, which are removed when you sign out or when you become inactive.</li>
        </ul>
        <h2>What it does not store</h2>
        <p>
          Open Org does not store a password for you. You sign in through Google, and Open Org never sees your Google password. It does
          not read your Discord messages.
        </p>
        <h2>When someone leaves</h2>
        <p>
          When a person leaves the organisation and is no longer in the directory, their record is kept and marked inactive rather than
          deleted, so that past decisions and records that mention them still make sense. An inactive person cannot sign in.
        </p>
        <h2>Where it is kept</h2>
        <p>
          The records are kept in a database on the server that your organisation runs. They are not sent to a service run by the
          makers of Open Org.
        </p>
      </Section>
    ),
  },
  {
    slug: "install-backup-restore",
    title: "Install, backup and restore",
    body: () => (
      <Section>
        <p>This page is for the Admin who looks after the installation. The exact commands are in the README that comes with Open Org.</p>
        <h2>Install</h2>
        <p>
          Open Org runs as one container. Everything it needs to remember is kept in a single volume, mounted into the container. You
          give the container its settings, such as the web address and the Google and Discord connection details, as environment
          variables or secrets, and you start it.
        </p>
        <h2>Backup</h2>
        <p>
          To back up, copy the contents of the volume while Open Org is stopped, or use the backup command described in the README, which
          writes a consistent copy of the database. Keep backups somewhere other than the server, and treat them as private: they hold
          your people's records.
        </p>
        <h2>Restore</h2>
        <p>
          To restore, stop the container, put the backed-up files back into the volume, and start the container again. Open Org checks
          the database when it starts. The README lists the restore command and the checks to make afterwards.
        </p>
      </Section>
    ),
  },
];

export function findHelpPage(slug: string): HelpPage | undefined {
  return HELP_PAGES.find((p) => p.slug === slug);
}

/** The Help panel: the five pages as links. */
export const helpPanel: Panel = {
  id: "help",
  title: "Help",
  roles: ["admin", "board", "team"],
  order: 90,
  render() {
    return (
      <ul>
        {HELP_PAGES.map((p) => (
          <li>
            <a href={`/help/${p.slug}`}>{p.title}</a>
          </li>
        ))}
      </ul>
    );
  },
};

export function registerHelpRoutes(app: Hono<AppEnv>): void {
  app.get("/help", (c) => {
    const actor = c.get("actor");
    if (!actor) return c.text("Please sign in.", 401);
    return c.html(
      <Layout title="Help" actor={actor}>
        <ul>
          {HELP_PAGES.map((p) => (
            <li>
              <a href={`/help/${p.slug}`}>{p.title}</a>
            </li>
          ))}
        </ul>
      </Layout>,
    );
  });

  app.get("/help/:slug", (c) => {
    const actor = c.get("actor");
    if (!actor) return c.text("Please sign in.", 401);
    const page = findHelpPage(c.req.param("slug"));
    if (!page) return c.text("Not found.", 404);
    return c.html(
      <Layout title={page.title} actor={actor}>
        {page.body()}
        <p>
          <a href="/help">Back to help</a>
        </p>
      </Layout>,
    );
  });
}
