/** Keep the last successfully saved PIN only in the mounted signup form. */
export async function saveSignupPin(
  profileId: string,
  enabled: boolean,
  enteredPin: string,
  savedPin: string | null,
  save: (profileId: string, pin: string | null, currentPin?: string) => Promise<void>,
): Promise<string | null> {
  const nextPin = enabled ? enteredPin : null;
  if (nextPin === savedPin) return savedPin;
  await save(profileId, nextPin, savedPin ?? undefined);
  return nextPin;
}