import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RACES_DIR = path.join(ROOT, 'src', 'data', 'races');

const ISO2_TO_IOC = {
  AR: 'ARG',
  CL: 'CHI',
  PE: 'PER',
  BR: 'BRA',
  UY: 'URU',
  CO: 'COL',
  EC: 'ECU',
  BO: 'BOL',
  PY: 'PAR',
  VE: 'VEN',
  FR: 'FRA',
  ES: 'ESP',
  US: 'USA',
  IT: 'ITA',
  DE: 'GER',
  GB: 'GBR',
  MX: 'MEX',
  CR: 'CRC',
  CH: 'SUI',
  SE: 'SWE',
  NO: 'NOR',
  FI: 'FIN',
  PL: 'POL',
  PT: 'POR',
  CA: 'CAN',
  AU: 'AUS',
  NZ: 'NZL',
  JP: 'JPN',
  ZA: 'RSA'
};

function normalizeCountry(code) {
  if (!code) return 'ARG';
  const c = code.trim().toUpperCase();
  return ISO2_TO_IOC[c] || c;
}

function toTitleCase(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

const COURSES_CONFIG = [
  {
    raceId: '130k',
    id: '130K',
    label: 'Tronador 130K (131 km)',
    discipline: 'Long Trail',
    km: 131,
    dPlus: 6580,
    dMinus: 6580,
    terrain: 3,
    climate: 3,
    altitude: 1000,
    nightHours: 6,
    pointsEnabled: true
  },
  {
    raceId: '85k',
    id: '85K',
    label: 'Frey 85K (88 km)',
    discipline: 'Long Trail',
    km: 88,
    dPlus: 4760,
    dMinus: 4760,
    terrain: 3,
    climate: 3,
    altitude: 1000,
    nightHours: 2,
    pointsEnabled: true
  },
  {
    raceId: '55k',
    id: '55K',
    label: 'Bella Vista 55K (57.5 km)',
    discipline: 'Long Trail',
    km: 57.5,
    dPlus: 3000,
    dMinus: 3000,
    terrain: 3,
    climate: 3,
    altitude: 900,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    raceId: '33k',
    id: '33K',
    label: 'Nahuel Huapi 33K (35 km)',
    discipline: 'Short Trail',
    km: 35,
    dPlus: 1425,
    dMinus: 1425,
    terrain: 3,
    climate: 3,
    altitude: 800,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    raceId: '22k',
    id: '22K',
    label: 'Cerro Lindo 22K (22 km)',
    discipline: 'Classic Trail',
    km: 22,
    dPlus: 985,
    dMinus: 985,
    terrain: 3,
    climate: 3,
    altitude: 800,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    raceId: '12k',
    id: '12K',
    label: 'Otto 12K (12.5 km)',
    discipline: 'Classic Trail',
    km: 12.5,
    dPlus: 500,
    dMinus: 500,
    terrain: 3,
    climate: 3,
    altitude: 800,
    nightHours: 0,
    pointsEnabled: true
  }
];

async function fetchAllRunnersForRace(raceId) {
  const headers = {
    'content-type': 'application/json',
    'X-Tenant': 'barilochebyutmb_2026',
    'Origin': 'https://live.utmb.world',
    'Referer': 'https://live.utmb.world/'
  };

  const runners = [];
  let page = 0;
  const limit = 500;
  let totalRunner = 0;

  while (true) {
    const url = `https://utmblive-api.utmb.world/races/${raceId}/progressive?type=FINAL_RANKING&page=${page}&limit=${limit}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      console.error(`Error fetching ${raceId} page ${page}:`, res.status);
      break;
    }
    const data = await res.json();
    totalRunner = data.totalRunner || 0;
    const batch = data.runners || [];
    if (batch.length === 0) break;
    runners.push(...batch);
    console.log(`  Fetched ${raceId} page ${page}: got ${batch.length} runners (total so far: ${runners.length}/${totalRunner})`);
    if (runners.length >= totalRunner) break;
    page++;
  }

  return runners;
}

async function main() {
  console.log('=== IMPORTANDO RESULTADOS PATAGONIA BARILOCHE BY UTMB 2026 ===');

  const allResults = [];

  for (const c of COURSES_CONFIG) {
    console.log(`\nDescargando corredores de ${c.label} (${c.raceId})...`);
    const rawRunners = await fetchAllRunnersForRace(c.raceId);
    console.log(`Total recibidos para ${c.label}: ${rawRunners.length}`);

    let countAdded = 0;
    for (const r of rawRunners) {
      if (!r.raceTime || r.raceTime === '00:00:00') continue;
      // Finisher check
      if (r.status !== 'f' && !r.isFinisher) continue;

      const name = toTitleCase(r.info?.fullname || '');
      if (!name) continue;

      const sex = (r.info?.sex === 'F') ? 'F' : 'M';
      const country = normalizeCountry(r.info?.countryCode);
      const ageCategory = r.info?.category || 'General';

      allResults.push({
        course: c.id,
        name,
        country,
        sex,
        ageCategory,
        time: r.raceTime
      });
      countAdded++;
    }
    console.log(`  Procesados y validados para ${c.id}: ${countAdded}`);
  }

  console.log(`\nTotal general de resultados procesados: ${allResults.length}`);

  const raceData = {
    slug: 'bariloche-utmb-2026',
    name: 'Patagonia Bariloche by UTMB 2026',
    date: '2026-11-21',
    location: 'San Carlos de Bariloche, Río Negro, Argentina',
    courses: COURSES_CONFIG.map(({ raceId, ...rest }) => rest),
    results: allResults
  };

  const outputPath = path.join(RACES_DIR, 'bariloche-utmb-2026.json');
  fs.writeFileSync(outputPath, JSON.stringify(raceData, null, 1));
  console.log(`Guardado ${outputPath} (${(fs.statSync(outputPath).size / 1024).toFixed(1)} KB)`);

  // Regenerar index.ts
  console.log('\nRegenerando src/data/races/index.ts...');
  const files = fs.readdirSync(RACES_DIR).filter((f) => f.endsWith('.json')).sort();
  const imports = files.map((f, i) => `import r${i} from "./${f}";`).join('\n');
  const list = files.map((_, i) => `r${i}`).join(', ');
  fs.writeFileSync(
    path.join(RACES_DIR, 'index.ts'),
    `// ARCHIVO GENERADO por scripts/importar-carrera.mjs. No editar a mano.\n` +
    `import type { RaceData } from "@/lib/raceTypes";\n${imports}\n\n` +
    `export const RACES_RAW = [${list}] as unknown as RaceData[];\n`
  );
  console.log(`[OK] index.ts actualizado con ${files.length} carreras:`);
  files.forEach(f => console.log('  -', f));
}

main().catch(console.error);
