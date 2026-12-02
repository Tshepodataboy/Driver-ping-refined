import { SA_PROVINCES } from '../constants/provinces.js';
import type { MapHazardPin } from '../components/LiveRouteMap.js';

export const METRO_SUBURBS: Record<string, string[]> = {
  johannesburg: ['sandton', 'midrand', 'bedfordview', 'randburg', 'roodepoort', 'soweto', 'allandale', 'grayston', 'gilloolys'],
  'cape town': ['century city', 'observatory', 'hospital bend', 'sable square', 'sea point', 'claremont', 'bellville'],
  durban: ['westville', 'umhlanga', 'pinetown', 'la lucia', 'spaghetti'],
};

export function toSAProvinceCode(code: string): string {
  const upper = (code || '').trim().toUpperCase();
  if (!upper || upper === 'ALL') return 'ALL';
  if (upper === 'KZN') return 'ZN';
  if (upper === 'LP') return 'L';
  return upper;
}

export function toMapProvinceCode(code: string): string {
  const upper = (code || '').trim().toUpperCase();
  if (!upper || upper === 'ALL') return 'ALL';
  if (upper === 'ZN') return 'KZN';
  if (upper === 'L') return 'LP';
  return upper;
}

export function matchesCommunityProvince(hazardProvince: string, selectedProvince: string): boolean {
  if (!selectedProvince || selectedProvince === 'ALL') return true;
  const h = (hazardProvince || '').trim().toUpperCase();
  const s = selectedProvince.trim().toUpperCase();
  if (h === s) return true;
  if ((s === 'ZN' || s === 'KZN') && (h === 'ZN' || h === 'KZN')) return true;
  if ((s === 'L' || s === 'LP') && (h === 'L' || h === 'LP')) return true;
  return false;
}

export function matchesCommunityCity(hazard: MapHazardPin, selectedCity: string): boolean {
  if (!selectedCity || selectedCity === 'ALL') return true;
  const needle = selectedCity.trim().toLowerCase();
  const haystack = `${hazard.area} ${hazard.title} ${hazard.description}`.toLowerCase();
  if (haystack.includes(needle)) return true;
  const suburbs = METRO_SUBURBS[needle];
  if (suburbs && suburbs.some((sub) => haystack.includes(sub))) return true;
  return false;
}

const SA_METRO_ALIASES: Record<string, string> = {
  'city of johannesburg': 'Johannesburg',
  'johannesburg metropolitan': 'Johannesburg',
  'city of tshwane': 'Pretoria',
  'tshwane': 'Pretoria',
  'ekurhuleni': 'Benoni',
  'city of cape town': 'Cape Town',
  'ethekwini': 'Durban',
  'nelson mandela bay': 'Gqeberha',
  'buffalo city': 'East London',
  'mangaung': 'Bloemfontein',
  'msunduzi': 'Pietermaritzburg',
  'polokwane local': 'Polokwane',
  'mbombela local': 'Mbombela',
  'emalahleni local': 'Emalahleni',
  'rustenburg local': 'Rustenburg',
  'sol plaatje': 'Kimberley',
};

export function resolveSAProvinceCode(provinceText?: string, fullText?: string): string | null {
  const combined = `${provinceText || ''} ${fullText || ''}`.toLowerCase();
  for (const prov of SA_PROVINCES) {
    if (provinceText) {
      const pt = provinceText.toLowerCase();
      if (pt.includes(prov.name.toLowerCase())) return prov.code;
      if (prov.code === 'ZN' && (pt.includes('kwazulu') || pt.includes('natal'))) return 'ZN';
      if (prov.code === 'L' && pt.includes('limpopo')) return 'L';
    }
  }
  for (const prov of SA_PROVINCES) {
    if (combined.includes(prov.name.toLowerCase())) return prov.code;
    if (prov.code === 'ZN' && (combined.includes('kwazulu') || combined.includes('kzn'))) return 'ZN';
  }
  for (const prov of SA_PROVINCES) {
    if (prov.cities.some((c) => combined.includes(c.toLowerCase()))) {
      return prov.code;
    }
  }
  return null;
}

export function normalizeDetectedCity(rawCity: string, provinceCode: string, availableOptions: string[]): string {
  const cleaned = rawCity.replace(/\s+(local|metropolitan)\s+municipality$/i, '').trim();
  const lower = cleaned.toLowerCase();
  const aliasMatch = Object.entries(SA_METRO_ALIASES).find(([key]) => lower.includes(key));
  const candidate = aliasMatch ? aliasMatch[1] : cleaned;
  const exact = availableOptions.find((opt) => opt.toLowerCase() === candidate.toLowerCase());
  if (exact) return exact;
  const partial = availableOptions.find(
    (opt) => candidate.toLowerCase().includes(opt.toLowerCase()) || opt.toLowerCase().includes(candidate.toLowerCase())
  );
  if (partial) return partial;
  const provCities = SA_PROVINCES.find((p) => p.code === provinceCode)?.cities || [];
  const provExact = provCities.find((c) => c.toLowerCase() === candidate.toLowerCase());
  return provExact || candidate;
}

export function getDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getProvinceCityOptions(provinceCode: string, hazardsList: MapHazardPin[]): string[] {
  if (!provinceCode || provinceCode === 'ALL') return [];
  const norm = toSAProvinceCode(provinceCode);
  const base = SA_PROVINCES.find((p) => p.code === norm)?.cities || [];
  const fromHazards = hazardsList
    .filter((h) => matchesCommunityProvince(h.province, norm))
    .map((h) => h.area.split(',')[0].split('/')[0].trim())
    .filter(Boolean);
  return Array.from(new Set([...base, ...fromHazards]));
}
