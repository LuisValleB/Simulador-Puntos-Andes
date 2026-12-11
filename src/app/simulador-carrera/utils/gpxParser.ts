export interface ProfilePoint {
  distance: number;    // km acumulados
  elevation: number;   // metros
  lat: number;
  lon: number;
  gradient?: number;   // % gradiente respecto al punto anterior
  time?: number;       // epoch ms (opcional)
}

export interface TrackData {
  points: ProfilePoint[];
  totalDistance: number;         // km
  dPlus: number;                 // metros D+ (con histéresis de 2 m)
  dMinus: number;                // metros D- (con histéresis de 2 m)
  kme: number;                   // KmE = distancia + D+/100 + D-/200
  altitudeAvg: number;           // altitud media (promedio de <ele>)
  hasTime: boolean;              // true si trae tiempos válidos (> 0 s)
  elapsedSeconds: number | null; // último timestamp válido - primer timestamp válido
  movingSeconds: number | null;  // suma de intervalos con v > 0.5 km/h y dt < 60 s
  avgHeartRate: number | null;   // FC media (ppm), si existe en el archivo
  avgTemp: number | null;        // temperatura media (°C), si existe en el archivo
}

interface RawPoint {
  lat: number;
  lon: number;
  ele: number;
  hasEle: boolean;
  timeMs?: number;
  hr?: number;
  temp?: number;
}

const ELEVATION_HYSTERESIS_M = 2;
const MOVING_MIN_SPEED_KMH = 0.5;
const MOVING_MAX_GAP_SEC = 60;

function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseIsoTimestamp(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : undefined;
}

function getLocalTagName(el: Element): string {
  if (el.localName) return el.localName.toLowerCase();
  const tag = el.tagName.toLowerCase();
  const idx = tag.indexOf(':');
  return idx >= 0 ? tag.slice(idx + 1) : tag;
}

function parseKmlWithDOM(xmlDoc: Document): RawPoint[] {
  const rawPoints: RawPoint[] = [];

  // 1. Buscar <gx:Track> (soporta <when> y <gx:coord>)
  const tracks: Element[] = [];
  const allElements = xmlDoc.getElementsByTagName('*');
  for (let i = 0; i < allElements.length; i++) {
    if (getLocalTagName(allElements[i]) === 'track') {
      tracks.push(allElements[i]);
    }
  }

  if (tracks.length > 0) {
    for (const track of tracks) {
      const whenTexts: string[] = [];
      const coordTexts: string[] = [];
      for (let i = 0; i < track.children.length; i++) {
        const child = track.children[i];
        const local = getLocalTagName(child);
        if (local === 'when') {
          whenTexts.push(child.textContent || '');
        } else if (local === 'coord') {
          coordTexts.push(child.textContent || '');
        }
      }

      for (let i = 0; i < coordTexts.length; i++) {
        const parts = coordTexts[i].trim().split(/\s+/);
        if (parts.length >= 2) {
          const lon = parseFloat(parts[0]);
          const lat = parseFloat(parts[1]);
          const parsedEle = parts.length >= 3 ? parseFloat(parts[2]) : NaN;
          const hasEle = Number.isFinite(parsedEle);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const timeMs = i < whenTexts.length ? parseIsoTimestamp(whenTexts[i]) : undefined;
            rawPoints.push({
              lat,
              lon,
              ele: hasEle ? parsedEle : 0,
              hasEle,
              timeMs,
            });
          }
        }
      }
    }
    if (rawPoints.length > 0) {
      return rawPoints;
    }
  }

  // 2. Fallback a <LineString> / <coordinates> (sin tiempos)
  const coordinatesNodes = xmlDoc.getElementsByTagName('coordinates');
  for (let i = 0; i < coordinatesNodes.length; i++) {
    const text = coordinatesNodes[i].textContent || '';
    const pairs = text.trim().split(/\s+/);
    for (const pair of pairs) {
      if (!pair) continue;
      const parts = pair.split(',');
      if (parts.length >= 2) {
        const lon = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);
        const parsedEle = parts.length >= 3 ? parseFloat(parts[2]) : NaN;
        const hasEle = Number.isFinite(parsedEle);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          rawPoints.push({
            lat,
            lon,
            ele: hasEle ? parsedEle : 0,
            hasEle,
          });
        }
      }
    }
  }

  return rawPoints;
}

function parseKmlWithRegex(fileContent: string): RawPoint[] {
  const rawPoints: RawPoint[] = [];

  // 1. Buscar <gx:Track>
  const trackRegex = /<(?:[a-zA-Z0-9_-]+:)?Track\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?Track>/gi;
  let trackMatch: RegExpExecArray | null;
  while ((trackMatch = trackRegex.exec(fileContent)) !== null) {
    const body = trackMatch[1];
    const whenTexts: string[] = [];
    const coordTexts: string[] = [];

    const whenRegex = /<when\b[^>]*>([\s\S]*?)<\/when>/gi;
    let wm: RegExpExecArray | null;
    while ((wm = whenRegex.exec(body)) !== null) {
      whenTexts.push(wm[1]);
    }

    const coordRegex = /<(?:[a-zA-Z0-9_-]+:)?coord\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?coord>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = coordRegex.exec(body)) !== null) {
      coordTexts.push(cm[1]);
    }

    for (let i = 0; i < coordTexts.length; i++) {
      const parts = coordTexts[i].trim().split(/\s+/);
      if (parts.length >= 2) {
        const lon = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);
        const parsedEle = parts.length >= 3 ? parseFloat(parts[2]) : NaN;
        const hasEle = Number.isFinite(parsedEle);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const timeMs = i < whenTexts.length ? parseIsoTimestamp(whenTexts[i]) : undefined;
          rawPoints.push({
            lat,
            lon,
            ele: hasEle ? parsedEle : 0,
            hasEle,
            timeMs,
          });
        }
      }
    }
  }

  if (rawPoints.length > 0) {
    return rawPoints;
  }

  // 2. Fallback a <coordinates>
  const coordsRegex = /<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>/gi;
  let match: RegExpExecArray | null;
  while ((match = coordsRegex.exec(fileContent)) !== null) {
    const pairs = match[1].trim().split(/\s+/);
    for (const pair of pairs) {
      if (!pair) continue;
      const parts = pair.split(',');
      if (parts.length >= 2) {
        const lon = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);
        const parsedEle = parts.length >= 3 ? parseFloat(parts[2]) : NaN;
        const hasEle = Number.isFinite(parsedEle);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          rawPoints.push({
            lat,
            lon,
            ele: hasEle ? parsedEle : 0,
            hasEle,
          });
        }
      }
    }
  }

  return rawPoints;
}

function parseGpxWithDOM(xmlDoc: Document): RawPoint[] {
  let nodes = xmlDoc.getElementsByTagName('trkpt');
  if (nodes.length === 0) nodes = xmlDoc.getElementsByTagName('rtept');
  if (nodes.length === 0) nodes = xmlDoc.getElementsByTagName('wpt');

  const rawPoints: RawPoint[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const pt = nodes[i];
    const lat = parseFloat(pt.getAttribute('lat') || '');
    const lon = parseFloat(pt.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    let ele = 0;
    let hasEle = false;
    let timeMs: number | undefined;
    let hr: number | undefined;
    let temp: number | undefined;

    const descendants = pt.getElementsByTagName('*');
    for (let j = 0; j < descendants.length; j++) {
      const el = descendants[j];
      const local = getLocalTagName(el);
      if (local === 'ele' && !hasEle) {
        const v = parseFloat(el.textContent || '');
        if (Number.isFinite(v)) {
          ele = v;
          hasEle = true;
        }
      } else if (local === 'time' && timeMs === undefined) {
        timeMs = parseIsoTimestamp(el.textContent);
      } else if ((local === 'hr' || local === 'heartrate') && hr === undefined) {
        const v = parseFloat(el.textContent || '');
        if (Number.isFinite(v) && v > 0 && v < 260) {
          hr = v;
        }
      } else if ((local === 'atemp' || local === 'temp') && temp === undefined) {
        const v = parseFloat(el.textContent || '');
        if (Number.isFinite(v) && v > -60 && v < 70) {
          temp = v;
        }
      }
    }

    rawPoints.push({ lat, lon, ele, hasEle, timeMs, hr, temp });
  }

  return rawPoints;
}

function parseGpxWithRegex(fileContent: string): RawPoint[] {
  const extractTagPoints = (tagName: string): RawPoint[] => {
    const pts: RawPoint[] = [];
    const blockRegex = new RegExp(`<${tagName}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${tagName}>)`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = blockRegex.exec(fileContent)) !== null) {
      const attrs = m[1] || '';
      const body = m[2] || '';

      const latM = /\blat=["']([^"']+)["']/i.exec(attrs);
      const lonM = /\blon=["']([^"']+)["']/i.exec(attrs);
      if (!latM || !lonM) continue;

      const lat = parseFloat(latM[1]);
      const lon = parseFloat(lonM[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      let ele = 0;
      let hasEle = false;
      const eleM = /<ele\b[^>]*>([^<]+)<\/ele>/i.exec(body);
      if (eleM) {
        const v = parseFloat(eleM[1]);
        if (Number.isFinite(v)) {
          ele = v;
          hasEle = true;
        }
      }

      const timeM = /<time\b[^>]*>([^<]+)<\/time>/i.exec(body);
      const timeMs = timeM ? parseIsoTimestamp(timeM[1]) : undefined;

      let hr: number | undefined;
      const hrM = /<(?:[a-zA-Z0-9_-]+:)?(?:hr|heartrate)\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?(?:hr|heartrate)>/i.exec(body);
      if (hrM) {
        const v = parseFloat(hrM[1]);
        if (Number.isFinite(v) && v > 0 && v < 260) hr = v;
      }

      let temp: number | undefined;
      const tempM = /<(?:[a-zA-Z0-9_-]+:)?(?:atemp|temp)\b[^>]*>([^<]+)<\/(?:[a-zA-Z0-9_-]+:)?(?:atemp|temp)>/i.exec(body);
      if (tempM) {
        const v = parseFloat(tempM[1]);
        if (Number.isFinite(v) && v > -60 && v < 70) temp = v;
      }

      pts.push({ lat, lon, ele, hasEle, timeMs, hr, temp });
    }
    return pts;
  };

  let rawPoints = extractTagPoints('trkpt');
  if (rawPoints.length === 0) rawPoints = extractTagPoints('rtept');
  if (rawPoints.length === 0) rawPoints = extractTagPoints('wpt');
  return rawPoints;
}

export function formatSecondsHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
}

export function parseGPX(fileContent: string): TrackData {
  let rawPoints: RawPoint[] = [];

  const isKML =
    /<kml[\s>]/i.test(fileContent) ||
    /<(?:[a-zA-Z0-9_-]+:)?Track[\s>]/i.test(fileContent) ||
    (/<LineString[\s>]/i.test(fileContent) && /<coordinates[\s>]/i.test(fileContent));

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(fileContent, 'text/xml');
    const hasParseError = xmlDoc.getElementsByTagName('parsererror').length > 0;

    if (!hasParseError) {
      rawPoints = isKML ? parseKmlWithDOM(xmlDoc) : parseGpxWithDOM(xmlDoc);
    }
    if (rawPoints.length === 0) {
      rawPoints = isKML ? parseKmlWithRegex(fileContent) : parseGpxWithRegex(fileContent);
    }
  } else {
    rawPoints = isKML ? parseKmlWithRegex(fileContent) : parseGpxWithRegex(fileContent);
  }

  if (!rawPoints.length) {
    throw new Error('No se encontraron coordenadas válidas en el archivo. Asegúrate de que sea un formato GPX o KML con rutas/tracks definidos.');
  }

  let cumulativeDistance = 0;
  let dPlus = 0;
  let dMinus = 0;
  let refEle: number | null = null;
  let elevationSum = 0;
  let elevationCount = 0;

  let firstValidTime: number | null = null;
  let lastValidTime: number | null = null;
  let prevTimedPoint: { lat: number; lon: number; timeMs: number } | null = null;
  let movingTimeMs = 0;
  let validDistinctTimestamps = 0;

  let hrSum = 0;
  let hrCount = 0;
  let tempSum = 0;
  let tempCount = 0;

  const points: ProfilePoint[] = rawPoints.map((point, i) => {
    let gradient = 0;
    if (i > 0) {
      const prev = rawPoints[i - 1];
      const segDist = haversineDistance(prev.lat, prev.lon, point.lat, point.lon);
      cumulativeDistance += segDist;
      const elevDiff = point.ele - prev.ele;
      gradient = segDist > 0 ? (elevDiff / (segDist * 1000)) * 100 : 0;
    }

    // D+ / D- con histéresis de 2 m y promedio de <ele>
    if (point.hasEle) {
      elevationSum += point.ele;
      elevationCount++;
      if (refEle === null) {
        refEle = point.ele;
      } else {
        const diff = point.ele - refEle;
        if (Math.abs(diff) >= ELEVATION_HYSTERESIS_M) {
          if (diff > 0) dPlus += diff;
          else dMinus += Math.abs(diff);
          refEle = point.ele;
        }
      }
    }

    // Tiempos (ignorar puntos sin <time> o con timestamps inválidos/duplicados)
    if (point.timeMs !== undefined && Number.isFinite(point.timeMs)) {
      if (firstValidTime === null) {
        firstValidTime = point.timeMs;
        lastValidTime = point.timeMs;
        prevTimedPoint = { lat: point.lat, lon: point.lon, timeMs: point.timeMs };
        validDistinctTimestamps = 1;
      } else if (prevTimedPoint && point.timeMs > prevTimedPoint.timeMs) {
        const dtMs = point.timeMs - prevTimedPoint.timeMs;
        const dtSec = dtMs / 1000;
        if (dtSec < MOVING_MAX_GAP_SEC) {
          const segDistKm = haversineDistance(prevTimedPoint.lat, prevTimedPoint.lon, point.lat, point.lon);
          const speedKmh = (segDistKm * 3600) / dtSec;
          if (speedKmh > MOVING_MIN_SPEED_KMH) {
            movingTimeMs += dtMs;
          }
        }
        lastValidTime = point.timeMs;
        prevTimedPoint = { lat: point.lat, lon: point.lon, timeMs: point.timeMs };
        validDistinctTimestamps++;
      }
    }

    if (point.hr !== undefined) {
      hrSum += point.hr;
      hrCount++;
    }
    if (point.temp !== undefined) {
      tempSum += point.temp;
      tempCount++;
    }

    return {
      distance: parseFloat(cumulativeDistance.toFixed(3)),
      elevation: Math.round(point.ele),
      lat: point.lat,
      lon: point.lon,
      gradient: parseFloat(gradient.toFixed(1)),
      ...(point.timeMs !== undefined ? { time: point.timeMs } : {}),
    };
  });

  if (cumulativeDistance <= 0) {
    throw new Error('El track contiene coordenadas pero no describe una distancia medible.');
  }

  const elapsedSeconds =
    firstValidTime !== null &&
    lastValidTime !== null &&
    validDistinctTimestamps >= 2 &&
    lastValidTime > firstValidTime
      ? Math.round((lastValidTime - firstValidTime) / 1000)
      : null;

  const hasTime = elapsedSeconds !== null && elapsedSeconds > 0;
  const movingSeconds = hasTime ? Math.round(movingTimeMs / 1000) : null;
  const avgHeartRate = hrCount > 0 ? Math.round(hrSum / hrCount) : null;
  const avgTemp = tempCount > 0 ? parseFloat((tempSum / tempCount).toFixed(1)) : null;

  // Fórmula MTR de Puntos Andes: KmE = distancia + D+/100 + D-/200
  const kme = parseFloat((cumulativeDistance + (dPlus / 100) + (dMinus / 200)).toFixed(2));

  return {
    points,
    totalDistance: parseFloat(cumulativeDistance.toFixed(2)),
    dPlus: Math.round(dPlus),
    dMinus: Math.round(dMinus),
    kme,
    altitudeAvg: elevationCount > 0 ? Math.round(elevationSum / elevationCount) : 0,
    hasTime,
    elapsedSeconds,
    movingSeconds,
    avgHeartRate,
    avgTemp,
  };
}
