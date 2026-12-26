export const dynamic = "force-dynamic";

/** OpenAI's proof that the person submitting the plugin runs this site: the token its portal shows. */
export function GET() {
  const token = process.env.OPENAI_APPS_CHALLENGE;
  return new Response(token || "Not found", {
    status: token ? 200 : 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
