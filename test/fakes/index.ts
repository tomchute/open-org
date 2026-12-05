import type { Ports } from "../../src/ports/index.js";
import { FakeClaude } from "./claude.js";
import { FakeClock } from "./clock.js";
import { FakeDiscord } from "./discord.js";
import { FakeGoogleDirectory } from "./google-directory.js";
import { FakeGoogleSignIn } from "./google-signin.js";

export { FakeClaude, FakeClock, FakeDiscord, FakeGoogleDirectory, FakeGoogleSignIn };

export interface Fakes {
  clock: FakeClock;
  googleSignIn: FakeGoogleSignIn;
  googleDirectory: FakeGoogleDirectory;
  discord: FakeDiscord;
  claude: FakeClaude;
  ports: Ports;
}

export function makeFakes(opts: { now?: Date | string } = {}): Fakes {
  const clock = new FakeClock(opts.now);
  const googleSignIn = new FakeGoogleSignIn();
  const googleDirectory = new FakeGoogleDirectory();
  const discord = new FakeDiscord();
  const claude = new FakeClaude();
  return { clock, googleSignIn, googleDirectory, discord, claude, ports: { googleSignIn, googleDirectory, discord, claude, clock } };
}
