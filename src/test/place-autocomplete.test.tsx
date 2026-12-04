import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-client", () => ({
  searchPlaces: vi.fn(),
  fetchPlaceDetails: vi.fn(),
}));

import { PlaceAutocomplete } from "@/components/admin/PlaceAutocomplete";
import { fetchPlaceDetails, searchPlaces } from "@/lib/api-client";

const suggestion = {
  placeId: "ChIJpTvG15DL1IkRd8S0KlBVNTI",
  primaryText: "CF Markville",
  secondaryText: "Highway 7, Markham, ON",
  description: "CF Markville, Highway 7, Markham, ON, Canada",
};
const details = {
  placeId: suggestion.placeId,
  name: "CF Markville",
  formattedAddress: "5000 Hwy 7, Markham, ON L3R 4M9, Canada",
  latitude: 43.869312,
  longitude: -79.287612,
  address: "5000 Highway 7",
  city: "Markham",
  province: "ON",
  postalCode: "L3R 4M9",
  country: "CA",
};

function renderSearch(onSelect = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlaceAutocomplete near={{ lat: 43.85, lng: -79.33 }} onSelect={onSelect} />
    </QueryClientProvider>,
  );
  return { onSelect, input: screen.getByRole("combobox", { name: "Search store location" }) };
}

describe("PlaceAutocomplete", () => {
  beforeEach(() => {
    vi.mocked(searchPlaces).mockReset();
    vi.mocked(fetchPlaceDetails).mockReset();
  });

  it("shows suggestions and hands the selected place's coordinates to onSelect", async () => {
    vi.mocked(searchPlaces).mockResolvedValue([suggestion]);
    vi.mocked(fetchPlaceDetails).mockResolvedValue(details);
    const { input, onSelect } = renderSearch();

    fireEvent.change(input, { target: { value: "markville" } });
    const option = await screen.findByRole("option", { name: /CF Markville/ });
    expect(searchPlaces).toHaveBeenCalledWith(
      "markville",
      expect.any(String),
      { lat: 43.85, lng: -79.33 },
      expect.anything(),
    );

    fireEvent.click(option);
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(details));
    const token = vi.mocked(searchPlaces).mock.calls[0]![1];
    expect(fetchPlaceDetails).toHaveBeenCalledWith(suggestion.placeId, token);
    expect(input).toHaveValue(suggestion.description);
  });

  it("does not search until at least three characters are typed", async () => {
    const { input } = renderSearch();
    fireEvent.change(input, { target: { value: "ma" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(searchPlaces).not.toHaveBeenCalled();
  });

  it("selects with the keyboard and does not submit the surrounding form", async () => {
    vi.mocked(searchPlaces).mockResolvedValue([suggestion]);
    vi.mocked(fetchPlaceDetails).mockResolvedValue(details);
    const { input, onSelect } = renderSearch();

    fireEvent.change(input, { target: { value: "markville" } });
    await screen.findByRole("option", { name: /CF Markville/ });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const enter = fireEvent.keyDown(input, { key: "Enter" });
    expect(enter).toBe(false); // default prevented
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(details));
  });

  it("shows the server error when search fails", async () => {
    vi.mocked(searchPlaces).mockRejectedValue(
      new Error("Place search is not configured on the server."),
    );
    const { input } = renderSearch();
    fireEvent.change(input, { target: { value: "markville" } });
    // The component retries once before showing an error.
    expect(await screen.findByRole("status", {}, { timeout: 4000 })).toHaveTextContent(
      "not configured",
    );
  });

  it("shows an empty state when nothing matches", async () => {
    vi.mocked(searchPlaces).mockResolvedValue([]);
    const { input } = renderSearch();
    fireEvent.change(input, { target: { value: "zzzzzz" } });
    expect(await screen.findByRole("status")).toHaveTextContent("No matching places");
  });
});
