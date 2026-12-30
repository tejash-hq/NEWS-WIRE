/**
 * Deterministic, zero-dependency search query compiler for LIVE WIRE.
 * Supports:
 *   - Negated terms & phrases: -term, -"exact phrase"
 *   - Exact quoted phrases: "repo rate"
 *   - OR groups separated by | or uppercase OR: nifty | sensex, rbi OR sebi
 *   - Space-separated AND clauses (default backwards-compatible mode)
 *
 * Returns null when the query is blank so callers can skip text checks entirely.
 * All clauses are pre-parsed once; the returned predicate performs pure .includes()
 * checks with zero regex allocation per item.
 */
export function compileSearchQuery(
  rawQuery: string
): ((searchableLowerText: string) => boolean) | null {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) return null;

  const negatives: string[] = [];
  const orGroups: string[][] = [];
  let currentGroup: string[] = [];
  let pendingOr = false;

  const len = trimmed.length;
  let i = 0;

  const pushPositive = (value: string) => {
    const lower = value.toLowerCase();
    if (!lower) return;
    if (pendingOr && currentGroup.length > 0) {
      currentGroup.push(lower);
    } else {
      if (currentGroup.length > 0) {
        orGroups.push(currentGroup);
      }
      currentGroup = [lower];
    }
    pendingOr = false;
  };

  while (i < len) {
    // Skip whitespace
    while (i < len && trimmed.charCodeAt(i) <= 32) {
      i++;
    }
    if (i >= len) break;

    const ch = trimmed[i];

    // Pipe OR operator (supports both "a | b" and "a|b")
    if (ch === '|') {
      if (currentGroup.length > 0) {
        pendingOr = true;
      }
      i++;
      continue;
    }

    // Check negation prefix: -term or -"phrase"
    let isNegated = false;
    if (ch === '-' && i + 1 < len && trimmed.charCodeAt(i + 1) > 32 && trimmed[i + 1] !== '|') {
      isNegated = true;
      i++;
    }

    let token = '';
    if (i < len && trimmed[i] === '"') {
      // Quoted phrase
      i++; // consume opening quote
      const start = i;
      while (i < len && trimmed[i] !== '"') {
        i++;
      }
      token = trimmed.slice(start, i).trim();
      if (i < len && trimmed[i] === '"') {
        i++; // consume closing quote
      }
      if (!token) {
        continue;
      }
      if (isNegated) {
        negatives.push(token.toLowerCase());
      } else {
        pushPositive(token);
      }
      continue;
    }

    // Unquoted token (stop at whitespace or pipe)
    const start = i;
    while (i < len && trimmed.charCodeAt(i) > 32 && trimmed[i] !== '|') {
      i++;
    }
    token = trimmed.slice(start, i);
    if (!token) continue;

    if (!isNegated && token === 'OR') {
      if (currentGroup.length > 0) {
        pendingOr = true;
      }
      continue;
    }

    if (isNegated) {
      negatives.push(token.toLowerCase());
    } else {
      pushPositive(token);
    }
  }

  if (currentGroup.length > 0) {
    orGroups.push(currentGroup);
  }

  if (negatives.length === 0 && orGroups.length === 0) {
    return null;
  }

  return (searchableLowerText: string): boolean => {
    for (let n = 0; n < negatives.length; n++) {
      if (searchableLowerText.includes(negatives[n])) {
        return false;
      }
    }
    for (let g = 0; g < orGroups.length; g++) {
      const branches = orGroups[g];
      let matched = false;
      for (let b = 0; b < branches.length; b++) {
        if (searchableLowerText.includes(branches[b])) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        return false;
      }
    }
    return true;
  };
}
