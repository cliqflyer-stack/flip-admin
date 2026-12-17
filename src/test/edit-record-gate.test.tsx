import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EditRecordGate } from "@/components/admin/EditRecordGate";

type Item = { id: string; name: string };

// Copies its record into state on mount, as the admin edit forms do.
function Form({ item }: { item: Item }) {
  const [name, setName] = useState(item.name);
  return <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />;
}

function gate(record: Item | null, loading: boolean, onBack = () => {}, onRetry = () => {}) {
  return (
    <EditRecordGate
      record={record}
      loading={loading}
      noun="product"
      onBack={onBack}
      onRetry={onRetry}
    >
      {(item) => <Form item={item} />}
    </EditRecordGate>
  );
}

const input = () => screen.getByLabelText("Name") as HTMLInputElement;

describe("EditRecordGate", () => {
  afterEach(cleanup);

  it("fills the form when the record arrives after the page opens", () => {
    const view = render(gate(null, true));
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading product");

    view.rerender(gate({ id: "a", name: "Cola" }, false));

    expect(input().value).toBe("Cola");
  });

  it("keeps typed changes while data reloads", () => {
    const view = render(gate({ id: "a", name: "Cola" }, false));
    fireEvent.change(input(), { target: { value: "Cola Zero" } });

    view.rerender(gate({ id: "a", name: "Cola" }, true));

    expect(input().value).toBe("Cola Zero");
  });

  it("starts the form again for a different record", () => {
    const view = render(gate({ id: "a", name: "Cola" }, false));

    view.rerender(gate({ id: "b", name: "Chips" }, false));

    expect(input().value).toBe("Chips");
  });

  it("shows no form for a missing record, only Go back and Try again", () => {
    const onBack = vi.fn();
    const onRetry = vi.fn();
    render(gate(null, false, onBack, onRetry));

    expect(screen.queryByLabelText("Name")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
