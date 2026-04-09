/**
 * Frei Diagnose Widget — Notion Proxy
 * Cloudflare Worker som henter pakker fra Notion-databasen og returnerer JSON
 * til widget-en. API-tokenet lagres som en Worker Secret (NOTION_TOKEN).
 *
 * OPPSETT:
 *   1. Installer Wrangler: npm install -g wrangler
 *   2. wrangler login
 *   3. wrangler secret put NOTION_TOKEN   → lim inn Notion integration token
 *   4. wrangler deploy
 *   5. Sett CONFIG.notionProxyUrl i index.html til Worker-URL + "/packages"
 *
 * NOTION INTEGRATION:
 *   - Gå til https://www.notion.so/profile/integrations
 *   - Opprett ny intern integrasjon, gi den lesetilgang
 *   - Del databasen "Pakkeoversikt" med integrasjonen
 */

const NOTION_DB_ID = '5f5940b37b4a405eb75bba9125e05bed'; // Pakkeoversikt

// Kobler Notion Pakkenavn til lokal widget-ID (for scoring-metadata i frontend)
const NAME_TO_ID = {
  'HubSpot Portal-gjennomgang':        'portal-gjennomgang',
  'HubSpot-implementering — én hub':   'hs-implementering',
  'Clean — datavask ved migrasjon':    'clean',
  'Matchmaker':                        'matchmaker',
  'Connect :BRREG':                    'connect-brreg',
  'Connect-plattformen':               'connect-plattformen',
  'Pipeline & forecast-oppsett':       'pipeline-oppsett',
  'Buying signals-oppsett':            'buying-signals',
  'Marketing automation-oppsett':      'marketing-automation',
  'Rapportpakke':                      'rapportpakke',
  'Connect :Find':                     'connect-find',
  'Nettside i HubSpot CMS':            'nettside-hubspot',
  'Backup':                            'backup',
  'Revenue Operations retainer':       'revops-retainer',
};

const PRIORITET_MAP = {
  '🟢 Klar til salg':    'klar',
  '🟡 Under utvikling':  'snart',
  '⚪ Idéstadiet':       'ide',
};

export default {
  async fetch(request, env) {
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (url.pathname !== '/packages') {
      return new Response('Not found', { status: 404 });
    }

    try {
      // Hent alle pakker fra Notion — filtrer bort Idéstadiet
      const notionRes = await fetch(
        `https://api.notion.com/v1/databases/${NOTION_DB_ID}/query`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.NOTION_TOKEN}`,
            'Notion-Version': '2022-06-28',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            filter: {
              property: 'Prioritet',
              select: { does_not_equal: '⚪ Idéstadiet' },
            },
            sorts: [{ property: 'Pakkenavn', direction: 'ascending' }],
          }),
        }
      );

      if (!notionRes.ok) {
        const err = await notionRes.text();
        throw new Error(`Notion API ${notionRes.status}: ${err}`);
      }

      const data = await notionRes.json();

      const packages = data.results
        .map(page => {
          const p = page.properties;
          const name = p.Pakkenavn?.title?.[0]?.plain_text ?? '';
          if (!name) return null;

          return {
            id:       NAME_TO_ID[name] ?? slugify(name),
            name,
            kategori: p.Kategori?.select?.name ?? '',
            prioritet: PRIORITET_MAP[p.Prioritet?.select?.name] ?? 'snart',
            problem:  richText(p.Kundeproblem),
            utfall:   richText(p['Hva kunden sitter igjen med']),
            pris:     richText(p.Pris),
            // scoring og hsBonus er ikke i Notion — de bor i frontend PACKAGES
          };
        })
        .filter(Boolean);

      return new Response(JSON.stringify(packages), {
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600', // Cache 1 time
        },
      });
    } catch (err) {
      console.error(err);
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  },
};

// ── Hjelpere ───────────────────────────────────────────────────
function richText(prop) {
  return prop?.rich_text?.map(t => t.plain_text).join('') ?? '';
}

function slugify(str) {
  return str.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}
