export interface DirectoryUser {
  id: string;
  primaryEmail: string;
  fullName: string;
  suspended: boolean;
  archived: boolean;
}

export interface GoogleDirectoryPort {
  /** Throws DirectoryError. */
  listUsersPage(p: { pageToken?: string }): Promise<{ users: DirectoryUser[]; nextPageToken?: string }>;
}
