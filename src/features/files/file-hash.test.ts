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

  it("aborts immediately when signal is already aborted before reading 25 MiB", async () => {
    const buf = new Uint8Array(25 * 1024 * 1024);
    const controller = new AbortController();
    controller.abort();
    const start = performance.now();
    await expect(computeFileSha256(new Blob([buf]), { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("rejects with AbortError and discards digest if account/session changes during hashing", async () => {
    const controller = new AbortController();
    let activeSession = "session-a";
    let readCount = 0;
    const slowBlob = {
      arrayBuffer: async () => {
        readCount += 1;
        await new Promise(resolve => setTimeout(resolve, 10));
        activeSession = "session-b";
        controller.abort();
        return new Uint8Array([1, 2, 3]).buffer;
      },
    } as unknown as Blob;
    const start = performance.now();
    await expect(computeFileSha256(slowBlob, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(readCount).toBe(1);
    expect(activeSession).toBe("session-b");
    expect(performance.now() - start).toBeLessThan(500);
  });
});
