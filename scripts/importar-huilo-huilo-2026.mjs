import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RACES_DIR = path.join(ROOT, 'src', 'data', 'races');

const ISO_TO_IOC = {
  CHL: 'CHI',
  CL: 'CHI',
  ARG: 'ARG',
  AR: 'ARG',
  PER: 'PER',
  PE: 'PER',
  BRA: 'BRA',
  BR: 'BRA',
  COL: 'COL',
  CO: 'COL',
  ECU: 'ECU',
  EC: 'ECU',
  BOL: 'BOL',
  BO: 'BOL',
  URU: 'URU',
  UY: 'URU',
  PAR: 'PAR',
  PY: 'PAR',
  VEN: 'VEN',
  VE: 'VEN',
  USA: 'USA',
  US: 'USA',
  FRA: 'FRA',
  FR: 'FRA',
  ESP: 'ESP',
  ES: 'ESP'
};

function normalizeCountry(c) {
  if (!c) return 'CHI';
  const u = c.trim().toUpperCase();
  return ISO_TO_IOC[u] || u;
}

function toTitleCase(str) {
  if (!str) return '';
  return str
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function parseTime(t) {
  if (!t) return null;
  const mh = t.match(/^(\d{1,2})h(\d{2})'(\d{2})/);
  if (mh) {
    return `${mh[1].padStart(2, '0')}:${mh[2]}:${mh[3]}`;
  }
  const mm = t.match(/^(\d{1,2})'(\d{2})/);
  if (mm) {
    return `00:${mm[1].padStart(2, '0')}:${mm[2]}`;
  }
  return null;
}

const COURSES_CONFIG = [
  {
    id: '60K',
    label: '60K Huilo Huilo (56.5 km)',
    discipline: 'Long Trail',
    km: 56.5,
    dPlus: 2400,
    dMinus: 2400,
    terrain: 3,
    climate: 3,
    altitude: 600,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    id: '45K',
    label: '45K Huilo Huilo (45.1 km)',
    discipline: 'Short Trail',
    km: 45.1,
    dPlus: 1645,
    dMinus: 1645,
    terrain: 3,
    climate: 3,
    altitude: 600,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    id: '20K Volcanes',
    label: '20K Volcanes (22 km)',
    discipline: 'Classic Trail',
    km: 22,
    dPlus: 750,
    dMinus: 750,
    terrain: 3,
    climate: 3,
    altitude: 600,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    id: '20K Bosque',
    label: '20K Bosque (18.5 km)',
    discipline: 'Classic Trail',
    km: 18.5,
    dPlus: 875,
    dMinus: 875,
    terrain: 3,
    climate: 3,
    altitude: 600,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    id: '10K Rio Fuy',
    label: '10K Río Fuy (9.5 km)',
    discipline: 'Classic Trail',
    km: 9.5,
    dPlus: 270,
    dMinus: 270,
    terrain: 3,
    climate: 3,
    altitude: 600,
    nightHours: 0,
    pointsEnabled: true
  },
  {
    id: '6K',
    label: '6K Experience (6.3 km)',
    discipline: 'Classic Trail',
    km: 6.3,
    dPlus: 220,
    dMinus: 220,
    terrain: 3,
    climate: 3,
    altitude: 600,
    nightHours: 0,
    pointsEnabled: true
  }
];

async function main() {
  console.log('=== IMPORTANDO RESULTADOS COLUMBIA TRAIL CHALLENGE HUILO HUILO 2026 ===');

  let claxPath = path.join(ROOT, 'scripts', 'huilo.clax');
  if (!fs.existsSync(claxPath)) {
    console.log('Descargando archivo .clax oficial desde kron.cl...');
    const res = await fetch('https://resultados.kron.cl/eventos/Columbia_Trail_Challenge_Huilo_Huilo_2026.clax');
    const text = await res.text();
    fs.writeFileSync(claxPath, text);
  }

  const clax = fs.readFileSync(claxPath, 'utf-8');

  // Parse Engages
  const engages = new Map();
  const eRegex = /<E\s+([^>]+)\/>/g;
  let m;
  while ((m = eRegex.exec(clax)) !== null) {
    const attrsStr = m[1];
    const attrs = {};
    const attrRegex = /([a-zA-Z0-9_]+)="([^"]*)"/g;
    let am;
    while ((am = attrRegex.exec(attrsStr)) !== null) {
      attrs[am[1]] = am[2];
    }
    if (attrs.d) {
      engages.set(attrs.d, attrs);
    }
  }
  console.log(`Participantes registrados (Engages): ${engages.size}`);

  // Parse Resultats
  const resultsByCourse = {};
  for (const c of COURSES_CONFIG) {
    resultsByCourse[c.id] = [];
  }

  const rRegex = /<R\s+([^>]+)\/>/g;
  let totalProcessed = 0;
  let totalIgnored = 0;

  while ((m = rRegex.exec(clax)) !== null) {
    const attrsStr = m[1];
    const attrs = {};
    const attrRegex = /([a-zA-Z0-9_]+)="([^"]*)"/g;
    let am;
    while ((am = attrRegex.exec(attrsStr)) !== null) {
      attrs[am[1]] = am[2];
    }

    if (!attrs.d || !attrs.t) continue;
    const time = parseTime(attrs.t);
    if (!time) {
      // DNF or Abandono
      totalIgnored++;
      continue;
    }

    const eng = engages.get(attrs.d);
    if (!eng) continue;

    const courseId = eng.p;
    if (!resultsByCourse[courseId]) {
      // Ignorar carreras no competitivas (como 2K o 2K Senior si las hubiera)
      continue;
    }

    const name = toTitleCase(eng.n);
    if (!name) continue;

    const sex = (eng.x === 'F') ? 'F' : 'M';
    const country = normalizeCountry(eng.na);
    const ageCategory = eng.ca || 'General';

    resultsByCourse[courseId].push({
      course: courseId,
      name,
      country,
      sex,
      ageCategory,
      time
    });
    totalProcessed++;
  }

  console.log(`Total clasificados procesados con tiempo válido: ${totalProcessed} (abandonos omitidos: ${totalIgnored})`);

  for (const c of COURSES_CONFIG) {
    console.log(`  - ${c.id}: ${resultsByCourse[c.id].length} corredores`);
  }

  const allResults = [];
  for (const c of COURSES_CONFIG) {
    allResults.push(...resultsByCourse[c.id]);
  }

  const raceData = {
    slug: 'huilo-huilo-trail-2026',
    name: 'Columbia Trail Challenge Huilo Huilo 2026',
    date: '2026-11-21',
    location: 'Reserva Biológica Huilo Huilo, Neltume, Región de Los Ríos, Chile',
    courses: COURSES_CONFIG,
    results: allResults
  };

  const outputPath = path.join(RACES_DIR, 'huilo-huilo-trail-2026.json');
  fs.writeFileSync(outputPath, JSON.stringify(raceData, null, 1));
  console.log(`\nGuardado ${outputPath} (${(fs.statSync(outputPath).size / 1024).toFixed(1)} KB)`);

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
