/** Domains / categories that should never appear in student filters. */
const BLOCKED_LABELS = new Set(['i', 'kj', '']);

/**
 * Clean admin/API domain & category labels for student UI:
 * drop junk (`i`, `kj`), fix common typos, dedupe (case-insensitive).
 * Preserves original casing for DB matching; use `displayCatalogLabel` for UI.
 */
export function sanitizeCatalogLabels(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    if (typeof raw !== 'string') continue;
    let name = raw.trim().replace(/LANGAUGES/gi, 'LANGUAGES');
    if (!name) continue;
    if (BLOCKED_LABELS.has(name.toLowerCase())) continue;
    if (name.length <= 1) continue;

    const key = name.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function displayCatalogLabel(name: string): string {
  return String(name || '')
    .trim()
    .replace(/LANGAUGES/gi, 'LANGUAGES')
    .toUpperCase();
}

/** Insert BTech after Inter (10+2) when missing. */
export function ensureBtechDomain(domains: string[]): string[] {
  const list = [...domains];
  const hasBtech = list.some((d) => /^B\s*-?\s*TECH/i.test(d));
  if (hasBtech) return list;

  const interIdx = list.findIndex((d) => /INTER/i.test(d) || /10\s*\+\s*2/.test(d));
  const label = 'BTech';
  if (interIdx >= 0) list.splice(interIdx + 1, 0, label);
  else list.push(label);
  return list;
}
