// apps/web_client/src/lib/coverage.ts
// Client-side coverage & pricing validation for Delivery Lakay (Web Client)

export interface ServiceArea {
  id: string;
  type: 'DEPARTMENT' | 'ARRONDISSEMENT' | 'COMMUNE' | 'COMMUNAL_SECTION' | 'ZONE';
  name: string;
  nameKr: string;
  code: string;
  parentId: string | null;
  isActive: boolean;
  isLaunched: boolean;
  latitude?: number | null;
  longitude?: number | null;
  radiusKm?: number | null;
  sortOrder: number;
}

export interface AreaPricing {
  id: string;
  areaId: string;
  baseFee: number | null;
  perKmFee: number | null;
  nightSurcharge: number | null;
  minOrderAmount: number | null;
  estimatedDeliveryMinutes: number | null;
  serviceFeePercent: number | null;
  specialConditions: string | null;
  isConfigured: boolean;
}

// Fallback active zones in Cap-Haïtien when offline or initial load
const FALLBACK_ZONES: ServiceArea[] = [
  { id: 'zone-centre-ville', type: 'ZONE', name: 'Centre-Ville Okap', nameKr: 'Sant Vil Okap', code: 'HTI-N-CAP-CA-CV', parentId: 'sec-bande-du-nord', isActive: true, isLaunched: true, radiusKm: 3.0, sortOrder: 1 },
  { id: 'zone-haut-du-cap', type: 'ZONE', name: 'Haut du Cap', nameKr: 'Odika', code: 'HTI-N-CAP-CA-HC', parentId: 'sec-haut-du-cap', isActive: true, isLaunched: true, radiusKm: 2.5, sortOrder: 2 },
  { id: 'zone-vertieres', type: 'ZONE', name: 'Vertières', nameKr: 'Vètyè', code: 'HTI-N-CAP-CA-VE', parentId: 'sec-haut-du-cap', isActive: true, isLaunched: true, radiusKm: 2.5, sortOrder: 3 },
  { id: 'zone-petite-anse', type: 'ZONE', name: 'Petite-Anse / Cité Lescot', nameKr: 'Ti Ans / Sit Lesko', code: 'HTI-N-CAP-CA-PA', parentId: 'sec-petit-anse', isActive: true, isLaunched: true, radiusKm: 2.0, sortOrder: 4 },
  { id: 'zone-carenage', type: 'ZONE', name: 'Carénage / Moralès', nameKr: 'Karenaj / Moralès', code: 'HTI-N-CAP-CA-CR', parentId: 'sec-bande-du-nord', isActive: true, isLaunched: true, radiusKm: 2.0, sortOrder: 5 },
];

const SUPABASE_URL = 'https://xwmxgpdkmrzoraibdzrf.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh3bXhncGRrbXJ6b3JhaWJkenJmIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MTQyMDYxMywiZXhwIjoyMTA2OTk2NjEzfQ.Bg6Sv7HR35FShSu9QiTpYcYKUq8RrH3tg0IPFYq6zQU';

let cachedAreas: ServiceArea[] | null = null;
let cachedPricing: Record<string, AreaPricing> | null = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 10 * 1000; // 10 seconds cache so admin price updates reflect quickly

/**
 * Fetch coverage data from Supabase platform_settings
 */
export async function getClientCoverage(): Promise<{
  areas: ServiceArea[];
  pricing: Record<string, AreaPricing>;
}> {
  const now = Date.now();
  if (cachedAreas && cachedPricing && now - lastFetchTime < CACHE_TTL_MS) {
    return { areas: cachedAreas, pricing: cachedPricing };
  }

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/platform_settings?key=in.(haiti_coverage_areas,haiti_area_pricing)&select=key,value`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (res.ok) {
      const rows = await res.json();
      let areas: ServiceArea[] = [];
      let pricing: Record<string, AreaPricing> = {};

      for (const row of rows) {
        const val = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
        if (row.key === 'haiti_coverage_areas' && Array.isArray(val)) {
          areas = val;
        } else if (row.key === 'haiti_area_pricing' && val && typeof val === 'object') {
          pricing = val;
        }
      }

      if (areas.length > 0) {
        cachedAreas = areas;
        cachedPricing = pricing;
        lastFetchTime = now;
        return { areas, pricing };
      }
    }
  } catch (e) {
    console.warn('Could not fetch remote coverage, using local fallback:', e);
  }

  // Fallback
  return {
    areas: cachedAreas || FALLBACK_ZONES,
    pricing: cachedPricing || {},
  };
}

/**
 * Check if an area is effectively available.
 * ENFORCES PARENT RULE: Child is only available when itself is active AND every parent up the tree is active!
 */
export function isAreaAvailable(area: ServiceArea, allAreas: ServiceArea[]): boolean {
  if (!area.isActive) return false;

  let parentId = area.parentId;
  while (parentId) {
    const parent = allAreas.find(a => a.id === parentId);
    if (!parent) break;
    if (!parent.isActive) return false; // Parent is inactive -> child is BLOCKED!
    parentId = parent.parentId;
  }

  return true;
}

/**
 * Get all delivery zones that are currently active AND whose parents are all active.
 */
export async function getActiveDeliveryZones(): Promise<ServiceArea[]> {
  const { areas } = await getClientCoverage();
  return areas.filter(a => a.type === 'ZONE' && isAreaAvailable(a, areas));
}

/**
 * Find effective pricing for a zone or area, walking up to parent if unconfigured.
 */
export function getZoneEffectivePricing(
  areaId: string,
  allAreas: ServiceArea[],
  pricingMap: Record<string, AreaPricing>
): {
  pricing: AreaPricing | null;
  inheritedFrom: string | null;
  isDirect: boolean;
} {
  const direct = pricingMap[areaId];
  if (direct && direct.isConfigured && direct.baseFee !== null) {
    return { pricing: direct, inheritedFrom: null, isDirect: true };
  }

  const area = allAreas.find(a => a.id === areaId);
  if (!area) return { pricing: null, inheritedFrom: null, isDirect: false };

  let parentId = area.parentId;
  while (parentId) {
    const parent = allAreas.find(a => a.id === parentId);
    if (!parent) break;
    const parentPricing = pricingMap[parent.id];
    if (parentPricing && parentPricing.isConfigured && parentPricing.baseFee !== null) {
      return { pricing: parentPricing, inheritedFrom: parent.name, isDirect: false };
    }
    parentId = parent.parentId;
  }

  // Not configured anywhere in the chain!
  return { pricing: null, inheritedFrom: null, isDirect: false };
}

function normalizeText(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-_/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validate customer location (zone or address text).
 * Returns availability, matching area, and applicable pricing.
 */
export async function validateCustomerLocation(locationText: string): Promise<{
  isCovered: boolean;
  isAvailable: boolean;
  area: ServiceArea | null;
  pricing: AreaPricing | null;
  isPricingConfigured: boolean;
  message: string;
}> {
  if (!locationText || !locationText.trim()) {
    return {
      isCovered: false,
      isAvailable: false,
      area: null,
      pricing: null,
      isPricingConfigured: false,
      message: 'Tanpri chwazi oswa antre yon zòn livrezon.',
    };
  }

  const { areas, pricing: pricingMap } = await getClientCoverage();
  const clean = normalizeText(locationText);

  // Prioritize exact match and most specific area type (ZONE > COMMUNAL_SECTION > COMMUNE > ARRONDISSEMENT > DEPARTMENT)
  const TYPE_PRIORITY: Record<ServiceArea['type'], number> = {
    ZONE: 5,
    COMMUNAL_SECTION: 4,
    COMMUNE: 3,
    ARRONDISSEMENT: 2,
    DEPARTMENT: 1,
  };

  const candidates = areas
    .map(a => {
      const aNorm = normalizeText(a.name);
      const krNorm = normalizeText(a.nameKr || '');
      const codeNorm = normalizeText(a.code || '');
      let score = 0;

      if (aNorm === clean || (krNorm && krNorm === clean) || (codeNorm && codeNorm === clean)) {
        score = 1000;
      } else if (aNorm && clean.includes(aNorm)) {
        score = 100 + aNorm.length;
      } else if (krNorm && clean.includes(krNorm)) {
        score = 100 + krNorm.length;
      } else if (aNorm && aNorm.includes(clean) && clean.length >= 3) {
        score = 50 + clean.length;
      } else if (krNorm && krNorm.includes(clean) && clean.length >= 3) {
        score = 50 + clean.length;
      } else if (codeNorm && clean.includes(codeNorm)) {
        score = 80;
      }

      if (score === 0) return null;
      return {
        area: a,
        score: score + TYPE_PRIORITY[a.type] * 200,
      };
    })
    .filter((item): item is { area: ServiceArea; score: number } => item !== null)
    .sort((a, b) => b.score - a.score);

  let matchedArea = candidates[0]?.area;

  // Default to Centre-Ville Okap if generic "Cap-Haïtien", "Okap", "Tout Zòn", "Sant Vil"
  if (!matchedArea && (clean.includes('cap') || clean.includes('okap') || clean.includes('tout zon') || clean.includes('sant vil') || clean.includes('centre ville'))) {
    matchedArea = areas.find(a => a.code === 'HTI-N-CAP-CA-CV' || a.id === 'zone-centre-ville') || FALLBACK_ZONES[0];
  }

  if (!matchedArea) {
    return {
      isCovered: false,
      isAvailable: false,
      area: null,
      pricing: null,
      isPricingConfigured: false,
      message: `Zòn "${locationText}" pa nan lis kouvèti sèvis Delivery Lakay kounye a. Nou sèvi Okap ak depatman Nò an premye.`,
    };
  }

  // Check hierarchical availability
  const available = isAreaAvailable(matchedArea, areas);
  if (!available) {
    return {
      isCovered: true,
      isAvailable: false,
      area: matchedArea,
      pricing: null,
      isPricingConfigured: false,
      message: `Zòn "${matchedArea.name}" pa disponib pou livrezon kounye a (dezaktive oswa zòn paran li an repo).`,
    };
  }

  // Check pricing
  const { pricing } = getZoneEffectivePricing(matchedArea.id, areas, pricingMap);
  const isConfigured = pricing !== null && pricing.baseFee !== null;

  return {
    isCovered: true,
    isAvailable: true,
    area: matchedArea,
    pricing,
    isPricingConfigured: isConfigured,
    message: isConfigured
      ? `Zòn "${matchedArea.name}" disponib! Tarif baz: ${pricing.baseFee} HTG.`
      : `Zòn "${matchedArea.name}" kouvri, men tarif ofisyèl li poko fin konfigire pa administrasyon an.`,
  };
}


// ─── Package Pricing Config (admin-configurable) ─────────────────────────────

export interface PackagePricingConfig {
  service_fee_htg: number;
  per_km_rate_htg: number;
  min_delivery_fee_htg?: number;
  pricing_mode: 'zone_flat' | 'per_km' | 'zone_plus_km';
  size_surcharges: Record<string, number>;
  zone_base_fees: Record<string, number>;
  distance_overrides: Record<string, number>;
  custom_route_prices?: Record<string, number>;
  zone_route_distances?: Record<string, number>;
  zone_route_prices?: Record<string, number>;
}

export interface StreetEntry {
  name: string;
  lat: number;
  lng: number;
}

export interface ZoneStreetData {
  display: string;
  streets: StreetEntry[];
}

let cachedPricingConfig: PackagePricingConfig | null = null;
let cachedZoneStreets: Record<string, ZoneStreetData> | null = null;
let pricingConfigFetchTime = 0;
let zoneStreetsFetchTime = 0;

const DEFAULT_PRICING_CONFIG: PackagePricingConfig = {
  service_fee_htg: 50,
  per_km_rate_htg: 25,
  pricing_mode: 'zone_flat',
  size_surcharges: { SMALL: 0, MEDIUM: 75, FRAGILE: 150, LARGE: 225 },
  zone_base_fees: {
    'Sant Vil': 475,
    'Carénage / Moralès': 160,
    'Haut du Cap': 160,
    'Vertières': 160,
    'Vaudreuil': 200,
    'Petite-Anse / Cité Lescot': 220,
    'Madan Kolo': 250,
    'Bande du Nord': 300,
    'Labadie': 400,
  },
  distance_overrides: {},
};

export async function getPackagePricingConfig(): Promise<PackagePricingConfig> {
  const now = Date.now();
  if (cachedPricingConfig && now - pricingConfigFetchTime < CACHE_TTL_MS) {
    return cachedPricingConfig;
  }
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/platform_settings?key=eq.package_pricing_config&select=value`,
      { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
    );
    if (res.ok) {
      const rows = await res.json();
      if (rows.length > 0) {
        const val = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
        cachedPricingConfig = val as PackagePricingConfig;
        pricingConfigFetchTime = now;
        return cachedPricingConfig!;
      }
    }
  } catch { /* fallback below */ }
  return DEFAULT_PRICING_CONFIG;
}

export async function getPackageZoneStreets(): Promise<Record<string, ZoneStreetData>> {
  const now = Date.now();
  if (cachedZoneStreets && now - zoneStreetsFetchTime < CACHE_TTL_MS) {
    return cachedZoneStreets;
  }
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/platform_settings?key=eq.package_zone_streets&select=value`,
      { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
    );
    if (res.ok) {
      const rows = await res.json();
      if (rows.length > 0) {
        const val = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
        cachedZoneStreets = val as Record<string, ZoneStreetData>;
        zoneStreetsFetchTime = now;
        return cachedZoneStreets!;
      }
    }
  } catch { /* return empty */ }
  return {};
}

/** Haversine formula: distance in km between two lat/lng points */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
