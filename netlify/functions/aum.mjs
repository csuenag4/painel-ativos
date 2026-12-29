// GET /api/aum?symbol=WRLD11.SA -> patrimônio atual e histórico do ETF
import { aum } from "../lib/aum.mjs";

export default async (req) => {
  const symbol = (new URL(req.url).searchParams.get("symbol") || "").trim().slice(0, 30);
  if (!/^[A-Za-z0-9.^=\-]+$/.test(symbol)) return Response.json({ erro: "Informe symbol" }, { status: 400 });
  const r = await aum(symbol);
  const provisorio = r.erro || r.parcial || r.falhou || (r.avisos || []).length;
  return Response.json(r, {
    headers: provisorio
      ? { "Cache-Control": "no-store" }
      : { "Cache-Control": "public, max-age=300", "Netlify-CDN-Cache-Control": "public, s-maxage=7200, stale-while-revalidate=86400" },
  });
};

export const config = { path: "/api/aum" };
