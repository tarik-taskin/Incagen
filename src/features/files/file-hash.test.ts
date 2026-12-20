import { describe, expect, it } from "vitest";
import { computeFileSha256 } from "./file-hash";

describe("computeFileSha256", () => {
  it("distinguishes same-name, same-size CSVs with different bytes (A,100 vs A,900)", async () => {
    const fileA = new File(["A,100\n"], "ikinci.csv", { type: "text/csv" });
    const fileB = new File(["A,900\n"], "ikinci.csv", { type: "text/csv" });
    expect(fileA.size).toBe(fileB.size);
    const hashA = await computeFileSha256(fileA);
    const hashB = await computeFileSha256(fileB);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
    expect(hashB).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA).not.toBe(hashB);
  });

  it("hashes a 25 MiB buffer cleanly and records latency well within interactive bounds", async () => {
    const buf = new Uint8Array(25 * 1024 * 1024);
    buf[0] = 42;
    buf[buf.length - 1] = 99;
    const start = performance.now();
    const hash = await computeFileSha256(new Blob([buf]));
    const elapsedMs = performance.now() - start;
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(elapsedMs).toBeLessThan(5000);
  });
});
