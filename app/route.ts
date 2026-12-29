import { readFile } from "node:fs/promises";
import { join } from "node:path";

// The homepage is its own document. CityPulse's fonts, theme, map and data
// requests only belong to its own route.
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.has("insight")) {
    return new Response(null, { status: 307, headers: { Location: "/labs/citypulse" + url.search } });
  }
  const html = await readFile(join(process.cwd(), "labs/site/index.html"), "utf8");
  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
