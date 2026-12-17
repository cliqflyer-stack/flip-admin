import { Fragment, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

interface EditRecordGateProps<T extends { id: string }> {
  record: T | null | undefined;
  loading: boolean;
  /** What is being edited, e.g. "product". */
  noun: string;
  onBack: () => void;
  onRetry: () => void;
  children: (record: T) => ReactNode;
}

/**
 * Mounts an edit form only once its record is loaded. The forms copy the record into
 * state when they mount, so one mounted earlier (a reload of the edit page) stays blank,
 * and a blank "edit" form saves as a new record.
 */
export function EditRecordGate<T extends { id: string }>({
  record,
  loading,
  noun,
  onBack,
  onRetry,
  children,
}: EditRecordGateProps<T>) {
  // A record already on screen stays there during a reload, so typed changes are not lost.
  if (record) return <Fragment key={record.id}>{children(record)}</Fragment>;

  if (loading) {
    return (
      <div role="status" className="flex items-center justify-center gap-2 p-12 text-sm">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading {noun}...
      </div>
    );
  }

  return (
    <div role="alert" className="flex flex-col items-center gap-4 p-12 text-center text-sm">
      <p>Couldn't load this {noun}. It may have been deleted, or the connection failed.</p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onBack}>
          Go back
        </Button>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    </div>
  );
}
