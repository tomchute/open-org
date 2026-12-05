/**
 * The "Link Discord" start step answers with a same-origin page holding one ordinary link to Discord's
 * authorise URL (A-1). This reads that link back out of the page, as a browser user would follow it.
 */
export async function discordAuthorizeUrl(start: Response): Promise<URL> {
  if (start.status !== 200) throw new Error(`link start answered ${start.status}`);
  const html = await start.text();
  const tag = /<a\b[^>]*\bid="continue-to-discord"[^>]*>/.exec(html);
  const href = tag === null ? null : /\bhref="([^"]*)"/.exec(tag[0]);
  if (href === null || href[1] === undefined) throw new Error("no continue-to-discord link on the page");
  return new URL(href[1].replaceAll("&amp;", "&"));
}

export async function discordStateFrom(start: Response): Promise<string> {
  return (await discordAuthorizeUrl(start)).searchParams.get("state") as string;
}
