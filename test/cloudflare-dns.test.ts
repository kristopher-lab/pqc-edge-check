import { describe, expect, it, vi } from "vitest";
import { listHostnamesForZone } from "../src/cloudflare-dns";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("listHostnamesForZone", () => {
  it("requires both an API token and a zone ID", async () => {
    const result = await listHostnamesForZone("", "zone-id");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("filters out non-host record types and deduplicates by hostname", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        result: [
          { id: "1", type: "A", name: "www.example.com", proxied: true },
          { id: "2", type: "AAAA", name: "www.example.com", proxied: true },
          { id: "3", type: "TXT", name: "example.com" },
          { id: "4", type: "CAA", name: "example.com" },
          { id: "5", type: "CNAME", name: "api.example.com", proxied: false },
        ],
        result_info: { page: 1, total_pages: 1 },
      })
    );

    const result = await listHostnamesForZone("token", "zone-id", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hostnames).toEqual([
      { name: "api.example.com", type: "CNAME", proxied: false },
      { name: "www.example.com", type: "A", proxied: true },
    ]);
  });

  it("paginates through every page", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [{ id: "1", type: "A", name: "a.example.com", proxied: true }],
          result_info: { page: 1, total_pages: 2 },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [{ id: "2", type: "A", name: "b.example.com", proxied: true }],
          result_info: { page: 2, total_pages: 2 },
        })
      );

    const result = await listHostnamesForZone("token", "zone-id", fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hostnames.map((h) => h.name)).toEqual(["a.example.com", "b.example.com"]);
  });

  it("surfaces a 401/403 as an invalid-token error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("unauthorized", { status: 403 }));
    const result = await listHostnamesForZone("bad-token", "zone-id", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
      expect(result.error).toMatch(/rejected the token/);
    }
  });

  it("reports network failures without throwing", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("network down"));
    const result = await listHostnamesForZone("token", "zone-id", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(502);
  });
});
