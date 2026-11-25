/**
 * Client\u2192Cloudflare Post-Quantum TLS check, via Cloudflare Radar's own public API:
 * https://developers.cloudflare.com/api/resources/radar/subresources/post_quantum/subresources/tls/methods/support/
 *
 * Radar actively connects to the given host and reports what TLS 1.3 key exchange it negotiated.
 * For a hostname proxied by Cloudflare, this tests the edge-facing (visitor\u2192Cloudflare) leg -
 * it does NOT reach behind the proxy to the customer's real origin. That is a known, documented
 * scope limit (see the project's README "What this does and does not test"), not a bug here.
 *
 * Uses THIS APP'S OWN Radar-scoped token (env.RADAR_API_TOKEN), never the customer's Account API
 * Token supplied for DNS listing (src/cloudflare-dns.ts) - the two credentials are never mixed.
 */

const RADAR_ENDPOINT = "https://api.cloudflare.com/client/v4/radar/post_quantum/tls/support";

interface RadarTlsSupportResponse {
  success: boolean;
  result?: {
    host: string;
    kex: number;
    kexName: string;
    pq: boolean;
    bugs: {
      hrrFailure: boolean;
      splitClientHello: boolean;
      unknownKeyshare: boolean;
    };
  };
  errors?: { message: string }[];
}

export interface HostPqcResult {
  host: string;
  ok: boolean;
  /** Whether the negotiated key exchange was post-quantum (X25519MLKEM768). Undefined when `ok`
   * is false - there was nothing to negotiate. */
  pq?: boolean;
  kexName?: string;
  bugs?: { hrrFailure: boolean; splitClientHello: boolean; unknownKeyshare: boolean };
  error?: string;
}

/** Checks a single host. Never throws - network/API failures are reported as `{ ok: false,
 * error }` on the per-host result so one bad host does not fail the whole batch. */
export async function checkHostPqcSupport(host: string, radarApiToken: string, fetchImpl: typeof fetch = fetch): Promise<HostPqcResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${RADAR_ENDPOINT}?host=${encodeURIComponent(host)}`, {
      headers: { Authorization: `Bearer ${radarApiToken}` },
    });
  } catch (err) {
    return { host, ok: false, error: `Could not reach the Radar API: ${String(err)}` };
  }

  if (!res.ok) {
    return { host, ok: false, error: `Radar API returned HTTP ${res.status}` };
  }

  let body: RadarTlsSupportResponse;
  try {
    body = await res.json();
  } catch {
    return { host, ok: false, error: "Radar API returned an unparseable response" };
  }

  if (!body.success || !body.result) {
    return { host, ok: false, error: body.errors?.map((e) => e.message).join(", ") || "Radar API reported failure" };
  }

  return {
    host,
    ok: true,
    pq: body.result.pq,
    kexName: body.result.kexName,
    bugs: body.result.bugs,
  };
}

/** Checks every host concurrently (bounded - see MAX_CONCURRENCY) and returns one result per
 * host, same order as the input. A failure on one host never prevents the others from
 * completing, since checkHostPqcSupport() itself never throws. */
const MAX_CONCURRENCY = 5;

export async function checkManyHosts(hosts: string[], radarApiToken: string, fetchImpl: typeof fetch = fetch): Promise<HostPqcResult[]> {
  const results: HostPqcResult[] = new Array(hosts.length);
  let next = 0;

  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= hosts.length) return;
      results[i] = await checkHostPqcSupport(hosts[i], radarApiToken, fetchImpl);
    }
  }

  const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, hosts.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
