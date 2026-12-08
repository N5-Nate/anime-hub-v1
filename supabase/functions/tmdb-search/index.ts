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
    let year = "";
    let sort = "popularity.desc";
    let page = 1;

    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (typeof body?.query === "string") query = body.query;
      if (typeof body?.action === "string") action = body.action;
      if (typeof body?.media_type === "string") mediaType = body.media_type;
      if (Number.isInteger(body?.id)) tmdbId = body.id;
      if (typeof body?.genre === "string") genreId = body.genre;
      if (typeof body?.year === "string") year = body.year;
      if (typeof body?.sort === "string") sort = body.sort;
      if (Number.isInteger(body?.page)) page = body.page;
    }

    const token = Deno.env.get("TMDB_READ_ACCESS_TOKEN");
    if (!token) {
      console.error("Missing TMDB_READ_ACCESS_TOKEN secret");
      return jsonResponse({ error: "Anime search is not configured yet." }, 503);
    }

    if (action === "discover") {
      query = query.trim().replace(/\s+/g, " ").slice(0, 100);
      page = Math.max(1, Math.min(500, Number.isInteger(page) ? page : 1));
      const allowedSorts = ["popularity.desc", "vote_average.desc", "first_air_date.desc"];
      if (!allowedSorts.includes(sort)) sort = "popularity.desc";
      if (genreId && !/^(10759|10749|35|18|10765|9648|80|10766|10768|37|10751|10762)$/.test(genreId)) genreId = "";
      if (year && !/^\d{4}$/.test(year)) year = "";
      const endpoint = query ? "search/tv" : "discover/tv";
      const tmdbUrl = new URL("https://api.themoviedb.org/3/" + endpoint);
      tmdbUrl.searchParams.set("language", "en-US");
      tmdbUrl.searchParams.set("page", String(page));
      if (query) {
        tmdbUrl.searchParams.set("query", query);
        tmdbUrl.searchParams.set("include_adult", "false");
      } else {
        tmdbUrl.searchParams.set("with_original_language", "ja");
        // TMDB TV series do not have a Romance genre (10749 is movie-only).
        // Use the Romance keyword instead, while retaining Animation as the anime filter.
        if (genreId === "10749") {
          tmdbUrl.searchParams.set("with_genres", "16");
          tmdbUrl.searchParams.set("with_keywords", "9840");
        } else {
          tmdbUrl.searchParams.set("with_genres", genreId ? "16," + genreId : "16");
        }
        tmdbUrl.searchParams.set("sort_by", sort);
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
        .filter((item: any) => !query || (Array.isArray(item.genre_ids) && item.genre_ids.includes(16)))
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
      if (query && genreId) results = results.filter((item: any) => item.genre_ids.includes(Number(genreId)));
      if (query && year) results = results.filter((item: any) => (item.release_date || "").startsWith(year));
      if (query && sort === "vote_average.desc") results.sort((a: any, b: any) => b.vote_average - a.vote_average);
      else if (query && sort === "first_air_date.desc") results.sort((a: any, b: any) => (b.release_date || "").localeCompare(a.release_date || ""));
      return jsonResponse({
        query, page: payload.page ?? page, total_results: payload.total_results ?? results.length,
        has_more: (payload.page ?? page) < (payload.total_pages ?? page), results
      });
    }

    if (action === "details" && mediaType === "movie") {
      if (!Number.isInteger(tmdbId) || tmdbId <= 0) return jsonResponse({ error: "A valid movie catalogue ID is required." }, 400);
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const detailResponse = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?language=en-US`, { headers });
      if (!detailResponse.ok) return jsonResponse({ error: "Could not load this anime movie's information." }, 502);
      const detail = await detailResponse.json();
      const videoResponse = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}/videos?language=en-US`, { headers });
      const videoPayload = videoResponse.ok ? await videoResponse.json() : { results: [] };
      const videos = (Array.isArray(videoPayload.results) ? videoPayload.results : [])
        .filter((video: any) => video.site === "YouTube" && typeof video.key === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(video.key) && ["Trailer", "Teaser"].includes(video.type))
        .sort((a: any, b: any) => Number(Boolean(b.official)) - Number(Boolean(a.official)) || Number(a.type !== "Trailer") - Number(b.type !== "Trailer"))
        .slice(0, 5)
        .map((video: any) => ({ name: video.name ?? "Official trailer", key: video.key, site: video.site, type: video.type, official: Boolean(video.official), published_at: video.published_at ?? "" }));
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
        .filter((season: any) => Number(season.season_number) > 0)
        .slice(0, 30);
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
            still_path: episode.still_path ?? null
          }))
        };
      }));
      const videoResponse = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}/videos?language=en-US`, { headers });
      const videoPayload = videoResponse.ok ? await videoResponse.json() : { results: [] };
      const videos = (Array.isArray(videoPayload.results) ? videoPayload.results : [])
        .filter((video: any) => video.site === "YouTube" && typeof video.key === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(video.key) && ["Trailer", "Teaser"].includes(video.type))
        .sort((a: any, b: any) => Number(Boolean(b.official)) - Number(Boolean(a.official)) || (a.type === "Trailer" ? -1 : 1))
        .slice(0, 5)
        .map((video: any) => ({
          name: video.name ?? "Official trailer",
          key: video.key,
          site: video.site,
          type: video.type,
          official: Boolean(video.official),
          published_at: video.published_at ?? ""
        }));
      return jsonResponse({
        id: tmdbId,
        name: detail.name ?? "",
        overview: detail.overview ?? "",
        first_air_date: detail.first_air_date ?? "",
        vote_average: typeof detail.vote_average === "number" ? detail.vote_average : null,
        genres: (Array.isArray(detail.genres) ? detail.genres : []).map((genre: any) => ({ id: genre.id, name: genre.name })),
        videos,
        number_of_seasons: detail.number_of_seasons ?? seasons.length,
        number_of_episodes: detail.number_of_episodes ?? seasons.reduce((n: number, season: any) => n + season.episodes.length, 0),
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
