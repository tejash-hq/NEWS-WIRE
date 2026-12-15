/**
 * Utility to sanitize news text: decodes HTML entities (like &nbsp;, &amp;),
 * strips trailing noise (like "Details here.&nbsp;"), and removes raw HTML tags.
 */
export function sanitizeNewsText(text: string): string {
  if (!text) return '';

  return text
    // Strip raw HTML tags
    .replace(/<[^>]*>/g, '')
    // Decode common HTML entities
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '…')
    .replace(/&#\d+;/g, '') // strip remaining numeric entities
    // Remove annoying trailing text fragments
    .replace(/\s*Details here\.?\s*$/i, '')
    .replace(/\s*Read more\.?\s*$/i, '')
    .replace(/\s*Click here for details\.?\s*$/i, '')
    // Normalize whitespace
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts raw external URLs from article text if present
 */
export function extractUrlFromText(text: string): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s"'<>()]+/i);
  return match ? match[0] : null;
}

/**
 * Clean full content by removing repetitive inline "Read full story at: https://..." headers
 */
export function cleanFullContent(text: string): string {
  let cleaned = sanitizeNewsText(text);
  
  // Remove trailing "[Original Source: ...] Read full story at: https://..." string blocks
  cleaned = cleaned.replace(/\[Original Source:[^\]]+\]\s*Read full story at:\s*https?:\/\/\S+/gi, '');
  cleaned = cleaned.replace(/Read full story at:\s*https?:\/\/\S+/gi, '');
  
  return cleaned.trim();
}
