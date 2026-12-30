/** Sign-up may skip account creation only for a real signed-in account.
 *  A guest session has a local user object but no account to attach a
 *  profile to, so it must still create one. */
export function hasSignedInAccount(user: { isGuest?: boolean } | null | undefined): boolean {
  return !!user && !user.isGuest;
}
