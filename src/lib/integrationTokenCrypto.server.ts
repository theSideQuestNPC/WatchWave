function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function encryptionKey(environmentVariable: string): Promise<CryptoKey> {
  const value = process.env[environmentVariable]?.trim();
  if (!value) {
    throw new Error(`${environmentVariable} is not configured on the server.`);
  }

  // Accept a base64-encoded 32-byte key as-is; any other secret string is
  // stretched to 32 bytes with SHA-256 so generated secrets work too.
  let bytes: Uint8Array | null = null;
  try {
    const decoded = base64ToBytes(value);
    if (decoded.byteLength === 32) bytes = decoded;
  } catch {
    bytes = null;
  }
  if (!bytes) {
    bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", toArrayBuffer(new TextEncoder().encode(value))),
    );
  }
  return crypto.subtle.importKey("raw", toArrayBuffer(bytes), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptIntegrationToken(
  value: string,
  environmentVariable: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    await encryptionKey(environmentVariable),
    toArrayBuffer(new TextEncoder().encode(value)),
  );
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function decryptIntegrationToken(
  value: string,
  environmentVariable: string,
): Promise<string> {
  const [version, ivText, cipherText] = value.split(".");
  if (version !== "v1" || !ivText || !cipherText) {
    throw new Error("Stored integration credentials need to be reconnected.");
  }
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(base64ToBytes(ivText)) },
      await encryptionKey(environmentVariable),
      toArrayBuffer(base64ToBytes(cipherText)),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw new Error("Stored integration credentials could not be decrypted. Reconnect the provider.");
  }
}
