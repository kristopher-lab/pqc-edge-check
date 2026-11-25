import { describe, expect, it, vi } from "vitest";
import { checkHostPqcSupport, checkManyHosts } from "../src/radar-pqc";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("checkHostPqcSupport", () => {
  it("reports a successful PQ-capable result", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        result: {
          host: "example.com",
          kex: 1234,
          kexName: "X25519MLKEM768",
          pq: true,
          bugs: { hrrFailure: false, splitClientHello: false, unknownKeyshare: false },
        },
      })
    );

    const result = await checkHostPqcSupport("example.com", "radar-token", fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({
      host: "example.com",
      ok: true,
      pq: true,
      kexName: "X25519MLKEM768",
      bugs: { hrrFailure: false, splitClientHello: false, unknownKeyshare: false },
    });

    const calledUrl = String(fetchImpl.mock.calls[0][0]);
    expect(calledUrl).toContain("radar/post_quantum/tls/support");
    expect(calledUrl).toContain("host=example.com");
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe("Bearer radar-token");
  });

  it("never throws on a network failure", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("boom"));
    const result = await checkHostPqcSupport("example.com", "radar-token", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Could not reach the Radar API/);
  });

  it("surfaces a non-200 response as an error result, not a throw", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("nope", { status: 500 }));
    const result = await checkHostPqcSupport("example.com", "radar-token", fetchImpl as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/HTTP 500/);
  });
});

describe("checkManyHosts", () => {
  it("returns one result per host, in the same order, even when some fail", async () => {
    const fetchImpl = vi.fn().mockImplementation((url: string) => {
      if (url.includes("bad.example.com")) return Promise.resolve(new Response("err", { status: 500 }));
      return Promise.resolve(
        jsonResponse({
          success: true,
          result: { host: "x", kex: 1, kexName: "X25519", pq: false, bugs: { hrrFailure: false, splitClientHello: false, unknownKeyshare: false } },
        })
      );
    });

    const hosts = ["a.example.com", "bad.example.com", "c.example.com"];
    const results = await checkManyHosts(hosts, "radar-token", fetchImpl as unknown as typeof fetch);

    expect(results.map((r) => r.host)).toEqual(hosts);
    expect(results[0].ok).toBe(true);
    expect(results[1].ok).toBe(false);
    expect(results[2].ok).toBe(true);
  });
});
