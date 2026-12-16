// Canada's municipalities (built by scripts/municipalities.mjs), fetched the
// first time an address form needs them and kept for the session.
import { useQuery } from '@tanstack/react-query';
import { matchRank, searchKey } from './match';
import municipalitiesUrl from './municipalities.json?url';

export type Place = {
    name: string;
    /** Province or territory code. */
    province: string;
    /** Région administrative in Québec, county or regional district elsewhere ('' when unnamed). */
    area: string;
    population: number;
    key: string;
};

type Municipalities = { areas: string[]; places: [name: string, province: string, area: number, population: number][] };

const fetchPlaces = async (): Promise<Place[]> => {
    const response = await fetch(municipalitiesUrl);
    if (!response.ok) throw new Error(`municipalities.json: HTTP ${response.status}`);
    const data: Municipalities = await response.json();
    return data.places.map(([name, province, area, population]) => ({
        name,
        province,
        area: data.areas[area] ?? '',
        population,
        key: searchKey(name),
    }));
};

// Kept here too: a page refresh invalidates every query, this one included.
let loaded: Promise<Place[]> | undefined;
const loadPlaces = () => {
    loaded ??= fetchPlaces().catch((error) => {
        loaded = undefined; // the next try fetches again
        throw error;
    });
    return loaded;
};

/** The municipalities for a Canadian address (`enabled`); undefined otherwise or while loading. */
export const usePlaces = (enabled: boolean) => {
    const { data } = useQuery({ queryKey: ['address', 'places'], queryFn: loadPlaces, enabled, staleTime: Infinity, gcTime: Infinity });
    return enabled ? data : undefined;
};

/** The places matching what was typed, in one province or anywhere: best matches, then bigger places, first. */
export const searchPlaces = (places: Place[], query: string, province?: string, limit = 40): Place[] => {
    const typed = searchKey(query);
    if (!typed) return [];
    const found: { place: Place; rank: number }[] = [];
    for (const place of places) {
        if (province && place.province !== province) continue;
        const rank = matchRank(place.key, typed);
        if (rank >= 0) found.push({ place, rank });
    }
    return found
        .sort((a, b) => a.rank - b.rank || b.place.population - a.place.population)
        .slice(0, limit)
        .map((entry) => entry.place);
};

/** The place this text names ("st-hyacinthe" → Saint-Hyacinthe), if only one province has it. */
export const findPlace = (places: Place[], text: string, province?: string): Place | undefined => {
    const typed = searchKey(text);
    if (!typed) return undefined;
    const found = places.filter((place) => place.key === typed && (!province || place.province === province));
    return found.length > 0 && found.every((place) => place.province === found[0].province) ? found[0] : undefined;
};
