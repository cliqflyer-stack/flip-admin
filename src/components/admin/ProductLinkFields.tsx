import { Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { productShareUrl } from "@/lib/product-links";

interface ProductLinkFieldsProps {
  webUrl: string;
  onWebUrlChange: (value: string) => void;
  /** Set once the product is saved; the app link is built from it. */
  productId?: string | undefined;
}

/** The two links of a product: the optional third-party page and our own share link. */
export function ProductLinkFields({ webUrl, onWebUrlChange, productId }: ProductLinkFieldsProps) {
  const shareUrl = productId ? productShareUrl(productId) : null;

  const copy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("App link copied");
    } catch {
      toast.error("Could not copy. Select the link and copy it.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="prod-web-url" className="text-sm font-medium">
          Web URL (third party)
        </Label>
        <Input
          id="prod-web-url"
          type="url"
          inputMode="url"
          maxLength={2048}
          placeholder="https://store.example.com/product"
          value={webUrl}
          onChange={(event) => onWebUrlChange(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Optional. With a URL, shoppers see “Web url”. Without one, they see “Share Deal”.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="prod-app-url" className="text-sm font-medium">
          App URL
        </Label>
        {shareUrl ? (
          <div className="flex gap-2">
            <Input id="prod-app-url" readOnly value={shareUrl} className="font-mono text-xs" />
            <Button type="button" variant="outline" size="sm" onClick={copy} className="shrink-0">
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
          </div>
        ) : (
          <p id="prod-app-url" className="text-xs text-muted-foreground">
            Created automatically when the product is saved.
          </p>
        )}
      </div>
    </div>
  );
}
