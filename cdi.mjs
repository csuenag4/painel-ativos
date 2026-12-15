// CDI diário do Banco Central (SGS, série 12: taxa diária em % ao dia).
// GET /api/cdi?inicio=2021-12-01   (o BCB limita consultas diárias a 10 anos)

function br(d) {
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

export default async (req) => {
  const p = new URL(req.url).searchParams.get("inicio") || "";
  const hoje = new Date();
  const limite = new Date(Date.UTC(hoje.getUTCFullYear() - 10, hoje.getUTCMonth(), hoje.getUTCDate() + 2));
  let ini = /^\d{4}-\d{2}-\d{2}$/.test(p) ? new Date(p + "T00:00:00Z") : new Date(Date.UTC(hoje.getUTCFullYear() - 5, 0, 1));
  if (ini < limite) ini = limite;
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=${br(ini)}&dataFinal=${br(hoje)}`;
  try {
    const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) throw new Error(`Banco Central respondeu ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j)) throw new Error("Resposta inesperada do Banco Central");
    const taxas = j
      .map((x) => {
        const [d, m, a] = String(x.data).split("/");
        return [`${a}-${m}-${d}`, parseFloat(String(x.valor).replace(",", "."))];
      })
      .filter((x) => isFinite(x[1]));
    return Response.json(
      { inicio: ini.toISOString().slice(0, 10), taxas },
      { headers: { "Cache-Control": "public, max-age=1800", "Netlify-CDN-Cache-Control": "public, s-maxage=3600" } }
    );
  } catch (e) {
    return Response.json({ erro: String(e?.message || e) }, { status: 502 });
  }
};

export const config = { path: "/api/cdi" };
