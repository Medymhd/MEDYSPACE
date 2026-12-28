/**
 * Discovery catalogue: supported trade categories + a small Kenya area
 * gazetteer with bounding centres. Unknown towns can be geocoded at runtime
 * via Nominatim (provider waterfall), but these ship offline and fast.
 */
export interface DiscoveryCategoryDef {
  key: string;
  label: string;
  group: string;
  googleType: string;
  /** Safe allowlisted Overpass fragments such as '["amenity"="dentist"]'. */
  overpass: string[];
  keywords: string[];
}

export const DISCOVERY_CATEGORIES: Record<string, DiscoveryCategoryDef> = {
  dental: {
    key: "dental",
    label: "Dental clinics",
    group: "dental",
    googleType: "dentist",
    overpass: ['["amenity"="dentist"]', '["healthcare"="dentist"]'],
    keywords: ["dental", "dentist", "orthodont"],
  },
  healthcare: {
    key: "healthcare",
    label: "Clinics & healthcare",
    group: "healthcare",
    googleType: "doctor",
    overpass: ['["amenity"="clinic"]', '["amenity"="doctors"]', '["amenity"="hospital"]', '["healthcare"="clinic"]', '["healthcare"="physiotherapist"]'],
    keywords: ["clinic", "medical", "doctor", "hospital", "health", "physio"],
  },
  pharmacy: {
    key: "pharmacy",
    label: "Pharmacies",
    group: "pharmacy",
    googleType: "pharmacy",
    overpass: ['["amenity"="pharmacy"]', '["healthcare"="pharmacy"]'],
    keywords: ["pharmacy", "chemist"],
  },
  salon: {
    key: "salon",
    label: "Salons, spas & barbers",
    group: "salon",
    googleType: "beauty_salon",
    overpass: ['["shop"="beauty"]', '["shop"="hairdresser"]', '["leisure"="spa"]', '["shop"="massage"]'],
    keywords: ["salon", "spa", "barber", "beauty", "wellness"],
  },
  restaurant: {
    key: "restaurant",
    label: "Restaurants & cafés",
    group: "restaurant",
    googleType: "restaurant",
    overpass: ['["amenity"="restaurant"]', '["amenity"="cafe"]'],
    keywords: ["restaurant", "cafe", "coffee", "food"],
  },
  hospitality: {
    key: "hospitality",
    label: "Hotels & lodges",
    group: "restaurant",
    googleType: "lodging",
    overpass: ['["tourism"="hotel"]', '["tourism"="guest_house"]', '["tourism"="lodge"]', '["tourism"="hostel"]'],
    keywords: ["hotel", "lodge", "guest house", "hospitality", "accommodation"],
  },
  property: {
    key: "property",
    label: "Property & real estate",
    group: "property",
    googleType: "real_estate_agency",
    overpass: ['["office"="estate_agent"]', '["office"="property_management"]'],
    keywords: ["property", "real estate", "landlord", "apartments"],
  },
  professional: {
    key: "professional",
    label: "Professional services",
    group: "professional",
    googleType: "lawyer",
    overpass: ['["office"="lawyer"]', '["office"="accountant"]', '["office"="insurance"]', '["office"="consulting"]', '["office"="financial"]', '["office"="company"]'],
    keywords: ["law", "legal", "account", "consult", "professional", "financial", "insurance"],
  },
  hardware: {
    key: "hardware",
    label: "Hardware, furniture & interiors",
    group: "hardware",
    googleType: "furniture_store",
    overpass: ['["shop"="hardware"]', '["shop"="doityourself"]', '["shop"="furniture"]', '["office"="architect"]'],
    keywords: ["hardware", "furniture", "interior", "architecture", "construction"],
  },
  education: {
    key: "education",
    label: "Schools & training",
    group: "education",
    googleType: "school",
    overpass: ['["amenity"="school"]', '["amenity"="college"]', '["amenity"="university"]', '["amenity"="language_school"]'],
    keywords: ["school", "college", "training", "academy", "education"],
  },
  automotive: {
    key: "automotive",
    label: "Automotive & garages",
    group: "automotive",
    googleType: "car_repair",
    overpass: ['["shop"="car_repair"]', '["shop"="car"]', '["amenity"="fuel"]'],
    keywords: ["garage", "automotive", "car", "autogas", "auto", "workshop"],
  },
};

export function matchDiscoveryCategory(raw: string): DiscoveryCategoryDef | null {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value) return null;
  if (DISCOVERY_CATEGORIES[value]) return DISCOVERY_CATEGORIES[value]!;
  for (const def of Object.values(DISCOVERY_CATEGORIES)) {
    if (def.key === value || def.label.toLowerCase().includes(value)) return def;
  }
  for (const def of Object.values(DISCOVERY_CATEGORIES)) {
    if (def.keywords.some((keyword) => value.includes(keyword) || keyword.includes(value))) return def;
  }
  return null;
}

export function discoveryCategoryList(): Array<{ key: string; label: string; group: string }> {
  return Object.values(DISCOVERY_CATEGORIES).map((def) => ({ key: def.key, label: def.label, group: def.group }));
}

export interface AreaGazetteerEntry {
  label: string;
  lat: number;
  lng: number;
  radiusKm: number;
  country: string;
}

export const AREA_GAZETTEER: Record<string, AreaGazetteerEntry> = {
  nairobi: { label: "Nairobi", lat: -1.286389, lng: 36.817223, radiusKm: 22, country: "KE" },
  "nairobi cbd": { label: "Nairobi CBD", lat: -1.2841, lng: 36.8219, radiusKm: 4, country: "KE" },
  westlands: { label: "Westlands", lat: -1.2673, lng: 36.8065, radiusKm: 4.5, country: "KE" },
  kilimani: { label: "Kilimani", lat: -1.2909, lng: 36.7820, radiusKm: 4, country: "KE" },
  kileleshwa: { label: "Kileleshwa", lat: -1.2801, lng: 36.7746, radiusKm: 3.5, country: "KE" },
  lavington: { label: "Lavington", lat: -1.2760, lng: 36.7670, radiusKm: 3.5, country: "KE" },
  gigiri: { label: "Gigiri", lat: -1.2300, lng: 36.8040, radiusKm: 4, country: "KE" },
  karen: { label: "Karen", lat: -1.3260, lng: 36.7050, radiusKm: 6, country: "KE" },
  parklands: { label: "Parklands", lat: -1.2600, lng: 36.8260, radiusKm: 4, country: "KE" },
  riverside: { label: "Riverside", lat: -1.2860, lng: 36.7950, radiusKm: 3, country: "KE" },
  "upper hill": { label: "Upper Hill", lat: -1.2980, lng: 36.8160, radiusKm: 3.5, country: "KE" },
  ruaka: { label: "Ruaka", lat: -1.2110, lng: 36.7900, radiusKm: 4, country: "KE" },
  ruiru: { label: "Ruiru", lat: -1.1460, lng: 36.9630, radiusKm: 8, country: "KE" },
  thika: { label: "Thika", lat: -1.0333, lng: 37.0693, radiusKm: 10, country: "KE" },
  kiambu: { label: "Kiambu", lat: -1.1714, lng: 36.8356, radiusKm: 8, country: "KE" },
  kitengela: { label: "Kitengela", lat: -1.4770, lng: 36.9530, radiusKm: 8, country: "KE" },
  syokimau: { label: "Syokimau", lat: -1.3640, lng: 36.9430, radiusKm: 6, country: "KE" },
  mlolongo: { label: "Mlolongo", lat: -1.4020, lng: 36.9380, radiusKm: 6, country: "KE" },
  mombasa: { label: "Mombasa", lat: -4.0435, lng: 39.6682, radiusKm: 18, country: "KE" },
  nyali: { label: "Nyali", lat: -4.0250, lng: 39.7040, radiusKm: 6, country: "KE" },
  kisumu: { label: "Kisumu", lat: -0.0917, lng: 34.7680, radiusKm: 15, country: "KE" },
  nakuru: { label: "Nakuru", lat: -0.3031, lng: 36.0800, radiusKm: 15, country: "KE" },
  eldoret: { label: "Eldoret", lat: 0.5143, lng: 35.2698, radiusKm: 15, country: "KE" },
  nyeri: { label: "Nyeri", lat: -0.4201, lng: 36.9476, radiusKm: 10, country: "KE" },
  meru: { label: "Meru", lat: 0.0463, lng: 37.6559, radiusKm: 10, country: "KE" },
  machakos: { label: "Machakos", lat: -1.5177, lng: 37.2634, radiusKm: 10, country: "KE" },
};

export function discoveryAreaList(): string[] {
  return Object.keys(AREA_GAZETTEER).sort();
}
