import { normalizeAnimeTitle, normalizeAnimeRelation } from "./catalogue-engine.ts";

// Anime Hub — secure TMDB search proxy
// The TMDB token is stored as a Supabase Edge Function secret.
// Supabase's gateway must keep JWT verification enabled for this function.

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://n5-nate.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const url = new URL(req.url);
    let query = url.searchParams.get("query") ?? "";
    let action = "search";
    let mediaType = "tv";
    let tmdbId = 0;
    let genreId = "";
    let studio = "";
    let year = "";
    let sort = "popularity.desc";
    let page = 1;
    let anilistId = 0;
    let titleCandidates: string[] = [];

    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (typeof body?.query === "string") query = body.query;
      if (typeof body?.action === "string") action = body.action;
      if (typeof body?.media_type === "string") mediaType = body.media_type;
      if (Number.isInteger(body?.id)) tmdbId = body.id;
      if (typeof body?.genre === "string") genreId = body.genre;
      if (typeof body?.studio === "string") studio = body.studio.trim().replace(/\s+/g, " ").slice(0, 80);
      if (typeof body?.year === "string") year = body.year;
      if (typeof body?.sort === "string") sort = body.sort;
      if (Number.isInteger(body?.page)) page = body.page;
      if (Number.isInteger(body?.anilist_id)) anilistId = body.anilist_id;
      if (Array.isArray(body?.titles)) titleCandidates = body.titles.filter((value: unknown): value is string => typeof value === "string").map((value: string) => value.trim().replace(/\\s+/g, " ").slice(0, 100)).filter(Boolean).slice(0, 5);
    }

    // Public catalogue browsing is read-only. Rate-limit requests by a one-way hash of the client IP.
    const clientIp = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clientIp + (Deno.env.get("SUPABASE_URL") ?? "")));
    const bucket = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) {
      console.error("Missing SUPABASE_SERVICE_ROLE_KEY for public catalogue rate limiting");
      return jsonResponse({ error: "The anime catalogue is temporarily unavailable." }, 503);
    }
    const limitResponse = await fetch((Deno.env.get("SUPABASE_URL") ?? "") + "/rest/v1/rpc/check_anime_hub_catalogue_rate_limit", {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_bucket_key: bucket, p_limit: 60, p_window_seconds: 60 })
    });
    if (!limitResponse.ok) {
      console.error("Catalogue rate-limit check failed:", limitResponse.status);
      return jsonResponse({ error: "The anime catalogue is temporarily unavailable." }, 503);
    }
    if (await limitResponse.json() !== true) {
      return jsonResponse({ error: "Too many catalogue requests. Please wait a minute and try again." }, 429);
    }

    const token = Deno.env.get("TMDB_READ_ACCESS_TOKEN");
    if (!token) {
      console.error("Missing TMDB_READ_ACCESS_TOKEN secret");
      return jsonResponse({ error: "Anime search is not configured yet." }, 503);
    }

    const loadTrailerVideos = async (path: string, headers: Record<string, string>) => {
      const collected = new Map<string, any>();
      // Trailer data is optional enrichment: a video lookup failure must never
      // prevent the anime details and episode guide from loading.
      // Anime trailers are frequently catalogued in Japanese rather than English.
      for (const language of ["en-US", "ja-JP", ""]) {
        try {
          const videosUrl = new URL("https://api.themoviedb.org/3/" + path + "/videos");
          if (language) videosUrl.searchParams.set("language", language);
          const response = await fetch(videosUrl, { headers });
          if (!response.ok) {
            console.warn("TMDB trailer lookup returned", response.status, "for", path, language || "default");
            continue;
          }
          const payload = await response.json();
          const candidates = (Array.isArray(payload.results) ? payload.results : []).filter((video: any) =>
            video.site === "YouTube" && typeof video.key === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(video.key) && ["Trailer", "Teaser"].includes(video.type));
          candidates.forEach((video: any) => collected.set(String(video.key), video));
          if (candidates.some((video: any) => video.type === "Trailer" && video.official)) break;
        } catch (error) {
          console.warn("TMDB trailer lookup failed; continuing without this language:", language || "default", error);
        }
      }
      return [...collected.values()].sort((a: any, b: any) =>
        Number(Boolean(b.official)) - Number(Boolean(a.official)) || Number(a.type !== "Trailer") - Number(b.type !== "Trailer"))
        .slice(0, 5).map((video: any) => ({
          name: video.name ?? "Official trailer", key: video.key, site: video.site, type: video.type,
          official: Boolean(video.official), published_at: video.published_at ?? ""
        }));
    };
    if (action === "discover") {
      query = query.trim().replace(/\s+/g, " ").slice(0, 100);
      page = Math.max(1, Math.min(500, Number.isInteger(page) ? page : 1));
      const allowedSorts = ["popularity.desc", "vote_average.desc", "first_air_date.desc"];
      if (!allowedSorts.includes(sort)) sort = "popularity.desc";
      const animeSubgenres: Record<string, string> = {
        "anime:harem": "harem",
        "anime:isekai": "isekai",
        "anime:shounen": "shounen",
        "anime:seinen": "seinen",
        "anime:supernatural": "supernatural",
      };
      const subgenreQuery = animeSubgenres[genreId] ?? "";
      if (genreId && !subgenreQuery && !/^(10759|10749|35|18|10765|9648|80|10766|10768|37|10751|10762)$/.test(genreId)) genreId = "";
      if (subgenreQuery && query && !studio) query = ""; // Anime-specific tags are browse filters, not title-search filters.
      if (subgenreQuery) {
        const keywordSearchUrl = new URL("https://api.themoviedb.org/3/search/keyword");
        keywordSearchUrl.searchParams.set("query", subgenreQuery);
        keywordSearchUrl.searchParams.set("page", "1");
        const keywordResponse = await fetch(keywordSearchUrl, {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }
        });
        if (!keywordResponse.ok) {
          console.error("TMDB anime keyword lookup failed:", keywordResponse.status);
          return jsonResponse({ error: "This anime category is temporarily unavailable." }, 502);
        }
        const keywordPayload = await keywordResponse.json();
        const normalizeKeyword = (value: string) => value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().trim();
        const keyword = (Array.isArray(keywordPayload.results) ? keywordPayload.results : [])
          .find((item: any) => normalizeKeyword(String(item.name ?? "")) === normalizeKeyword(subgenreQuery));
        if (!keyword?.id) {
          return jsonResponse({ error: "TMDB does not currently provide a matching tag for this anime category." }, 502);
        }
        genreId = "anime-keyword:" + String(keyword.id);
      }
      if (year && !/^\d{4}$/.test(year)) year = "";
      let studioCompany: any = null;
      if (studio) {
        const normalizeCompany = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        // TMDB's company search can behave inconsistently with mixed-case input.
        // Retry with an uppercase variant so users do not need to match TMDB's casing.
        const searchTerms = Array.from(new Set([studio, studio.toUpperCase()]));
        const companies: any[] = [];
        for (const searchTerm of searchTerms) {
          const companyUrl = new URL("https://api.themoviedb.org/3/search/company");
          companyUrl.searchParams.set("query", searchTerm);
          companyUrl.searchParams.set("page", "1");
          const companyResponse = await fetch(companyUrl, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
          if (!companyResponse.ok) {
            console.error("TMDB studio lookup failed:", companyResponse.status);
            return jsonResponse({ error: "Studio search is temporarily unavailable. Please try again." }, 502);
          }
          const companyPayload = await companyResponse.json();
          const matches = Array.isArray(companyPayload.results) ? companyPayload.results : [];
          for (const item of matches) {
            if (!companies.some((existing: any) => existing.id === item.id)) companies.push(item);
          }
          if (companies.some((item: any) => normalizeCompany(String(item.name ?? "")) === normalizeCompany(studio))) break;
        }
        studioCompany = companies.find((item: any) => normalizeCompany(String(item.name ?? "")) === normalizeCompany(studio)) ?? companies[0] ?? null;
        if (!studioCompany?.id) return jsonResponse({ error: "No animation studio matched “" + studio + "”. Check the spelling or try another studio name." }, 404);
      }
      const endpoint = query && !studio ? "search/tv" : "discover/tv";
      const tmdbUrl = new URL("https://api.themoviedb.org/3/" + endpoint);
      tmdbUrl.searchParams.set("language", "en-US");
      tmdbUrl.searchParams.set("page", String(page));
      if (query && !studio) {
        tmdbUrl.searchParams.set("query", query);
        tmdbUrl.searchParams.set("include_adult", "false");
      } else {
        tmdbUrl.searchParams.set("with_original_language", "ja");
        // Anime-specific subgenres and Romance use TMDB keywords because they are not TV genres.
        if (genreId.startsWith("anime-keyword:")) {
          tmdbUrl.searchParams.set("with_genres", "16");
          tmdbUrl.searchParams.set("with_keywords", genreId.slice("anime-keyword:".length));
        } else if (genreId === "10749") {
          tmdbUrl.searchParams.set("with_genres", "16");
          tmdbUrl.searchParams.set("with_keywords", "9840");
        } else {
          tmdbUrl.searchParams.set("with_genres", genreId ? "16," + genreId : "16");
        }
        tmdbUrl.searchParams.set("sort_by", sort);
        if (studioCompany) tmdbUrl.searchParams.set("with_companies", String(studioCompany.id));
        tmdbUrl.searchParams.set("vote_count.gte", "100");
        if (year) tmdbUrl.searchParams.set("first_air_date_year", year);
      }
      const response = await fetch(tmdbUrl, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }
      });
      if (!response.ok) {
        console.error("TMDB anime discovery failed:", response.status);
        return jsonResponse({ error: "Anime recommendations are temporarily unavailable." }, 502);
      }
      const payload = await response.json();
      let results = (Array.isArray(payload.results) ? payload.results : [])
        .filter((item: any) => (studio ? Array.isArray(item.genre_ids) && item.genre_ids.includes(16) : (!query || (Array.isArray(item.genre_ids) && item.genre_ids.includes(16)))))
        .map((item: any) => ({
          id: item.id,
          media_type: "tv",
          title: item.name ?? item.original_name ?? "",
          original_title: item.original_name ?? "",
          overview: item.overview ?? "",
          poster_path: item.poster_path ?? null,
          backdrop_path: item.backdrop_path ?? null,
          release_date: item.first_air_date ?? "",
          genre_ids: Array.isArray(item.genre_ids) ? item.genre_ids : [],
          vote_average: typeof item.vote_average === "number" ? item.vote_average : null,
          vote_count: typeof item.vote_count === "number" ? item.vote_count : 0,
          original_language: item.original_language ?? "",
          origin_country: Array.isArray(item.origin_country) ? item.origin_country : []
        }));
      if (query && studio) { const titleQuery = query.toLowerCase(); results = results.filter((item: any) => String(item.title ?? "").toLowerCase().includes(titleQuery)); }
      if (query && genreId && !studio) results = results.filter((item: any) => item.genre_ids.includes(Number(genreId)));
      if (query && year) results = results.filter((item: any) => (item.release_date || "").startsWith(year));
      if (query && sort === "vote_average.desc") results.sort((a: any, b: any) => b.vote_average - a.vote_average);
      else if (query && sort === "first_air_date.desc") results.sort((a: any, b: any) => (b.release_date || "").localeCompare(a.release_date || ""));
      return jsonResponse({
        query, studio: studioCompany?.name ?? "", page: payload.page ?? page, total_results: payload.total_results ?? results.length,
        has_more: (payload.page ?? page) < (payload.total_pages ?? page), results
      });
    }


    if (action === "franchise") {
      const normalizeTitle = normalizeAnimeTitle
      const mediaFields = `
        id
        idMal
        title { romaji english native userPreferred }
        synonyms
        format
        episodes
        description(asHtml: false)
        startDate { year month day }
        coverImage { large }
        siteUrl
        relations {
          edges {
            relationType
            node {
              id
              type
              title { romaji english native userPreferred }
              format
              episodes
              description(asHtml: false)
              startDate { year month day }
              coverImage { large }
              siteUrl
            }
          }
        }
      `;
      const headers = { "Content-Type": "application/json", Accept: "application/json" };
      let source: any = null;
      const candidates = titleCandidates.length ? titleCandidates : [];
      if (anilistId > 0) {
        const query = `query ($id: Int!) { Media(id: $id, type: ANIME) { ${mediaFields} } }`;
        const response = await fetch("https://graphql.anilist.co", { method: "POST", headers, body: JSON.stringify({ query, variables: { id: anilistId } }) });
        if (!response.ok) return jsonResponse({ matched: false, relations: [], error: "AniList relationship data is temporarily unavailable." }, 502);
        const payload = await response.json();
        source = payload?.data?.Media ?? null;
      } else {
        for (const candidate of candidates) {
          const query = `query ($search: String!) { Page(page: 1, perPage: 10) { media(search: $search, type: ANIME) { ${mediaFields} } } }`;
          const response = await fetch("https://graphql.anilist.co", { method: "POST", headers, body: JSON.stringify({ query, variables: { search: candidate } }) });
          if (!response.ok) continue;
          const payload = await response.json();
          const results = Array.isArray(payload?.data?.Page?.media) ? payload.data.Page.media : [];
          const wanted = normalizeTitle(candidate);
          source = results.find((entry: any) => {
            const names = [entry?.title?.english, entry?.title?.romaji, entry?.title?.native, ...(Array.isArray(entry?.synonyms) ? entry.synonyms : [])].filter((value: unknown): value is string => typeof value === "string");
            return names.some((name: string) => normalizeTitle(name) === wanted);
          }) ?? null;
          if (source) break;
        }
      }
      if (!source?.id) return jsonResponse({ matched: false, source: null, relations: [] });
      const sourceTitle = source.title?.english || source.title?.romaji || source.title?.native || "Anime";
      const dateText = (date: any) => date?.year ? [date.year, date.month, date.day].filter(Boolean).join("-") : "";
      const relationLabels: Record<string, string> = {
        PREQUEL: "Prequel", SEQUEL: "Sequel", SIDE_STORY: "Side story",
        SPIN_OFF: "Spin-off", SUMMARY: "Summary", FULL_STORY: "Full story", COMPILATION: "Compilation",
        PARENT: "Parent series", ALTERNATIVE: "Alternative version",
        ADAPTATION: "Adaptation", CHARACTER: "Character connection"
      };
      const relations = (Array.isArray(source.relations?.edges) ? source.relations.edges : [])
        .filter((edge: any) => edge?.node?.id && edge.node.type === "ANIME")
        .map((edge: any) => {
          const node = edge.node;
          return {
            id: node.id,
            key: "anilist:" + node.id,
            title: node.title?.english || node.title?.romaji || node.title?.native || "Related anime",
            romaji: node.title?.romaji || "",
            format: node.format || "UNKNOWN",
            episodes: node.episodes ?? null,
            description: node.description || "",
            year: node.startDate?.year ?? null,
            start_date: dateText(node.startDate),
            poster: node.coverImage?.large || "",
            url: node.siteUrl || "",
            relation: normalizeAnimeRelation(edge.relationType),
            relation_label: relationLabels[edge.relationType] || "Related work",
            related_from: source.id,
            depth: 1
          };
        });
      // Expand one additional relationship level so franchise ordering can
      // include later sequels and prequels, without unbounded graph crawling.
      const firstLevelIds = relations
        .filter((work: any) => !["MOVIE", "SPECIAL", "OVA", "ONA"].includes(String(work.format).toUpperCase()))
        .slice(0, 12)
        .map((work: any) => Number(work.id))
        .filter((id: number) => Number.isInteger(id) && id > 0);
      if (firstLevelIds.length) {
        try {
          const query = `query ($ids: [Int]) { Page(page: 1, perPage: 12) { media(id_in: $ids, type: ANIME) { id relations { edges { relationType node { id type title { romaji english native userPreferred } format episodes description(asHtml: false) startDate { year month day } coverImage { large } siteUrl } } } } } }`;
          const response = await fetch("https://graphql.anilist.co", { method: "POST", headers, body: JSON.stringify({ query, variables: { ids: firstLevelIds } }) });
          if (response.ok) {
            const payload = await response.json();
            const parents = Array.isArray(payload?.data?.Page?.media) ? payload.data.Page.media : [];
            const known = new Set(relations.map((work: any) => String(work.id)));
            for (const parent of parents) {
              const parentTitle = parent.title?.english || parent.title?.romaji || parent.title?.native || "Related anime";
              for (const edge of (Array.isArray(parent.relations?.edges) ? parent.relations.edges : [])) {
                const node = edge?.node;
                if (!node?.id || node.type !== "ANIME" || known.has(String(node.id)) || String(node.id) === String(source.id)) continue;
                known.add(String(node.id));
                relations.push({
                  id: node.id, key: "anilist:" + node.id,
                  title: node.title?.english || node.title?.romaji || node.title?.native || "Related anime",
                  romaji: node.title?.romaji || "", format: node.format || "UNKNOWN",
                  episodes: node.episodes ?? null, description: node.description || "",
                  year: node.startDate?.year ?? null, start_date: dateText(node.startDate),
                  poster: node.coverImage?.large || "", url: node.siteUrl || "",
                  relation: normalizeAnimeRelation(edge.relationType),
                  relation_label: relationLabels[edge.relationType] || "Related work",
                  related_from: parent.id, related_from_title: parentTitle, depth: 2
                });
              }
            }
          }
        } catch (expansionError) {
          console.warn("AniList second-level relationship lookup failed:", expansionError);
        }
      }
      // Follow one further relationship hop so later franchise entries are not
      // missed when the selected title is an early season (e.g. Hashira Training
      // -> Infinity Castle). Keep this bounded and avoid expanding movie nodes.
      const secondLevelIds = relations
        .filter((work: any) => Number(work.depth) === 2 && !["MOVIE", "SPECIAL", "OVA", "ONA"].includes(String(work.format).toUpperCase()))
        .slice(0, 12)
        .map((work: any) => Number(work.id))
        .filter((id: number) => Number.isInteger(id) && id > 0);
      if (secondLevelIds.length) {
        try {
          const query = `query ($ids: [Int]) { Page(page: 1, perPage: 12) { media(id_in: $ids, type: ANIME) { id relations { edges { relationType node { id type title { romaji english native userPreferred } format episodes description(asHtml: false) startDate { year month day } coverImage { large } siteUrl } } } } } }`;
          const response = await fetch("https://graphql.anilist.co", { method: "POST", headers, body: JSON.stringify({ query, variables: { ids: secondLevelIds } }) });
          if (response.ok) {
            const payload = await response.json();
            const parents = Array.isArray(payload?.data?.Page?.media) ? payload.data.Page.media : [];
            const known = new Set(relations.map((work: any) => String(work.id)));
            for (const parent of parents) {
              const parentTitle = parent.title?.english || parent.title?.romaji || parent.title?.native || "Related anime";
              for (const edge of (Array.isArray(parent.relations?.edges) ? parent.relations.edges : [])) {
                const node = edge?.node;
                if (!node?.id || node.type !== "ANIME" || known.has(String(node.id)) || String(node.id) === String(source.id)) continue;
                known.add(String(node.id));
                relations.push({
                  id: node.id, key: "anilist:" + node.id,
                  title: node.title?.english || node.title?.romaji || node.title?.native || "Related anime",
                  romaji: node.title?.romaji || "", format: node.format || "UNKNOWN",
                  episodes: node.episodes ?? null, description: node.description || "",
                  year: node.startDate?.year ?? null, start_date: dateText(node.startDate),
                  poster: node.coverImage?.large || "", url: node.siteUrl || "",
                  relation: normalizeAnimeRelation(edge.relationType),
                  relation_label: relationLabels[edge.relationType] || "Related work",
                  related_from: parent.id, related_from_title: parentTitle, depth: 3
                });
              }
            }
          }
        } catch (deepExpansionError) {
          console.warn("AniList third-level relationship lookup failed:", deepExpansionError);
        }
      }
      // Jikan (MyAnimeList) is an independent relationship source. It is
      // optional enrichment: failures must never block the existing AniList graph.
      const jikanSourceId = Number(source.idMal);
      if (Number.isInteger(jikanSourceId) && jikanSourceId > 0) {
        try {
          const jikanResponse = await fetch(
            `https://api.jikan.moe/v4/anime/${jikanSourceId}/relations`,
            { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) }
          );
          if (jikanResponse.ok) {
            const jikanPayload = await jikanResponse.json();
            const jikanRelationMap: Record<string, string> = {
              PREQUEL: "PREQUEL", SEQUEL: "SEQUEL", "SIDE STORY": "SIDE_STORY",
              "SPIN-OFF": "SPIN_OFF", SUMMARY: "SUMMARY", "FULL STORY": "FULL_STORY",
              "PARENT STORY": "PARENT", "ALTERNATIVE VERSION": "ALTERNATIVE",
              "OTHER": "OTHER"
            };
            const existingKeys = new Set(relations.map((work: any) => String(work.key || work.id)));
            for (const group of (Array.isArray(jikanPayload.data) ? jikanPayload.data : [])) {
              const relation = jikanRelationMap[String(group.relation || "").toUpperCase()] || "OTHER";
              for (const entry of (Array.isArray(group.entry) ? group.entry : [])) {
                if (String(entry.type || "").toLowerCase() !== "anime" || !entry.mal_id) continue;
                const providerKey = "jikan:" + String(entry.mal_id);
                if (existingKeys.has(providerKey)) continue;
                existingKeys.add(providerKey);
                relations.push({
                  id: Number(entry.mal_id),
                  key: providerKey,
                  provider: "jikan",
                  provider_id: Number(entry.mal_id),
                  title: entry.name || "Related anime",
                  romaji: "",
                  format: "UNKNOWN",
                  episodes: null,
                  description: "",
                  year: null,
                  start_date: "",
                  poster: "",
                  url: entry.url || "",
                  relation,
                  relation_label: relationLabels[relation] || "Related work",
                  related_from: source.id,
                  related_from_title: sourceTitle,
                  depth: 1
                });
              }
            }
          } else {
            console.warn("Jikan relationship lookup returned", jikanResponse.status);
          }
        } catch (jikanError) {
          console.warn("Jikan relationship lookup failed; retaining AniList results:", jikanError);
        }
      }
      // Kitsu is an independent relationship source. Exact title matching
      // prevents similarly named works from being attached to this franchise.
      for (const candidate of candidates.slice(0, 3)) {
        try {
          const kitsuUrl = new URL("https://kitsu.io/api/edge/anime");
          kitsuUrl.searchParams.set("filter[text]", candidate);
          kitsuUrl.searchParams.set("include", "mediaRelationships.source,mediaRelationships.destination");
          kitsuUrl.searchParams.set("page[limit]", "10");
          const kitsuResponse = await fetch(kitsuUrl.toString(), {
            headers: { Accept: "application/vnd.api+json" },
            signal: AbortSignal.timeout(8000)
          });
          if (!kitsuResponse.ok) {
            console.warn("Kitsu relationship lookup returned", kitsuResponse.status);
            continue;
          }
          const kitsuPayload = await kitsuResponse.json();
          const kitsuItems = Array.isArray(kitsuPayload?.data) ? kitsuPayload.data : [];
          const kitsuRoot = kitsuItems.find((entry: any) => {
            const attrs = entry?.attributes || {};
            const names = [attrs.canonicalTitle, attrs.titles?.en, attrs.titles?.en_jp,
              attrs.titles?.ja_jp, ...(Array.isArray(attrs.abbreviatedTitles) ? attrs.abbreviatedTitles : [])]
              .filter((value: unknown): value is string => typeof value === "string" && value.trim().length > 0);
            const wanted = normalizeTitle(candidate);
            return names.some((name: string) => normalizeTitle(name) === wanted);
          });
          if (!kitsuRoot?.id) continue;
          const included = Array.isArray(kitsuPayload?.included) ? kitsuPayload.included : [];
          const includedById = new Map<string, any>(included.map((entry: any) => [String(entry.id), entry] as [string, any]));
          const rootId = String(kitsuRoot.id);
          const existingTitles = new Set(relations.map((work: any) => normalizeTitle(work.title || "")));
          const kitsuRelationMap: Record<string, string> = {
            sequel: "SEQUEL", prequel: "PREQUEL", "side story": "SIDE_STORY",
            "spin off": "SPIN_OFF", "parent story": "PARENT", summary: "SUMMARY",
            "full story": "FULL_STORY", "alternative version": "ALTERNATIVE",
            "alternative setting": "ALTERNATIVE", adaptation: "ADAPTATION"
          };
          const kitsuInverseRelationMap: Record<string, string> = {
            sequel: "PREQUEL", prequel: "SEQUEL",
            "side story": "PARENT", "parent story": "SIDE_STORY",
            "spin off": "PARENT", summary: "FULL_STORY", "full story": "SUMMARY"
          };
          for (const rel of included.filter((entry: any) => entry?.type === "mediaRelationships")) {
            const sourceId = String(rel?.relationships?.source?.data?.id || "");
            const destinationId = String(rel?.relationships?.destination?.data?.id || "");
            let relatedId = "";
            let reverseRelation = false;
            if (sourceId === rootId) relatedId = destinationId;
            else if (destinationId === rootId) {
              relatedId = sourceId;
              reverseRelation = true;
            } else continue;
            if (!relatedId || relatedId === rootId) continue;
            const relatedAnime = includedById.get(relatedId);
            if (!relatedAnime || relatedAnime.type !== "anime") continue;
            const attrs = relatedAnime.attributes || {};
            const title = attrs.canonicalTitle || attrs.titles?.en || attrs.titles?.en_jp || attrs.titles?.ja_jp || "Related anime";
            const normalized = normalizeTitle(title);
            if (!normalized || existingTitles.has(normalized)) continue;
            existingTitles.add(normalized);
            const rawRole = String(rel.attributes?.role || rel.attributes?.roleName || "")
              .toLowerCase().replace(/[_-]+/g, " ").trim();
            const relation = (reverseRelation ? kitsuInverseRelationMap[rawRole] : "") || kitsuRelationMap[rawRole] || "OTHER";
            const date = String(attrs.startDate || "");
            const year = Number(date.slice(0, 4)) || null;
            const subtype = String(attrs.subtype || "").toUpperCase();
            const format = subtype === "MOVIE" ? "MOVIE" : subtype === "TV" ? "TV" :
              subtype === "OVA" ? "OVA" : subtype === "ONA" ? "ONA" :
              subtype === "SPECIAL" ? "SPECIAL" : "UNKNOWN";
            relations.push({
              id: Number(relatedId), key: "kitsu:" + relatedId,
              provider: "kitsu", provider_id: Number(relatedId), title,
              romaji: attrs.titles?.en_jp || "", format,
              episodes: attrs.episodeCount ?? null,
              description: attrs.synopsis || attrs.description || "",
              year, start_date: date,
              poster: attrs.posterImage?.large || attrs.posterImage?.original || "",
              url: "https://kitsu.io/anime/" + encodeURIComponent(relatedId),
              relation, relation_label: relationLabels[relation] || "Related work",
              related_from: source.id, related_from_title: sourceTitle, depth: 1
            });
          }
          break;
        } catch (kitsuError) {
          console.warn("Kitsu relationship lookup failed; retaining existing graph:", kitsuError);
        }
      }
      // Supplement AniList/Kitsu/Jikan relationships with TMDB's movie catalogue.
      // Some franchise films are missing or inconsistently linked in anime databases,
      // even when the TV seasons are present. Match movie titles against distinctive
      // words from the selected series title, then merge only plausible franchise films.
      try {
        const movieSearchTerms = [...new Set([sourceTitle, ...candidates.slice(0, 3)]
          .map((value: string) => String(value || "").trim())
          .filter(Boolean))].slice(0, 3);
        const sourceWords = normalizeTitle(sourceTitle).split(" ")
          .filter((word: string) => word.length >= 4 && !["that", "with", "from", "your", "into"].includes(word));
        const knownMovieTitles = new Set(relations
          .filter((work: any) => String(work.format || "").toUpperCase() === "MOVIE")
          .map((work: any) => normalizeTitle(work.title || "")));
        for (const term of movieSearchTerms) {
          const movieUrl = new URL("https://api.themoviedb.org/3/search/movie");
          movieUrl.searchParams.set("query", term);
          movieUrl.searchParams.set("include_adult", "false");
          movieUrl.searchParams.set("language", "en-US");
          movieUrl.searchParams.set("page", "1");
          const movieResponse = await fetch(movieUrl, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            signal: AbortSignal.timeout(8000)
          });
          if (!movieResponse.ok) {
            console.warn("TMDB franchise movie lookup returned", movieResponse.status, "for", term);
            continue;
          }
          const moviePayload = await movieResponse.json();
          for (const movie of (Array.isArray(moviePayload.results) ? moviePayload.results : [])) {
            const title = String(movie.title || movie.original_title || "").trim();
            const normalized = normalizeTitle(title);
            // TMDB can return stage/event recordings alongside theatrical anime films.
            // Keep genuine franchise film entries, including theatrical compilation
            // releases, but never surface stage performances as films.
            if (/stage/i.test(title) || /special edition|recap|compilation/i.test(title) || /\\barc\\b/i.test(title)) continue;
            if (!movie.id || !normalized || knownMovieTitles.has(normalized)) continue;
            const sharedWords = sourceWords.filter((word: string) => normalized.includes(word));
            const minimumMatches = sourceWords.length <= 2 ? sourceWords.length : 2;
            if (sharedWords.length < minimumMatches) continue;
            knownMovieTitles.add(normalized);
            const releaseDate = String(movie.release_date || "");
            relations.push({
              id: Number(movie.id),
              key: "tmdb:" + String(movie.id),
              provider: "tmdb",
              provider_id: Number(movie.id),
              title,
              romaji: "",
              format: "MOVIE",
              episodes: null,
              description: movie.overview || "",
              year: Number(releaseDate.slice(0, 4)) || null,
              start_date: releaseDate,
              poster: movie.poster_path ? "https://image.tmdb.org/t/p/w500" + movie.poster_path : "",
              url: "https://www.themoviedb.org/movie/" + String(movie.id),
              relation: "OTHER",
              relation_label: "Film",
              related_from: source.id,
              related_from_title: sourceTitle,
              depth: 1
            });
          }
        }
      } catch (movieLookupError) {
        console.warn("TMDB franchise movie enrichment failed; retaining anime relationships:", movieLookupError);
      }

      // Curate the combined relationship graph for the Films selector.
      // Exclude stage productions and TV-arc recap/special-edition releases;
      // keep standalone franchise feature films such as Mugen Train and Infinity Castle.
      const isQuintessentialQuintuplets = /quintessential quintuplets|go toubun|gotoubun|5 toubun/.test(
        normalizeTitle([sourceTitle, ...candidates].join(" "))
      );
      const curatedRelations = relations.filter((work: any) => {
        const title = String(work.title || "");
        const normalized = normalizeTitle(title);
        // Exclude unrelated fan-made/crossover catalogue entries.
        if (/if saitama was in jujutsu kaisen/i.test(normalized)) return false;
        // TQQ's anniversary concert is an event recording, not an anime watch-order entry.
        if (isQuintessentialQuintuplets && /5th anniversary event|anniversary event|yokohama arena/i.test(title)) return false;
        // The 2023 Quintuplets~ release is the two-episode ∽ anime special,
        // despite some catalogue sources labelling it as a movie.
        if (isQuintessentialQuintuplets && /^the quintessential quintuplets(?: 2023)?$/.test(normalized)) {
          work.format = "SPECIAL";
          work.relation_label = "Special";
        }
        if (String(work.format || "").toUpperCase() !== "MOVIE") return true;
        const relation = String(work.relation || "").toUpperCase();
        // SUMMARY/COMPILATION entries are recap features, not standalone story films.
        if (["SUMMARY", "COMPILATION", "FULL_STORY"].includes(relation)) return false;
        // Remove known Demon Slayer recap/theatrical compilation titles and stage works.
        if (/stage|special edition|recap|compilation/i.test(title)) return false;
        if (/\\barc\\b|hashira training|hashira meeting|mt natagumo|natagumo|swordsmith village|entertainment district|sibling.?s bond|asakusa|tsuzumi mansion/i.test(title)) return false;
        // The supplementary TMDB query occasionally returns unverified numbered
        // Infinity Castle sequel placeholders; only retain the named first film.
        if (/infinity castle\\s+(?:part\\s*)?[23]\\b/i.test(title)) return false;
        return Boolean(normalized);
      });
      return jsonResponse({
        matched: true,
        source: {
          id: source.id,
          title: sourceTitle,
          romaji: source.title?.romaji || "",
          format: source.format || "UNKNOWN",
          year: source.startDate?.year ?? null,
          start_date: dateText(source.startDate),
          episodes: source.episodes ?? null,
          poster: source.coverImage?.large || "",
          url: source.siteUrl || ""
        },
        relations: curatedRelations
      });
    }

    if (action === "details" && mediaType === "movie") {
      if (!Number.isInteger(tmdbId) || tmdbId <= 0) return jsonResponse({ error: "A valid movie catalogue ID is required." }, 400);
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const detailResponse = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?language=en-US`, { headers });
      if (!detailResponse.ok) return jsonResponse({ error: "Could not load this anime movie's information." }, 502);
      const detail = await detailResponse.json();
      const videos = await loadTrailerVideos("movie/" + tmdbId, headers);
      return jsonResponse({
        id: tmdbId, name: detail.title ?? "", overview: detail.overview ?? "",
        first_air_date: detail.release_date ?? "", vote_average: typeof detail.vote_average === "number" ? detail.vote_average : null,
        genres: (Array.isArray(detail.genres) ? detail.genres : []).map((genre: any) => ({ id: genre.id, name: genre.name })),
        videos, number_of_seasons: 0, number_of_episodes: 0, seasons: []
      });
    }

    if (action === "details") {
      if (mediaType !== "tv" || !Number.isInteger(tmdbId) || tmdbId <= 0) {
        return jsonResponse({ error: "A valid TV catalogue ID is required." }, 400);
      }
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const detailResponse = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}?language=en-US`, { headers });
      if (!detailResponse.ok) return jsonResponse({ error: "Could not load this anime's season information." }, 502);
      const detail = await detailResponse.json();
      const seasonList = (Array.isArray(detail.seasons) ? detail.seasons : [])
        .filter((season: any) => Number.isInteger(Number(season.season_number)) && Number(season.season_number) >= 0)
        .slice(0, 31);
      const seasons = await Promise.all(seasonList.map(async (season: any) => {
        const seasonResponse = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}/season/${season.season_number}?language=en-US`, { headers });
        if (!seasonResponse.ok) return { number: season.season_number, name: season.name ?? `Season ${season.season_number}`, episodes: [] };
        const payload = await seasonResponse.json();
        return {
          number: season.season_number,
          name: season.name ?? `Season ${season.season_number}`,
          episodes: (Array.isArray(payload.episodes) ? payload.episodes : []).slice(0, 100).map((episode: any) => ({
            id: episode.id,
            number: episode.episode_number,
            name: episode.name ?? `Episode ${episode.episode_number}`,
            overview: episode.overview ?? "",
            air_date: episode.air_date ?? "",
            still_path: episode.still_path ?? null,
            episode_type: episode.episode_type ?? "standard",
            runtime: episode.runtime ?? null
          }))
        };
      }));
      // Prefer TMDB's explicit TV episode-group order when it provides a complete,
      // multi-group mapping. Keep the original season guide if the mapping is partial.
      const regularEpisodeCount = seasons.filter((season: any) => Number(season.number) > 0)
        .reduce((total: number, season: any) => total + (Array.isArray(season.episodes) ? season.episodes.length : 0), 0);
      if (regularEpisodeCount > 0) {
        try {
          const groupListResponse = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}/episode_groups`, { headers });
          if (groupListResponse.ok) {
            const groupList = await groupListResponse.json();
            const candidates = (Array.isArray(groupList.results) ? groupList.results : [])
              .filter((group: any) => Number(group.group_count) > 1 && Number(group.episode_count) === regularEpisodeCount)
              .sort((a: any, b: any) => Number(b.type === 7) - Number(a.type === 7) || Number(b.type === 1) - Number(a.type === 1))
              .slice(0, 2);
            const episodeById = new Map<string, any>();
            seasons.forEach((season: any) => (season.episodes || []).forEach((episode: any) => episodeById.set(String(episode.id), episode)));
            for (const candidate of candidates) {
              const groupResponse = await fetch(`https://api.themoviedb.org/3/tv/episode_group/${encodeURIComponent(String(candidate.id))}?language=en-US`, { headers });
              if (!groupResponse.ok) continue;
              const groupPayload = await groupResponse.json();
              const groups = Array.isArray(groupPayload.groups) ? groupPayload.groups : [];
              const groupedEpisodes = groups.flatMap((group: any) => Array.isArray(group.episodes) ? group.episodes : []);
              const uniqueIds = new Set<string>(groupedEpisodes.map((episode: any) => String(episode.id)));
              if (groups.length < 2 || uniqueIds.size !== regularEpisodeCount || [...uniqueIds].some(id => !episodeById.has(id))) continue;
              const remapped = groups.map((group: any, index: number) => ({
                number: Number(group.order) > 0 ? Number(group.order) : index + 1,
                name: String(group.name || ('Season ' + (Number(group.order) > 0 ? Number(group.order) : index + 1))),
                episodes: (Array.isArray(group.episodes) ? group.episodes : [])
                  .slice()
                  .sort((a: any, b: any) => Number(a.order ?? a.episode_number ?? 0) - Number(b.order ?? b.episode_number ?? 0))
                  .map((episode: any, episodeIndex: number) => ({
                    ...episodeById.get(String(episode.id)),
                    id: episode.id,
                    number: episodeIndex + 1,
                    absolute_number: Number(episode.episode_number) || null,
                    name: episode.name || episodeById.get(String(episode.id))?.name || ('Episode ' + (episodeIndex + 1))
                  }))
              }));
              if (remapped.every((season: any) => season.episodes.length > 0)) {
                seasons.splice(0, seasons.length, ...remapped);
                break;
              }
            }
          }
        } catch (groupError) {
          console.warn("TMDB episode-group lookup failed; retaining standard season order:", groupError);
        }
      }
      // Some anime databases keep several broadcast seasons inside one TMDB season.
      // When TMDB explicitly marks repeated season finales, use those boundaries as
      // a conservative fallback if no complete episode-group mapping was available.
      const regularSeasonsBeforeFallback = seasons.filter((season: any) => Number(season.number) > 0);
      if (regularSeasonsBeforeFallback.length === 1) {
        const sourceSeason = regularSeasonsBeforeFallback[0];
        const orderedEpisodes = (Array.isArray(sourceSeason.episodes) ? sourceSeason.episodes : [])
          .slice()
          .sort((a: any, b: any) => Number(a.number ?? 0) - Number(b.number ?? 0));
        const finaleIndexes = orderedEpisodes
          .map((episode: any, index: number) => /(?:season[_ -]?finale|finale)/i.test(String(episode.episode_type ?? "")) ? index : -1)
          .filter((index: number) => index >= 0);
        if (finaleIndexes.length >= 2) {
          const partitions: any[][] = [];
          let currentPartition: any[] = [];
          orderedEpisodes.forEach((episode: any, index: number) => {
            currentPartition.push({
              ...episode,
              absolute_number: Number(episode.absolute_number ?? episode.number) || null,
            });
            if (finaleIndexes.includes(index)) {
              partitions.push(currentPartition);
              currentPartition = [];
            }
          });
          if (currentPartition.length) partitions.push(currentPartition);
          if (partitions.length >= 2 && partitions.every((partition) => partition.length > 0)) {
            const sourceIndex = seasons.indexOf(sourceSeason);
            const remapped = partitions.map((episodes, index) => ({
              number: index + 1,
              name: "Season " + (index + 1),
              episodes: episodes.map((episode, episodeIndex) => ({
                ...episode,
                number: episodeIndex + 1,
              })),
            }));
            seasons.splice(sourceIndex, 1, ...remapped);
          }
        }
      }

      // For multi-season guides, keep the watch tracker focused on episodes
      // that have aired. Future-dated placeholders appear automatically after release.
      const todayUtc = new Date().toISOString().slice(0, 10);
      const mappedRegularSeasons = seasons.filter((season: any) => Number(season.number) > 0);
      if (mappedRegularSeasons.length > 1) {
        mappedRegularSeasons.forEach((season: any) => {
          season.episodes = (Array.isArray(season.episodes) ? season.episodes : [])
            .filter((episode: any) => !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(episode.air_date ?? "")) || String(episode.air_date) <= todayUtc);
        });
        for (let index = seasons.length - 1; index >= 0; index--) {
          if (Number(seasons[index].number) > 0 && !seasons[index].episodes.length) seasons.splice(index, 1);
        }
      }

      const videos = await loadTrailerVideos("tv/" + tmdbId, headers);
      return jsonResponse({
        id: tmdbId,
        name: detail.name ?? "",
        overview: detail.overview ?? "",
        first_air_date: detail.first_air_date ?? "",
        vote_average: typeof detail.vote_average === "number" ? detail.vote_average : null,
        genres: (Array.isArray(detail.genres) ? detail.genres : []).map((genre: any) => ({ id: genre.id, name: genre.name })),
        videos,
        number_of_seasons: seasons.filter((season: any) => Number(season.number) > 0).length,
        number_of_episodes: seasons.reduce((total: number, season: any) => total + (Array.isArray(season.episodes) ? season.episodes.length : 0), 0),
        seasons
      });
    }

    if (action !== "search") return jsonResponse({ error: "Unknown catalogue action." }, 400);
    query = query.trim().replace(/\s+/g, " ").slice(0, 100);
    if (query.length < 2) return jsonResponse({ error: "Enter at least 2 characters." }, 400);

    const tmdbUrl = new URL("https://api.themoviedb.org/3/search/multi");
    tmdbUrl.searchParams.set("query", query);
    tmdbUrl.searchParams.set("include_adult", "false");
    tmdbUrl.searchParams.set("language", "en-US");
    tmdbUrl.searchParams.set("page", "1");

    const response = await fetch(tmdbUrl, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      console.error("TMDB search failed:", response.status);
      return jsonResponse({ error: "The anime catalogue search is temporarily unavailable." }, 502);
    }

    const payload = await response.json();
    const results = (Array.isArray(payload.results) ? payload.results : [])
      .filter((item: any) => item.media_type === "tv" || item.media_type === "movie")
      .slice(0, 20)
      .map((item: any) => ({
        id: item.id,
        media_type: item.media_type,
        title: item.media_type === "movie" ? (item.title ?? item.original_title ?? "") : (item.name ?? item.original_name ?? ""),
        original_title: item.original_title ?? item.original_name ?? "",
        overview: item.overview ?? "",
        poster_path: item.poster_path ?? null,
        backdrop_path: item.backdrop_path ?? null,
        release_date: item.release_date ?? item.first_air_date ?? "",
        genre_ids: Array.isArray(item.genre_ids) ? item.genre_ids : [],
        vote_average: typeof item.vote_average === "number" ? item.vote_average : null,
        original_language: item.original_language ?? "",
        origin_country: Array.isArray(item.origin_country) ? item.origin_country : [],
      }));

    return jsonResponse({
      query,
      page: payload.page ?? 1,
      total_results: payload.total_results ?? results.length,
      results,
    });
  } catch (error) {
    console.error("Anime Hub TMDB function error:", error);
    return jsonResponse({ error: "Something went wrong while searching the catalogue." }, 500);
  }
});
