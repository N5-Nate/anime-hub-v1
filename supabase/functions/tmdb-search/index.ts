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

    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      if (typeof body?.query === "string") query = body.query;
    }

    query = query.trim().replace(/\s+/g, " ").slice(0, 100);
    if (query.length < 2) {
      return jsonResponse({ error: "Enter at least 2 characters." }, 400);
    }

    const token = Deno.env.get("TMDB_READ_ACCESS_TOKEN");
    if (!token) {
      console.error("Missing TMDB_READ_ACCESS_TOKEN secret");
      return jsonResponse({ error: "Anime search is not configured yet." }, 503);
    }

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
