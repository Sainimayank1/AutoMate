import { MAX_DOCUMENT_FILE_BYTES } from "@automate/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BucketStorageProvider } from "./bucket-storage.provider";

const bucket = () =>
  new BucketStorageProvider("https://r2.example.test", "automate", {
    accessKeyId: "dummy-access",
    secretAccessKey: "dummy-secret",
    region: "auto",
  });

afterEach(() => vi.unstubAllGlobals());

describe("BucketStorageProvider", () => {
  it("signs the announced size into the upload URL", async () => {
    const { url } = await bucket().createUploadUrl({
      key: "users/u/k",
      contentType: "image/png",
      maxBytes: 1024,
      expiresInSeconds: 600,
    });
    expect(new URL(url).searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-length;content-type;host",
    );
  });

  it("never buffers more than a file may be, even if the object grew after confirm", async () => {
    const ranges: (string | null)[] = [];
    const respond = (total: number) =>
      vi.fn((request: Request) => {
        ranges.push(request.headers.get("range"));
        const sent = Math.min(total, MAX_DOCUMENT_FILE_BYTES + 1);
        return Promise.resolve(
          new Response(new Uint8Array(sent), {
            status: 206,
            headers: { "content-range": `bytes 0-${sent - 1}/${total}` },
          }),
        );
      });

    vi.stubGlobal("fetch", respond(2048));
    expect((await bucket().get("users/u/k")).length).toBe(2048);
    expect(ranges.at(-1)).toBe(`bytes=0-${MAX_DOCUMENT_FILE_BYTES}`);

    vi.stubGlobal("fetch", respond(50 * 1024 * 1024));
    await expect(bucket().get("users/u/k")).rejects.toThrow(/larger than any file/);
  });
});
