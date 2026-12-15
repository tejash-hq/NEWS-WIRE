/**
 * Validates that an external link uses an http: or https: scheme before rendering,
 * preventing unsafe javascript:/data: URL injection from untrusted RSS feeds.
 */
export function getSafeExternalUrl(
  rawUrl: string | undefined,
  fallbackTitle: string,
  fallbackSource: string
): string {
  if (rawUrl && rawUrl !== '#') {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // Fall through to safe Google Search link
    }
  }
  return `https://www.google.com/search?q=${encodeURIComponent(`${fallbackTitle} ${fallbackSource}`.trim())}`;
}
