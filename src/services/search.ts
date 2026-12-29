import { isValidLatLng, parseNumber } from '../utils/geodesy';

export interface PlaceResult {
  label: string;
  lat: number;
  lng: number;
  zoom: number;
}

export type ParsedQuery =
  | { type: 'coordinates'; lat: number; lng: number }
  | { type: 'short-link' }
  | { type: 'cep'; cep: string }
  | { type: 'text' };

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';

/** Entende coordenadas, links do Google Maps/Waze/OSM, GMS e CEP */
export function parseQuery(raw: string): ParsedQuery {
  const query = raw.trim();

  if (/^https?:\/\//i.test(query) || /^(www\.)?(google|maps|waze)\./i.test(query)) {
    let url = query;
    try {
      url = decodeURIComponent(query);
    } catch {
      /* link com % solto: usa o texto original */
    }
    const patterns = [
      new RegExp(`!3d${NUM}!4d${NUM}`),
      new RegExp(`[?&](?:q|query|ll|center|destination|daddr)=(?:loc:)?${NUM},\\s*\\+?${NUM}`),
      new RegExp(`@${NUM},${NUM}`),
      new RegExp(`/(?:place|search|dir)/${NUM},\\s*\\+?${NUM}`),
      new RegExp(`#map=\\d+(?:\\.\\d+)?/${NUM}/${NUM}`),
    ];
    for (const re of patterns) {
      const m = url.match(re);
      if (m && isValidLatLng(Number(m[1]), Number(m[2]))) {
        return { type: 'coordinates', lat: Number(m[1]), lng: Number(m[2]) };
      }
    }
    return { type: 'short-link' };
  }

  const cep = query.match(/^(\d{5})-?(\d{3})$/);
  if (cep) return { type: 'cep', cep: cep[1] + cep[2] };

  // 23°40'01.9"S 46°27'41.1"W (formato que o Google Maps mostra)
  const dms = [
    ...query.matchAll(
      /(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:"|”|″|'')\s*([NSLEWO])/gi
    ),
  ];
  if (dms.length === 2) {
    const value = (m: RegExpMatchArray) => {
      const abs = Number(m[1]) + Number(m[2]) / 60 + parseNumber(m[3]) / 3600;
      return /[SWO]/i.test(m[4]) ? -abs : abs;
    };
    const latFirst = /[NS]/i.test(dms[0][4]);
    const lat = value(latFirst ? dms[0] : dms[1]);
    const lng = value(latFirst ? dms[1] : dms[0]);
    if (isValidLatLng(lat, lng)) return { type: 'coordinates', lat, lng };
  }

  const dd = query.match(/^\(?\s*(-?\d{1,3}[.,]\d+)\s*[,;\s]\s*(-?\d{1,3}[.,]\d+)\s*\)?$/);
  if (dd) {
    const lat = parseNumber(dd[1]);
    const lng = parseNumber(dd[2]);
    if (isValidLatLng(lat, lng)) return { type: 'coordinates', lat, lng };
  }

  return { type: 'text' };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function zoomFor(kind: string | undefined): number {
  if (!kind) return 17;
  if (/house|building|place_of|amenity|shop/.test(kind)) return 19;
  if (/road|street|residential/.test(kind)) return 18;
  if (/suburb|neighbourhood|quarter|district|locality|village|hamlet/.test(kind)) return 15;
  if (/city|town|municipality|county/.test(kind)) return 13;
  if (/state|region/.test(kind)) return 7;
  if (/country/.test(kind)) return 4;
  return 17;
}

async function searchNominatim(text: string): Promise<PlaceResult[]> {
  const data = await getJson<
    { display_name: string; lat: string; lon: string; addresstype?: string; type?: string }[]
  >(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=pt-BR&q=${encodeURIComponent(text)}`
  );
  return data.map((d) => ({
    label: d.display_name,
    lat: Number(d.lat),
    lng: Number(d.lon),
    zoom: zoomFor(d.addresstype || d.type),
  }));
}

async function searchPhoton(text: string): Promise<PlaceResult[]> {
  const data = await getJson<{
    features: {
      properties: Record<string, string | undefined>;
      geometry: { coordinates: [number, number] };
    }[];
  }>(`https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(text)}`);
  return data.features.map(({ properties: p, geometry }) => ({
    label: [
      p.name,
      [p.street, p.housenumber].filter(Boolean).join(', '),
      p.district,
      p.city,
      p.state,
    ]
      .filter(Boolean)
      .join(' - '),
    lat: geometry.coordinates[1],
    lng: geometry.coordinates[0],
    zoom: zoomFor(p.type),
  }));
}

async function searchFree(text: string): Promise<PlaceResult[]> {
  try {
    const found = await searchNominatim(text);
    if (found.length) return found;
  } catch {
    /* tenta o segundo buscador */
  }
  return searchPhoton(text);
}

async function searchGoogle(text: string): Promise<PlaceResult[]> {
  const res = await new google.maps.Geocoder().geocode({ address: text, region: 'BR' });
  return res.results.slice(0, 5).map((r) => ({
    label: r.formatted_address,
    lat: r.geometry.location.lat(),
    lng: r.geometry.location.lng(),
    zoom: r.types.some((t) => /street_address|premise|route/.test(t)) ? 19 : 15,
  }));
}

/** Busca endereço ou CEP. Lança erro só se não houver conexão com nenhum serviço. */
export async function searchPlaces(raw: string, useGoogle: boolean): Promise<PlaceResult[]> {
  const parsed = parseQuery(raw);
  let attempts = [raw.trim()];

  if (parsed.type === 'cep') {
    const cep = await getJson<{
      erro?: boolean | string;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    }>(`https://viacep.com.br/ws/${parsed.cep}/json/`);
    if (cep.erro) return [];
    const city = `${cep.localidade}, ${cep.uf}, Brasil`;
    // Do mais específico ao mais geral: rua, bairro, cidade
    attempts = [
      cep.logradouro && `${cep.logradouro}, ${city}`,
      cep.bairro && `${cep.bairro}, ${city}`,
      city,
    ].filter((s): s is string => Boolean(s));
  }

  for (const text of attempts) {
    if (useGoogle && window.google?.maps?.Geocoder) {
      try {
        const found = await searchGoogle(text);
        if (found.length) return found;
      } catch {
        /* Geocoding API não ativada na chave: usa a busca gratuita */
      }
    }
    const found = await searchFree(text);
    if (found.length) return found;
  }
  return [];
}

/** Altitudes do modelo global Copernicus (malha de ~90 m), sem necessidade de chave */
export async function fetchFreeElevations(
  points: { lat: number; lng: number }[]
): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < points.length; i += 100) {
    const part = points.slice(i, i + 100);
    const data = await getJson<{ elevation: number[] }>(
      `https://api.open-meteo.com/v1/elevation?latitude=${part
        .map((p) => p.lat.toFixed(6))
        .join(',')}&longitude=${part.map((p) => p.lng.toFixed(6)).join(',')}`
    );
    out.push(...data.elevation);
  }
  return out;
}

/** Link oficial que abre o ponto no Google Maps (site ou aplicativo) */
export function googleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}
