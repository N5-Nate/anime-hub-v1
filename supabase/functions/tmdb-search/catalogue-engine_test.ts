import {
  mergeCatalogueRecords,
  normalizeAnimeFormat,
  normalizeAnimeRelation,
  normalizeAnimeTitle,
  scoreCatalogueMatch,
  type CatalogueRecord,
} from "./catalogue-engine.ts";

function assertEquals<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function record(
  provider: CatalogueRecord["provider"],
  providerId: string,
  overrides: Partial<CatalogueRecord> = {},
): CatalogueRecord {
  return {
    provider,
    providerId,
    mediaType: "ANIME",
    format: "TV",
    titles: { english: "Frieren: Beyond Journey's End" },
    aliases: [],
    year: 2023,
    externalIds: {},
    sources: [provider],
    ...overrides,
  };
}

Deno.test("normalises titles without dropping non-Latin characters", () => {
  assertEquals(
    normalizeAnimeTitle("  Frieren: Beyond Journey’s End  "),
    "frieren beyond journey s end",
    "English title normalisation",
  );
  assertEquals(normalizeAnimeTitle("フリーレン"), "フリーレン", "Japanese title preservation");
});

Deno.test("normalises provider formats and relationship labels", () => {
  assertEquals(normalizeAnimeFormat("TV Short"), "TV_SHORT", "TV short format");
  assertEquals(normalizeAnimeFormat("film"), "MOVIE", "film format");
  assertEquals(normalizeAnimeRelation("Side Story"), "SIDE_STORY", "side-story relation");
  assertEquals(normalizeAnimeRelation("spin-off"), "SPIN_OFF", "spin-off relation");
  assertEquals(normalizeAnimeRelation("Full Story"), "FULL_STORY", "full-story relation");
});

Deno.test("matches exact titles conservatively across providers", () => {
  const anilist = record("anilist", "123");
  const kitsu = record("kitsu", "456", {
    titles: { english: "Frieren: Beyond Journey’s End" },
  });
  assertEquals(scoreCatalogueMatch(anilist, kitsu), 92, "same-title same-year match");

  const laterSeason = record("jikan", "789", { year: 2028 });
  assertEquals(scoreCatalogueMatch(anilist, laterSeason), 0, "distant release years must not merge");

  const movie = record("tmdb", "999", { format: "MOVIE" });
  assertEquals(scoreCatalogueMatch(anilist, movie), 0, "different formats must not merge");

  const unrelated = record("kitsu", "1000", {
    titles: { english: "A Different Anime" },
  });
  assertEquals(scoreCatalogueMatch(anilist, unrelated), 0, "different titles must not merge");
});

Deno.test("merges provider IDs without treating numeric IDs as globally unique", () => {
  const merged = mergeCatalogueRecords([
    record("anilist", "123"),
    record("kitsu", "456"),
  ]);

  assertEquals(merged.length, 1, "matching provider records should form one catalogue item");
  assertEquals(merged[0].externalIds.anilist, "123", "AniList ID should be retained");
  assertEquals(merged[0].externalIds.kitsu, "456", "Kitsu ID should be retained");
  assertEquals(merged[0].sources.includes("anilist"), true, "AniList provenance should be retained");
  assertEquals(merged[0].sources.includes("kitsu"), true, "Kitsu provenance should be retained");
});
