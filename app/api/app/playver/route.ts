// Temporary check: can the server read the version live on Google Play?
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const r = await fetch("https://play.google.com/store/apps/details?id=com.frontpagestudios.health365&hl=en&gl=IN", {
      headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36", "Accept-Language": "en" },
      cache: "no-store",
    });
    const html = await r.text();
    const m = html.match(/\[\[\["(\d+(?:\.\d+){1,3})"\]\]/);
    const i = html.indexOf('"2.1.');
    return Response.json({ status: r.status, url: r.url, len: html.length, found: m ? m[1] : null, near: i >= 0 ? html.slice(i - 40, i + 40) : null });
  } catch (e) {
    return Response.json({ error: String(e) });
  }
}
