export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs} ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function safeErrorMessage(error: unknown, fallback = "Unknown error"): string {
  let raw = fallback;
  if (error instanceof Error) raw = `${error.name}: ${error.message}`;
  else if (typeof error === "string") raw = error;
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (!singleLine) return fallback;
  return singleLine.length > 160 ? `${singleLine.slice(0, 157)}...` : singleLine;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
