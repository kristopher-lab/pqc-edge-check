/**
 * DNS record discovery for a single zone, using a caller-supplied Cloudflare API token.
 *
 * This is the ONLY use of the customer's token anywhere in this app: it is read from the request
 * body, used for this one outbound call, and then discarded when the request finishes - nothing
 * about it is logged, cached, or written to any binding (there are none - see src/types.ts).
 *
 * The expected token scope is `Zone:DNS:Read` (+ `Zone:Zone:Read` so `/zones/:id` resolves to a
 * real zone) for the one target zone - least privilege, since this app only ever reads records.
 */

const API_BASE = "https://api.cloudflare.com/client/v4";

interface CfDnsRecord {
  id: string;
  type: string;
  name: string;
  proxied?: boolean;
}

interface CfListResponse<T> {
  success: boolean;
  result: T[] | null;
  result_info?: { page: number; total_pages: number };
  errors?: { message: string }[];
}

/** Record types that can plausibly front an HTTP(S) origin reachable through Cloudflare - every
 * other type (TXT, CAA, MX, NS, SRV, etc.) is excluded because it is not a connectable host. */
const HOST_RECORD_TYPES = new Set(["A", "AAAA", "CNAME"]);

export interface DnsHostname {
  name: string;
  type: string;
  proxied: boolean;
}

export type ListHostnamesResult = { ok: true; hostnames: DnsHostname[] } | { ok: false; error: string; status: 400 | 502 };

/**
 * Lists every A/AAAA/CNAME record in a zone, deduplicated by hostname (a hostname can have both
 * an A and an AAAA record; it only needs to appear once in the selection list). Paginates through
 * the full result set (Cloudflare's max is 100 records per page) rather than truncating at page 1.
 */
export async function listHostnamesForZone(
  apiToken: string,
  zoneId: string,
  fetchImpl: typeof fetch = fetch
): Promise<ListHostnamesResult> {
  if (!apiToken.trim() || !zoneId.trim()) {
    return { ok: false, error: "Account API Token and Zone ID are both required", status: 400 };
  }

  const records: CfDnsRecord[] = [];
  let page = 1;
  for (;;) {
    let res: Response;
    try {
      res = await fetchImpl(`${API_BASE}/zones/${encodeURIComponent(zoneId)}/dns_records?per_page=100&page=${page}`, {
        headers: { Authorization: `Bearer ${apiToken}` },
      });
    } catch (err) {
      return { ok: false, error: `Could not reach the Cloudflare API: ${String(err)}`, status: 502 };
    }

    if (res.status === 401 || res.status === 403) {
      return { ok: false, error: "Cloudflare rejected the token - check it is valid and scoped to this zone", status: 400 };
    }
    if (!res.ok) {
      return { ok: false, error: `Cloudflare API returned HTTP ${res.status}`, status: 502 };
    }

    let body: CfListResponse<CfDnsRecord>;
    try {
      body = await res.json();
    } catch {
      return { ok: false, error: "Cloudflare API returned an unparseable response", status: 502 };
    }
    if (!body.success) {
      return { ok: false, error: body.errors?.map((e) => e.message).join(", ") || "Cloudflare API reported failure", status: 400 };
    }

    records.push(...(body.result ?? []));
    const totalPages = body.result_info?.total_pages ?? 1;
    if (page >= totalPages) break;
    page++;
  }

  const seen = new Set<string>();
  const hostnames: DnsHostname[] = [];
  for (const record of records) {
    if (!HOST_RECORD_TYPES.has(record.type)) continue;
    if (seen.has(record.name)) continue;
    seen.add(record.name);
    hostnames.push({ name: record.name, type: record.type, proxied: Boolean(record.proxied) });
  }
  hostnames.sort((a, b) => a.name.localeCompare(b.name));

  return { ok: true, hostnames };
}
