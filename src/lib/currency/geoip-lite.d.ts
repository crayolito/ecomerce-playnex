declare module "geoip-lite" {
  export type GeoIpLookupResult = {
    range?: [number, number];
    country?: string;
    region?: string;
    eu?: string;
    timezone?: string;
    city?: string;
    ll?: [number, number];
    metro?: number;
    area?: number;
  };

  const geoip: {
    lookup(ip: string): GeoIpLookupResult | null;
  };

  export default geoip;
}
