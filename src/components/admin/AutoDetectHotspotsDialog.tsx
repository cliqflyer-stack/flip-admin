import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  Scan,
  Sparkles,
  SquareDashedMousePointer,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  applyFlyerExtraction,
  fetchLatestExtraction,
  isExtractionRunning,
  resolveImageUrl,
  startFlyerExtraction,
  type ApiFlyer,
  type ApiProduct,
  type ExtractedItem,
  type ExtractionFlag,
  type ExtractionJob,
  type ExtractionSelection,
  formatPrice,
} from "@/lib/api-client";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flyer: ApiFlyer;
  catalogProducts: ApiProduct[];
  hasUnsavedChanges: boolean;
  onApplied: () => Promise<void>;
}

const FLAG_LABELS: Record<ExtractionFlag, string> = {
  NO_NAME: "No product name found",
  AMBIGUOUS_PRICE: "Check the price: cents may have been joined",
  MULTI_BUY: "Multi-buy offer",
  PRICE_MISMATCH: "Regular price was not above the offer",
  SEVERAL_PRICES: "More than one price nearby",
  LOW_OCR_CONFIDENCE: "Text was hard to read",
  AI_READ: "Read by AI: check the name and price",
  NO_PRICE: "No price printed: leave it empty or type one",
  MANUAL: "Drawn by hand",
};

const NEW_PRODUCT = "new";
/** Drawn boxes smaller than this (share of the flyer) are treated as stray clicks. */
const MIN_DRAWN_SIZE = 0.02;

type Box = ExtractedItem["box"];

interface Draft {
  selected: boolean;
  name: string;
  offerPrice: string;
  regularPrice: string;
  productId: string;
}

/** A product region the admin drew on the flyer; it has no extraction item yet. */
interface DrawnRegion {
  key: string;
  box: Box;
  draft: Draft;
}

const initialDraft = (item: ExtractedItem): Draft => ({
  selected: !item.needsReview && !item.applied,
  name: item.name,
  offerPrice: item.offerPrice?.toFixed(2) ?? "",
  regularPrice: item.regularPrice?.toFixed(2) ?? "",
  productId: item.matchedProductId ?? NEW_PRODUCT,
});

const emptyDraft = (): Draft => ({
  selected: true,
  name: "",
  offerPrice: "",
  regularPrice: "",
  productId: NEW_PRODUCT,
});

const isValid = (d: Draft) =>
  Boolean(d.name.trim()) &&
  (d.offerPrice === "" || Number(d.offerPrice) > 0) &&
  (d.regularPrice === "" || (d.offerPrice !== "" && Number(d.regularPrice) > 0));

const toPrice = (value: string) => (value === "" ? null : Number(value));

const boxStyle = (box: Box) => ({
  left: `${box.x * 100}%`,
  top: `${box.y * 100}%`,
  width: `${box.width * 100}%`,
  height: `${box.height * 100}%`,
});

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Unknown error");

export function AutoDetectHotspotsDialog({
  open,
  onOpenChange,
  flyer,
  catalogProducts,
  hasUnsavedChanges,
  onApplied,
}: Props) {
  const queryClient = useQueryClient();
  const queryKey = ["flyer-extraction", flyer.id];
  // Edits are keyed by job, so a new reading starts clean.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);

  const extraction = useQuery({
    queryKey,
    queryFn: () => fetchLatestExtraction(flyer.id),
    enabled: open,
    refetchInterval: (query) => (isExtractionRunning(query.state.data) ? 2000 : false),
  });
  const job: ExtractionJob | null = extraction.data ?? null;
  const running = isExtractionRunning(job);
  const outdated = Boolean(job && job.imageUrl !== flyer.flyerImageUrl);
  const items = job && !running && !outdated ? job.items : [];

  // Keys that used to be typed into this dialog are no longer used.
  useEffect(() => localStorage.removeItem("flip_ai_key"), []);

  const draftFor = (item: ExtractedItem) => drafts[`${job?.id}:${item.id}`] ?? initialDraft(item);
  const edit = (item: ExtractedItem, change: Partial<Draft>) =>
    setDrafts((prev) => {
      const key = `${job?.id}:${item.id}`;
      return { ...prev, [key]: { ...(prev[key] ?? initialDraft(item)), ...change } };
    });

  // Hand-drawn regions belong to the reading they were drawn on.
  const [drawn, setDrawn] = useState<{ jobId: string | null; regions: DrawnRegion[] }>({
    jobId: null,
    regions: [],
  });
  const regions = job && drawn.jobId === job.id && !running && !outdated ? drawn.regions : [];
  const [drawMode, setDrawMode] = useState(false);
  const [sketch, setSketch] = useState<{ start: { x: number; y: number }; box: Box } | null>(null);
  const editRegion = (key: string, change: Partial<Draft>) =>
    setDrawn((prev) => ({
      ...prev,
      regions: prev.regions.map((r) =>
        r.key === key ? { ...r, draft: { ...r.draft, ...change } } : r,
      ),
    }));
  const removeRegion = (key: string) =>
    setDrawn((prev) => ({ ...prev, regions: prev.regions.filter((r) => r.key !== key) }));

  const pointFrom = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    };
  };
  const boxBetween = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  });
  const drawHandlers = drawMode
    ? {
        onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const start = pointFrom(e);
          setSketch({ start, box: { ...start, width: 0, height: 0 } });
        },
        onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
          if (sketch) setSketch({ ...sketch, box: boxBetween(sketch.start, pointFrom(e)) });
        },
        onPointerUp: () => {
          if (!sketch || !job) return setSketch(null);
          const { box } = sketch;
          setSketch(null);
          if (box.width < MIN_DRAWN_SIZE || box.height < MIN_DRAWN_SIZE) return;
          const key = `d${Date.now().toString(36)}`;
          setDrawn((prev) => ({
            jobId: job.id,
            regions: [
              { key, box, draft: emptyDraft() },
              ...(prev.jobId === job.id ? prev.regions : []),
            ],
          }));
          setActiveId(key);
          setDrawMode(false);
          // Let the new card render before moving focus to its name field.
          requestAnimationFrame(() => document.getElementById(`name-${key}`)?.focus());
        },
        onPointerCancel: () => setSketch(null),
      }
    : {};

  const chosen = items.filter((item) => draftFor(item).selected);
  const chosenRegions = regions.filter((r) => r.draft.selected);
  const chosenCount = chosen.length + chosenRegions.length;
  const invalid =
    chosen.some((item) => !isValid(draftFor(item))) || chosenRegions.some((r) => !isValid(r.draft));

  const start = useMutation({
    mutationFn: () => startFlyerExtraction(flyer.id),
    onSuccess: (started) => queryClient.setQueryData(queryKey, started),
    onError: (err) => toast.error(`Could not read the flyer: ${messageOf(err)}`),
  });

  const apply = useMutation({
    mutationFn: async (jobId: string) => {
      const fromDraft = (d: Draft) => ({
        name: d.name.trim(),
        offerPrice: toPrice(d.offerPrice),
        regularPrice: toPrice(d.regularPrice),
        productId: d.productId === NEW_PRODUCT ? null : d.productId,
      });
      const selections: ExtractionSelection[] = [
        ...chosen.map((item) => ({
          ...fromDraft(draftFor(item)),
          itemId: item.id,
          brand: item.brand,
          description: item.description,
          category: item.category,
          unit: item.unit,
          box: item.box,
        })),
        ...chosenRegions.map((region) => ({
          ...fromDraft(region.draft),
          itemId: null,
          brand: "",
          description: "",
          category: "General",
          unit: "each",
          box: region.box,
        })),
      ];
      const result = await applyFlyerExtraction(jobId, selections, replaceExisting);
      await onApplied();
      return result;
    },
    onSuccess: async ({ applied, skipped }) => {
      // Saved regions come back as items of the reading.
      setDrawn({ jobId: null, regions: [] });
      await queryClient.invalidateQueries({ queryKey });
      const note = skipped ? `; ${skipped} skipped because that area is already mapped` : "";
      toast.success(`Saved ${applied} hotspots${note}.`);
      onOpenChange(false);
    },
    onError: (err) => toast.error(`Could not save hotspots: ${messageOf(err)}`),
  });

  const status = (() => {
    if (extraction.isLoading) return "Loading...";
    if (running) return "Reading the flyer. You can close this and come back.";
    if (extraction.isError) return `Could not load results: ${messageOf(extraction.error)}`;
    if (outdated) return "The flyer image changed. Read it again.";
    if (job?.status === "failed") return `Reading failed: ${job.errorMessage}`;
    if (!job) return "This flyer has not been read yet.";
    return items.length === 0 && regions.length === 0
      ? "No products were found. Use Draw product to mark them by hand."
      : null;
  })();
  const busy = running || start.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-5xl flex-col p-6">
        <DialogHeader className="border-b pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" aria-hidden />
              <div>
                <DialogTitle className="text-lg font-bold">Flyer Auto-Detection</DialogTitle>
                <DialogDescription className="text-xs">
                  Review the deals read from this flyer. Nothing here is saved until you add it.
                </DialogDescription>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => start.mutate()}
              disabled={busy}
              className="mr-6 h-11 gap-1.5 text-xs"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {job ? "Read again" : "Read flyer"}
            </Button>
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden py-3 md:flex-row">
          <div className="flex min-h-[300px] flex-1 flex-col overflow-hidden rounded-xl border bg-muted/20">
            <div className="flex flex-wrap items-center gap-2 border-b bg-background/80 p-2">
              <Button
                type="button"
                variant={drawMode ? "default" : "outline"}
                size="sm"
                aria-pressed={drawMode}
                onClick={() => setDrawMode((on) => !on)}
                disabled={!job || running || outdated || job.status === "failed"}
                className="h-11 gap-1.5 text-xs"
              >
                <SquareDashedMousePointer className="h-3.5 w-3.5" aria-hidden />
                {drawMode ? "Cancel drawing" : "Draw product"}
              </Button>
              <p className="text-[11px] text-muted-foreground">
                {drawMode
                  ? "Drag a box around the product photo and its text."
                  : "Missed a product? Draw a box around it and fill in its details."}
              </p>
            </div>
            <div className="flex-1 overflow-auto p-2">
              <div
                className={`relative mx-auto w-full max-w-md ${drawMode ? "cursor-crosshair touch-none" : ""}`}
                {...drawHandlers}
              >
                <img
                  src={resolveImageUrl(flyer.flyerImageUrl)}
                  alt={flyer.title}
                  draggable={false}
                  className="block w-full select-none"
                />
                {[
                  ...regions.map((r) => ({
                    id: r.key,
                    box: r.box,
                    name: r.draft.name,
                    tone: "drawn",
                  })),
                  ...items.map((item) => ({
                    id: item.id,
                    box: item.box,
                    name: draftFor(item).name,
                    tone: item.needsReview ? "review" : "ok",
                  })),
                ].map(({ id, box, name, tone }) => (
                  <button
                    type="button"
                    key={id}
                    aria-label={`Highlight ${name || "drawn product"}`}
                    onClick={() => {
                      setActiveId(id);
                      document
                        .getElementById(`extracted-${id}`)
                        ?.scrollIntoView({ block: "nearest" });
                    }}
                    style={boxStyle(box)}
                    className={`absolute rounded-sm border-2 ${drawMode ? "pointer-events-none" : ""} ${
                      activeId === id
                        ? "z-10 border-primary bg-primary/25"
                        : tone === "drawn"
                          ? "border-dashed border-sky-500 bg-sky-500/10"
                          : tone === "review"
                            ? "border-amber-500 bg-amber-500/10"
                            : "border-emerald-500 bg-emerald-500/10"
                    }`}
                  />
                ))}
                {sketch && (
                  <div
                    aria-hidden
                    style={boxStyle(sketch.box)}
                    className="pointer-events-none absolute rounded-sm border-2 border-dashed border-primary bg-primary/15"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-xl border bg-card md:w-[26rem] md:flex-none">
            <div className="flex items-center justify-between border-b bg-muted/30 p-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Deals ({items.length + regions.length})
              </h4>
              <Badge variant="outline" className="text-[10px]">
                {items.filter((i) => i.needsReview && !i.applied).length} need review
              </Badge>
              {items.length > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const selected = chosen.length < items.length;
                    items.forEach((item) => edit(item, { selected }));
                  }}
                  className="h-11 text-xs"
                >
                  {chosen.length < items.length ? "Select all" : "Select none"}
                </Button>
              )}
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-2">
              {status && (
                <div
                  role="status"
                  className="space-y-2 p-8 text-center text-xs text-muted-foreground"
                >
                  {running ? (
                    <Loader2 className="mx-auto h-8 w-8 animate-spin" />
                  ) : (
                    <Scan className="mx-auto h-8 w-8 opacity-50" />
                  )}
                  <p>{status}</p>
                </div>
              )}
              {regions.map((region) => (
                <DealCard
                  key={region.key}
                  id={region.key}
                  draft={region.draft}
                  active={activeId === region.key}
                  onFocus={() => setActiveId(region.key)}
                  onChange={(change) => editRegion(region.key, change)}
                  onRemove={() => removeRegion(region.key)}
                  flags={["MANUAL"]}
                  catalogProducts={catalogProducts}
                />
              ))}
              {items.map((item) => (
                <DealCard
                  key={item.id}
                  id={item.id}
                  draft={draftFor(item)}
                  active={activeId === item.id}
                  onFocus={() => setActiveId(item.id)}
                  onChange={(change) => edit(item, change)}
                  applied={item.applied}
                  badgeText={item.badgeText}
                  flags={item.flags}
                  catalogProducts={catalogProducts}
                />
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="flex flex-wrap items-center gap-3 border-t pt-3">
          <div className="mr-auto flex items-center gap-2">
            <Switch
              id="replace-hotspots"
              checked={replaceExisting}
              onCheckedChange={setReplaceExisting}
            />
            <Label htmlFor="replace-hotspots" className="text-xs">
              Remove this flyer's current hotspots first
            </Label>
          </div>
          {hasUnsavedChanges && (
            <p role="alert" className="text-xs text-destructive">
              Save your studio changes before adding deals.
            </p>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11 text-xs">
            Close
          </Button>
          <Button
            onClick={() => job && apply.mutate(job.id)}
            disabled={!chosenCount || invalid || hasUnsavedChanges || apply.isPending}
            className="h-11 gap-1.5 text-xs font-semibold"
          >
            {apply.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            Add {chosenCount} hotspots
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DealCardProps {
  id: string;
  draft: Draft;
  active: boolean;
  onFocus: () => void;
  onChange: (change: Partial<Draft>) => void;
  onRemove?: () => void;
  applied?: boolean;
  badgeText?: string;
  flags: ExtractionFlag[];
  catalogProducts: ApiProduct[];
}

function DealCard({
  id,
  draft: d,
  active,
  onFocus,
  onChange,
  onRemove,
  applied = false,
  badgeText = "",
  flags,
  catalogProducts,
}: DealCardProps) {
  const label = d.name.trim() || "drawn product";
  return (
    <div
      id={`extracted-${id}`}
      onFocusCapture={onFocus}
      className={`space-y-2 rounded-lg border p-2.5 text-xs ${
        active ? "border-primary bg-primary/5" : "bg-background"
      }`}
    >
      <div className="flex items-center gap-2">
        <Checkbox
          checked={d.selected}
          onCheckedChange={(v) => onChange({ selected: v === true })}
          aria-label={`Include ${label}`}
        />
        <Input
          id={`name-${id}`}
          value={d.name}
          placeholder="Product name"
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label="Product name"
          className="h-8 flex-1 text-xs font-semibold"
        />
        {applied && <Badge variant="secondary">Added</Badge>}
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label={`Remove ${label}`}
            className="h-11 w-11 shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </Button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor={`offer-${id}`} className="text-[10px]">
          Deal $
        </Label>
        <Input
          id={`offer-${id}`}
          type="number"
          min="0.01"
          step="0.01"
          placeholder="none"
          value={d.offerPrice}
          onChange={(e) => onChange({ offerPrice: e.target.value })}
          className="h-8 w-20 text-xs font-bold"
        />
        <Label htmlFor={`regular-${id}`} className="text-[10px]">
          Regular $
        </Label>
        <Input
          id={`regular-${id}`}
          type="number"
          min="0.01"
          step="0.01"
          placeholder="none"
          value={d.regularPrice}
          disabled={d.offerPrice === ""}
          onChange={(e) => onChange({ regularPrice: e.target.value })}
          className="h-8 w-20 text-xs"
        />
        {badgeText && (
          <Badge variant="outline" className="truncate text-[9px]">
            {badgeText}
          </Badge>
        )}
      </div>
      {flags.length > 0 && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">
          {flags.map((f) => FLAG_LABELS[f]).join(" · ")}
        </p>
      )}
      <Select value={d.productId} onValueChange={(productId) => onChange({ productId })}>
        <SelectTrigger className="h-8 text-[11px]" aria-label="Product to link">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NEW_PRODUCT} className="text-xs font-medium">
            + New product (photo cropped from flyer)
          </SelectItem>
          {catalogProducts.map((p) => (
            <SelectItem key={p.id} value={p.id} className="text-xs">
              {p.name} ({formatPrice(p.offerPrice)})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
