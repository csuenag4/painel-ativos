// Busca de ativos pelo nome ou ticker (Yahoo Finance).
// GET /api/busca?q=vanguard

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export default async (req) => {
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 60);
  if (q.length < 2) return Response.json({ resultados: [] });
  const hosts = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"];
  for (const host of hosts) {
    try {
      const url = `https://${host}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0&listsCount=0&enableFuzzyQuery=false`;
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (!r.ok) continue;
      const j = await r.json();
      const resultados = (j.quotes || [])
        .filter((x) => x.symbol)
        .map((x) => ({
          symbol: x.symbol,
          nome: x.longname || x.shortname || x.symbol,
          bolsa: x.exchDisp || x.exchange || "",
          tipo: x.typeDisp || x.quoteType || "",
        }));
      return Response.json({ resultados }, { headers: { "Cache-Control": "public, max-age=3600" } });
    } catch (e) {
      /* tenta o próximo host */
    }
  }
  return Response.json({ resultados: [], erro: "Busca indisponível no momento" }, { status: 502 });
};

export const config = { path: "/api/busca" };
