/**
 * The two endpoints that back the single-page UI (src/ui/page.ts). Both are pure
 * request-in/response-out: neither reads from nor writes to any binding, because this Worker
 * declares none (see src/types.ts). Nothing about a request - the customer's Account API Token,
 * the zone ID, the selected hostnames, or the scan results - survives past the response.
 *
 * Deliberately no logging of request bodies here. Workers Logs (enabled in wrangler.jsonc)
 * captures route/status/duration automatically; this module never calls console.log with a
 * token, hostname list, or scan result.
 */
import { Hono } from "hono";
import { listHostnamesForZone } from "../cloudflare-dns";
import { checkManyHosts } from "../radar-pqc";
import type { HonoEnv } from "../types";

export const apiRoutes = new Hono<HonoEnv>();

interface ListHostsBody {
  apiToken?: string;
  zoneId?: string;
}

/** Step 1: the ONLY place the customer's Account API Token is used. It arrives in the request
 * body, is passed straight through to listHostnamesForZone(), and is never referenced again after
 * this handler returns. */
apiRoutes.post("/api/list-hosts", async (c) => {
  const body = await c.req.json<ListHostsBody>().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body" }, 400);

  const result = await listHostnamesForZone(body.apiToken ?? "", body.zoneId ?? "");
  if (!result.ok) return c.json({ ok: false, error: result.error }, result.status);
  return c.json({ ok: true, hostnames: result.hostnames });
});

interface VerifyBody {
  hosts?: string[];
}

const MAX_HOSTS_PER_REQUEST = 50;

/** Step 2: checks the customer-selected hostnames against Cloudflare Radar's public
 * Post-Quantum TLS support check, using this app's own Radar-scoped token
 * (c.env.RADAR_API_TOKEN) - never the Account API Token from step 1. */
apiRoutes.post("/api/verify", async (c) => {
  const body = await c.req.json<VerifyBody>().catch(() => null);
  if (!body) return c.json({ ok: false, error: "Invalid JSON body" }, 400);

  const hosts = (body.hosts ?? []).map((h) => h.trim()).filter(Boolean);
  if (hosts.length === 0) {
    return c.json({ ok: false, error: "No hosts were selected" }, 400);
  }
  if (hosts.length > MAX_HOSTS_PER_REQUEST) {
    return c.json({ ok: false, error: `Select at most ${MAX_HOSTS_PER_REQUEST} hosts per run` }, 400);
  }
  if (!c.env.RADAR_API_TOKEN) {
    return c.json({ ok: false, error: "This deployment is missing its RADAR_API_TOKEN secret" }, 500);
  }

  const results = await checkManyHosts(hosts, c.env.RADAR_API_TOKEN);
  return c.json({ ok: true, results });
});
