import { afterEach, describe, expect, it, vi } from "vitest";
import { isWebUrl, productShareUrl, shareDeal } from "@/lib/product-links";

describe("product links", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("accepts only http and https addresses", () => {
    expect(isWebUrl("https://shop.example.test/a")).toBe(true);
    expect(isWebUrl("http://shop.example.test")).toBe(true);
    for (const value of ["", null, undefined, "javascript:alert(1)", "https://", "shop.test"]) {
      expect(isWebUrl(value)).toBe(false);
    }
  });

  it("builds the share link from the product id", () => {
    expect(productShareUrl("prod_1")).toMatch(/\/p\/prod_1$/);
  });

  it("copies the link when there is no share menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await shareDeal("Cola", "https://api.example.test/p/1")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("https://api.example.test/p/1");
  });

  it("stays quiet when the person closes the share menu", async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error("x"), { name: "AbortError" }));
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    expect(await shareDeal("Cola", "https://api.example.test/p/1")).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });
});
