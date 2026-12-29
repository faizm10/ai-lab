import { readFile } from "node:fs/promises";
import { join } from "node:path";

const types: Record<string, string> = {
  js: "text/javascript",
  css: "text/css",
  svg: "image/svg+xml",
  json: "application/json",
};

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const extension = /^[a-z][a-z0-9-]*\.(js|css|svg|json)$/.exec(name)?.[1];
  if (!extension) return new Response(null, { status: 404 });
  try {
    const source = await readFile(
      join(/* turbopackIgnore: true */ process.cwd(), "labs/site", name),
      "utf8",
    );
    return new Response(source, {
      headers: {
        "Content-Type": types[extension] + "; charset=utf-8",
        "Cache-Control": "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Response(null, { status: 404 });
    throw error;
  }
}
