// Sanitize arbitrary user-supplied text before we persist or render it.
// Strips angle brackets, control characters, collapses whitespace, and hard-
// caps the length so it can't blow past UI containers.
export function sanitizeName(input: string, max = 40): string {
  if (!input) return "";

  let cleaned = "";
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    if (code === 60 || code === 62) continue;
    if (code < 32 || code === 127) continue;
    cleaned += ch;
  }

  return cleaned.replace(/\s+/g, " ").trim().slice(0, max);
}

export function sanitizeUsername(input: string): string {
  return sanitizeName(input, 24);
}

export function sanitizeHtml(input: string): string {
  if (!input) return "";

  const html = input
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<math[\s\S]*?<\/math>/gi, "")
    .replace(/\s+on[a-zA-Z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s+(srcdoc|style|xmlns|formaction|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
      "",
    )
    .replace(
      /\s(?:href|src)\s*=\s*(?:"(?:javascript:|data:text\/html)[^"]*"|'(?:javascript:|data:text\/html)[^']*'|(?:javascript:|data:text\/html)[^\s>]+)/gi,
      "",
    )
    .replace(
      /<(\/?)((?!p|br|b|strong|i|em|u|s|small|span|a|ul|ol|li|blockquote|div|img)[A-Za-z0-9-]+)[^>]*>/g,
      "$1",
    );

  return html.trim();
}
