import { canvasToFile, loadImageElement } from "./flyer-sizing";

/**
 * Turns PDF and SVG flyers into a JPEG in the browser, so the preview, crop, auto-fit and
 * hotspot tools work on them like any other image. The API only stores raster images.
 * A multi-page PDF becomes one long scrolling flyer, its pages stacked top to bottom.
 */

export const FLYER_FILE_ACCEPT =
  "image/jpeg,image/png,image/webp,image/svg+xml,application/pdf,.svg,.pdf";

/** Pages beyond this are left out; the admin is told so. */
export const MAX_PDF_PAGES = 10;

/** Output width: matches the mobile flyer width with room for OCR. */
const TARGET_WIDTH = 1440;
const MIN_WIDTH = 720;
/** Keeps the stacked canvas under browser canvas size limits. */
const MAX_CANVAS_HEIGHT = 32_000;
const PAGE_GAP = 24;

export type FlyerFileKind = "pdf" | "svg" | "image";

export function flyerFileKind(file: File): FlyerFileKind {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (file.type === "image/svg+xml" || name.endsWith(".svg")) return "svg";
  return "image";
}

export interface ConvertedFlyer {
  file: File;
  /** Pages in the PDF, before the MAX_PDF_PAGES cap. 1 for SVG. */
  totalPages: number;
  renderedPages: number;
}

const baseName = (file: File) => file.name.replace(/\.[^/.]+$/, "") || "flyer";

function whiteCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser cannot draw the flyer");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return [canvas, ctx];
}

/** Width that keeps the stacked pages within the canvas height limit. */
export function fitStackWidth(pageRatios: number[], gap = PAGE_GAP): number {
  const ratioSum = pageRatios.reduce((sum, r) => sum + r, 0);
  const gaps = gap * Math.max(0, pageRatios.length - 1);
  if (ratioSum <= 0) return TARGET_WIDTH;
  const widthForHeight = Math.floor((MAX_CANVAS_HEIGHT - gaps) / ratioSum);
  return Math.max(MIN_WIDTH, Math.min(TARGET_WIDTH, widthForHeight));
}

async function convertPdf(file: File): Promise<ConvertedFlyer> {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerSrc } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const totalPages = doc.numPages;
    const count = Math.min(totalPages, MAX_PDF_PAGES);
    const pages = [];
    for (let i = 1; i <= count; i++) pages.push(await doc.getPage(i));

    const ratios = pages.map((p) => {
      const v = p.getViewport({ scale: 1 });
      return v.height / v.width;
    });
    const width = fitStackWidth(ratios);
    const rendered = pages.map((page) => ({
      page,
      viewport: page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width }),
    }));
    const height =
      rendered.reduce((sum, { viewport }) => sum + Math.ceil(viewport.height), 0) +
      PAGE_GAP * (count - 1);
    if (height > MAX_CANVAS_HEIGHT) {
      throw new Error("The PDF pages are too tall to combine. Split the PDF and try again.");
    }

    const [canvas, ctx] = whiteCanvas(width, height);
    let top = 0;
    for (const { page, viewport } of rendered) {
      const [pageCanvas] = whiteCanvas(viewport.width, viewport.height);
      await page.render({ canvas: pageCanvas, viewport }).promise;
      ctx.drawImage(pageCanvas, 0, top);
      top += Math.ceil(viewport.height) + PAGE_GAP;
      page.cleanup();
    }

    const out = await canvasToFile(canvas, `${baseName(file)}.jpg`, 0.92);
    return { file: out, totalPages, renderedPages: count };
  } finally {
    await task.destroy();
  }
}

async function convertSvg(file: File): Promise<ConvertedFlyer> {
  const img = await loadImageElement(file);
  try {
    if (!img.naturalWidth || !img.naturalHeight) {
      throw new Error("The SVG has no width or height. Add them and try again.");
    }
    const width = Math.min(Math.max(img.naturalWidth, 1080), 2160);
    const height = Math.round((img.naturalHeight / img.naturalWidth) * width);
    if (height > MAX_CANVAS_HEIGHT) throw new Error("The SVG is too tall to convert.");
    const [canvas, ctx] = whiteCanvas(width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const out = await canvasToFile(canvas, `${baseName(file)}.jpg`, 0.92);
    return { file: out, totalPages: 1, renderedPages: 1 };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

/** Converts a PDF or SVG flyer to a JPEG file. Other files are returned unchanged. */
export async function toFlyerImage(file: File): Promise<ConvertedFlyer> {
  switch (flyerFileKind(file)) {
    case "pdf":
      return convertPdf(file);
    case "svg":
      return convertSvg(file);
    default:
      return { file, totalPages: 1, renderedPages: 1 };
  }
}
