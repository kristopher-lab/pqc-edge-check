/**
 * Worker environment bindings/secrets - deliberately the smallest possible Env. There is no
 * KV/D1/R2/Durable Object binding here on purpose (see wrangler.jsonc's top comment and
 * README.md's "Zero data retention" section): this app never has anywhere to persist a customer's
 * API token or scan results even by accident.
 */
export interface Env {
  /**
   * Cloudflare's own API token, used only to call the Radar "Post-Quantum TLS support" endpoint
   * (src/radar-pqc.ts). Requires the `User Details Read` (or `User Details Write`) permission per
   * https://developers.cloudflare.com/api/resources/radar/subresources/post_quantum/subresources/tls/methods/support/ -
   * an unusual permission name for a Radar endpoint, but that is what Cloudflare's API documents.
   *
   * This is NOT the customer's Account API Token - that one is supplied per-request in the
   * browser form (see src/ui/page.ts) and is used only for the single DNS-listing call
   * (src/cloudflare-dns.ts), never persisted, never forwarded to Radar.
   */
  RADAR_API_TOKEN: string;
}

/** Hono's generic app-type parameter, kept in one place so every route module imports the same
 * shape rather than re-deriving `{ Bindings: Env }` locally. */
export interface HonoEnv {
  Bindings: Env;
}
