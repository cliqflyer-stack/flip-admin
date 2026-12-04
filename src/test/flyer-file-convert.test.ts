import { describe, expect, it } from "vitest";
import { fitStackWidth, flyerFileKind, toFlyerImage } from "@/lib/flyer-file-convert";

const file = (name: string, type: string) => new File(["x"], name, { type });

describe("flyerFileKind", () => {
  it("detects PDF and SVG by type or extension", () => {
    expect(flyerFileKind(file("a.pdf", "application/pdf"))).toBe("pdf");
    expect(flyerFileKind(file("A.PDF", ""))).toBe("pdf");
    expect(flyerFileKind(file("a.svg", "image/svg+xml"))).toBe("svg");
    expect(flyerFileKind(file("logo.SVG", ""))).toBe("svg");
    expect(flyerFileKind(file("a.png", "image/png"))).toBe("image");
  });
});

describe("fitStackWidth", () => {
  it("uses the full width when the pages fit", () => {
    expect(fitStackWidth([1.29, 1.29])).toBe(1440);
  });

  it("narrows the pages to stay under the canvas height limit", () => {
    const ratios = Array(10).fill(2.5);
    const width = fitStackWidth(ratios);
    expect(width).toBeLessThan(1440);
    expect(width * 25 + 24 * 9).toBeLessThanOrEqual(32_000);
  });

  it("never goes below the minimum width", () => {
    expect(fitStackWidth(Array(10).fill(20))).toBe(720);
  });
});

describe("toFlyerImage", () => {
  it("returns raster images unchanged", async () => {
    const png = file("a.png", "image/png");
    const result = await toFlyerImage(png);
    expect(result.file).toBe(png);
    expect(result.totalPages).toBe(1);
  });
});
