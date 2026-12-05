import type { DirectoryUser, GoogleDirectoryPort } from "../../src/ports/google-directory.js";
import type { DirectoryError } from "../../src/ports/index.js";

export class FakeGoogleDirectory implements GoogleDirectoryPort {
  readonly calls: { method: "listUsersPage"; args: unknown[] }[] = [];
  /** Set by configure(); plan 07 asserts them. */
  requestedScopes: string[] | undefined;
  delegatedSubject: string | undefined;
  private users: DirectoryUser[] = [];
  private pageSize = 100;
  private failures = new Map<number, DirectoryError>();
  private failAll: DirectoryError | undefined;

  /** Pass through the scopes and subject the code under test built the call with. */
  configure(p: { scopes: string[]; subject: string }): void {
    this.requestedScopes = [...p.scopes];
    this.delegatedSubject = p.subject;
  }

  setUsers(users: DirectoryUser[], pageSize = 100): void {
    this.users = users.map((u) => ({ ...u }));
    this.pageSize = pageSize;
  }

  /** Fail on the n-th page (1 is the first page, requested with no token). */
  failOnPage(n: number, error: DirectoryError): void {
    this.failures.set(n, error);
  }

  /** Fail every call, whatever the page. Pass undefined to stop. */
  failAlways(error: DirectoryError | undefined): void {
    this.failAll = error;
  }

  listUsersPage(p: { pageToken?: string }): Promise<{ users: DirectoryUser[]; nextPageToken?: string }> {
    this.calls.push({ method: "listUsersPage", args: [p] });
    if (this.failAll) return Promise.reject(this.failAll);
    const start = p.pageToken === undefined ? 0 : Number(p.pageToken.replace(/^page-/, ""));
    if (!Number.isInteger(start) || start < 0) return Promise.reject(new Error("bad page token"));
    const pageNumber = Math.floor(start / this.pageSize) + 1;
    const failure = this.failures.get(pageNumber);
    if (failure) return Promise.reject(failure);
    const end = start + this.pageSize;
    const page = this.users.slice(start, end).map((u) => ({ ...u }));
    return Promise.resolve(end < this.users.length ? { users: page, nextPageToken: `page-${end}` } : { users: page });
  }
}
