import { API_BASE } from "./api-client";

/** Only web addresses are stored or opened (the API rejects everything else too). */
export function isWebUrl(value: string | null | undefined): value is string {
  if (!value || !/^https?:\/\//i.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

/** The link "Share Deal" sends: a web page that opens the app on this product when installed. */
export function productShareUrl(productId: string): string {
  return `${API_BASE.replace(/\/+$/, "")}/p/${encodeURIComponent(productId)}`;
}

export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

/** Uses the device's share menu, or copies the link where the browser has none. */
export async function shareDeal(title: string, url: string): Promise<ShareOutcome> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return "cancelled";
      // Some browsers expose share() and then refuse; fall through to copying.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
