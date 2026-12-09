/**
 * Anime Hub multi-source catalogue foundation.
 *
 * This module deliberately contains provider-neutral identity and merge rules.
 * Provider adapters must map their records into this contract before merging.
 * A provider's numeric ID is never treated as globally unique.
 */

export type CatalogueProvider = "tmdb" | "anilist" | "jikan" | "kitsu";

export type CatalogueFormat =
  | "TV" | "TV_SHORT" | "MOVIE" | "SPECIAL" | "OVA" | "ONA"
  | "MUSIC" | "UNKNOWN";

export type CatalogueRelation =
  | "PREQUEL" | "SEQUEL" | "SIDE_STORY" | "SPIN_OFF"
  | "SUMMARY" | "FULL_STORY" | "COMPILATION" | "PARENT" | "ALTERNATIVE"
  | "ADAPTATION" | "CHARACTER" | "OTHER";

export interface CatalogueRecord {
  provider: CatalogueProvider;
  providerId: string;
  mediaType: "ANIME" | "MOVIE" | "TV" | "UNKNOWN";
  format: CatalogueFormat;
  titles: {
    english?: string;
    romaji?: string;
    native?: string;
    preferred?: string;
  };
  aliases: string[];
  year?: number | null;
  startDate?: string;
  poster?: string;
  synopsis?: string;
  externalIds: Partial<Record<CatalogueProvider, string>>;
  sources: CatalogueProvider[];
  relations?: Array<{
    provider: CatalogueProvider;
    providerId: string;
    relation: CatalogueRelation;
  }>;
}

const FORMAT_ALIASES: Record<string, CatalogueFormat> = {
  TV: "TV", TV_SHORT: "TV_SHORT", TVSHORT: "TV_SHORT",
  MOVIE: "MOVIE", FILM: "MOVIE", SPECIAL: "SPECIAL",
  OVA: "OVA", OAD: "OVA", ONA: "ONA", WEB: "ONA",
  MUSIC: "MUSIC", UNKNOWN: "UNKNOWN",
};

const RELATION_ALIASES: Record<string, CatalogueRelation> = {
  PREQUEL: "PREQUEL", SEQUEL: "SEQUEL",
  SIDE_STORY: "SIDE_STORY", SIDESTORY: "SIDE_STORY",
  SPIN_OFF: "SPIN_OFF", SPINOFF: "SPIN_OFF",
  SUMMARY: "SUMMARY", FULL_STORY: "FULL_STORY", COMPILATION: "COMPILATION",
  PARENT: "PARENT", PARENT_STORY: "PARENT",
  ALTERNATIVE: "ALTERNATIVE", ALTERNATIVE_VERSION: "ALTERNATIVE",
  ADAPTATION: "ADAPTATION", CHARACTER: "CHARACTER",
  OTHER: "OTHER", UNKNOWN: "OTHER",
  "SIDE STORY": "SIDE_STORY", "SPIN-OFF": "SPIN_OFF",
  "ALTERNATIVE VERSION": "ALTERNATIVE", "PARENT STORY": "PARENT",
  "FULL STORY": "FULL_STORY",
};

export function normalizeAnimeTitle(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeAnimeFormat(value: unknown): CatalogueFormat {
  const key = String(value ?? "UNKNOWN").trim().toUpperCase().replace(/[\s-]+/g, "_");
  return FORMAT_ALIASES[key] ?? "UNKNOWN";
}

export function normalizeAnimeRelation(value: unknown): CatalogueRelation {
  const key = String(value ?? "OTHER").trim().toUpperCase().replace(/[\s-]+/g, "_");
  return RELATION_ALIASES[key] ?? "OTHER";
}

export function catalogueTitles(record: Partial<CatalogueRecord>): string[] {
  return [...new Set([
    record.titles?.english,
    record.titles?.romaji,
    record.titles?.native,
    record.titles?.preferred,
    ...(Array.isArray(record.aliases) ? record.aliases : []),
  ].map((title) => String(title ?? "").trim()).filter(Boolean))];
}

/**
 * Returns a match score only when identity evidence is sufficiently strong.
 * Shared provider IDs are decisive. Name-only matching requires an exact
 * normalized alias, compatible format and a close release year.
 */
export function scoreCatalogueMatch(
  left: Partial<CatalogueRecord>,
  right: Partial<CatalogueRecord>,
): number {
  const leftIds = { ...(left.externalIds ?? {}) };
  if (left.provider && left.providerId) leftIds[left.provider] = left.providerId;
  const rightIds = { ...(right.externalIds ?? {}) };
  if (right.provider && right.providerId) rightIds[right.provider] = right.providerId;

  for (const provider of Object.keys(leftIds) as CatalogueProvider[]) {
    if (leftIds[provider] && rightIds[provider] && leftIds[provider] === rightIds[provider]) {
      return 100;
    }
  }

  const leftFormat = normalizeAnimeFormat(left.format);
  const rightFormat = normalizeAnimeFormat(right.format);
  if (leftFormat !== "UNKNOWN" && rightFormat !== "UNKNOWN" && leftFormat !== rightFormat) return 0;

  const rightTitles = new Set(catalogueTitles(right).map(normalizeAnimeTitle).filter(Boolean));
  const exactTitle = catalogueTitles(left).some((title) => rightTitles.has(normalizeAnimeTitle(title)));
  if (!exactTitle) return 0;

  const leftYear = Number(left.year);
  const rightYear = Number(right.year);
  if (Number.isFinite(leftYear) && Number.isFinite(rightYear)) {
    const difference = Math.abs(leftYear - rightYear);
    if (difference > 1) return 0;
    return difference === 0 ? 92 : 86;
  }
  return 80;
}

/** Merge only records that pass the conservative identity matcher. */
export function mergeCatalogueRecords(
  records: CatalogueRecord[],
): CatalogueRecord[] {
  const merged: CatalogueRecord[] = [];

  for (const incoming of records) {
    const match = merged.find((existing) => scoreCatalogueMatch(existing, incoming) >= 80);
    if (!match) {
      merged.push({
        ...incoming,
        aliases: [...new Set(catalogueTitles(incoming))],
        externalIds: {
          ...(incoming.externalIds ?? {}),
          [incoming.provider]: incoming.providerId,
        },
        sources: [...new Set([...(incoming.sources ?? []), incoming.provider])],
        relations: [...(incoming.relations ?? [])],
      });
      continue;
    }

    match.aliases = [...new Set([...catalogueTitles(match), ...catalogueTitles(incoming)])];
    match.externalIds = {
      ...(match.externalIds ?? {}),
      ...(incoming.externalIds ?? {}),
      [incoming.provider]: incoming.providerId,
    };
    match.sources = [...new Set([...(match.sources ?? []), ...(incoming.sources ?? []), incoming.provider])];
    match.relations = [...(match.relations ?? []), ...(incoming.relations ?? [])]
      .filter((relation, index, all) =>
        all.findIndex((other) =>
          other.provider === relation.provider &&
          other.providerId === relation.providerId &&
          other.relation === relation.relation
        ) === index
      );

    // Keep existing trusted display fields; fill gaps rather than overwriting
    // one provider's value with a conflicting value from another provider.
    match.titles = {
      english: match.titles?.english || incoming.titles?.english,
      romaji: match.titles?.romaji || incoming.titles?.romaji,
      native: match.titles?.native || incoming.titles?.native,
      preferred: match.titles?.preferred || incoming.titles?.preferred,
    };
    match.year = match.year ?? incoming.year ?? null;
    match.startDate = match.startDate || incoming.startDate;
    match.poster = match.poster || incoming.poster;
    match.synopsis = match.synopsis || incoming.synopsis;
  }

  return merged;
}
