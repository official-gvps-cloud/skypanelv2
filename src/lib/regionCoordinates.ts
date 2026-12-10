/**
 * Region geographic coordinates — real [lat, lng] for Linode datacenter cities.
 */

export interface RegionCoordinate {
  lat: number;
  lng: number;
}

export const REGION_COORDINATES: Record<string, RegionCoordinate> = {
  // Americas
  "us-east": { lat: 40.7357, lng: -74.1724 }, // Newark, NJ
  "us-west": { lat: 37.5483, lng: -121.9886 }, // Fremont, CA
  "us-central": { lat: 32.7767, lng: -96.797 }, // Dallas, TX
  "us-southeast": { lat: 33.749, lng: -84.388 }, // Atlanta, GA
  "us-ord": { lat: 41.8781, lng: -87.6298 }, // Chicago, IL
  "us-lax": { lat: 34.0522, lng: -118.2437 }, // Los Angeles, CA
  "us-mia": { lat: 25.7617, lng: -80.1918 }, // Miami, FL
  "us-sea": { lat: 47.6062, lng: -122.3321 }, // Seattle, WA
  "us-iad": { lat: 38.9072, lng: -77.0369 }, // Washington, DC
  "us-iad-2": { lat: 38.9072, lng: -77.0369 },
  "us-east-1": { lat: 40.7357, lng: -74.1724 },
  "us-west-2": { lat: 45.5152, lng: -122.6784 }, // Portland / Hillsboro area
  "us-central-1": { lat: 32.7767, lng: -96.797 },
  "ca-central": { lat: 43.6532, lng: -79.3832 }, // Toronto
  "ca-east": { lat: 45.5017, lng: -73.5673 }, // Montreal
  "br-gru": { lat: -23.5505, lng: -46.6333 }, // Sao Paulo
  "sa-east-1": { lat: -23.5505, lng: -46.6333 },

  // Europe
  "eu-west": { lat: 51.5074, lng: -0.1278 }, // London
  "eu-central": { lat: 50.1109, lng: 8.6821 }, // Frankfurt
  "eu-west-1": { lat: 51.5074, lng: -0.1278 },
  "eu-central-1": { lat: 50.1109, lng: 8.6821 },
  "nl-ams": { lat: 52.3676, lng: 4.9041 }, // Amsterdam
  "nl-ams-2": { lat: 52.3676, lng: 4.9041 },
  "de-fra": { lat: 50.1109, lng: 8.6821 },
  "de-fra-2": { lat: 50.1109, lng: 8.6821 },
  "gb-lon": { lat: 51.5074, lng: -0.1278 },
  "gb-lhr": { lat: 51.47, lng: -0.4543 },
  "es-mad": { lat: 40.4168, lng: -3.7038 }, // Madrid
  "it-mil": { lat: 45.4642, lng: 9.19 }, // Milan
  "fr-par": { lat: 48.8566, lng: 2.3522 }, // Paris
  "fr-par-2": { lat: 48.8566, lng: 2.3522 },
  "se-sto": { lat: 59.3293, lng: 18.0686 }, // Stockholm
  "pl-waw": { lat: 52.2297, lng: 21.0122 }, // Warsaw

  // Asia-Pacific — Linode: ap-south = Singapore, ap-southeast = Sydney, ap-west = Mumbai
  "ap-south": { lat: 1.3521, lng: 103.8198 }, // Singapore
  "ap-northeast": { lat: 35.6762, lng: 139.6503 }, // Tokyo
  "ap-southeast": { lat: -33.8688, lng: 151.2093 }, // Sydney
  "ap-west": { lat: 19.076, lng: 72.8777 }, // Mumbai
  "ap-south-1": { lat: 1.3521, lng: 103.8198 },
  "ap-northeast-1": { lat: 35.6762, lng: 139.6503 },
  "ap-southeast-1": { lat: -33.8688, lng: 151.2093 },
  "in-maa": { lat: 13.0827, lng: 80.2707 }, // Chennai
  "in-bom": { lat: 19.076, lng: 72.8777 },
  "in-bom-2": { lat: 19.076, lng: 72.8777 },
  "jp-tyo": { lat: 35.6762, lng: 139.6503 },
  "jp-tyo-2": { lat: 35.6762, lng: 139.6503 },
  "jp-tyo-3": { lat: 35.6762, lng: 139.6503 },
  "jp-osa": { lat: 34.6937, lng: 135.5023 }, // Osaka
  "sg-sin": { lat: 1.3521, lng: 103.8198 },
  "sg-sin-2": { lat: 1.3521, lng: 103.8198 },
  "id-cgk": { lat: -6.2088, lng: 106.8456 }, // Jakarta
  "au-mel": { lat: -37.8136, lng: 144.9631 }, // Melbourne
  "au-syd": { lat: -33.8688, lng: 151.2093 },
  "au-east": { lat: -33.8688, lng: 151.2093 },
  "kr-seoul": { lat: 37.5665, lng: 126.978 },
  "hk-hkg": { lat: 22.3193, lng: 114.1694 },
  "tw-tpe": { lat: 25.033, lng: 121.5654 },
};

export function getRegionCoords(regionId: string): RegionCoordinate | undefined {
  if (!regionId) return undefined;
  return (
    REGION_COORDINATES[regionId] ||
    REGION_COORDINATES[regionId.toLowerCase()]
  );
}

export function getRegionLatLng(regionId: string): [number, number] | undefined {
  const coords = getRegionCoords(regionId);
  if (!coords) return undefined;
  return [coords.lat, coords.lng];
}

export function latLongToVector3(
  lat: number,
  lon: number,
  radius: number,
): { x: number; y: number; z: number } {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);

  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);

  return { x, y, z };
}

/** Derived from REGION_COORDINATES so the two maps cannot drift. */
export const REGION_COORDINATES_3D: Record<string, { lat: number; lon: number }> =
  Object.fromEntries(
    Object.entries(REGION_COORDINATES).map(([id, coords]) => [
      id,
      { lat: coords.lat, lon: coords.lng },
    ]),
  );

/**
 * Yaw (radians) that places a lat/lng pin on the front-center of the
 * particle globe used by RegionGlobeCanvas / HomeHeroGlobe.
 */
export function yawToFaceLatLng(lat: number, lng: number): number {
  const lngRad = (lng * Math.PI) / 180;
  return lngRad - Math.PI / 2;
}
