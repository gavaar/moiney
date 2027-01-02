// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { ConfirmModalProvider } from "@ui/ConfirmModal";
import type { PipeModel } from "@features/pipes/data/pipes";
import { OptionsButton } from "./OptionsButton";

const id = (value: string) => value as PipeModel["id"];
const root: PipeModel = { id: id("root"), name: "Main", icon: "wallet", capacity: 10000, priority: 1, fed: 15000, spent: 0 };
const trip: PipeModel = {
  ...root,
  id: id("trip"),
  parentId: root.id,
  fundingMode: "manual",
  name: "Trip",
  fed: 8000,
};
const other = { ...root, name: "Other tree", id: id("other") };
let allPipes: PipeModel[];
const allocate = vi.fn();
const distribute = vi.fn();
const invalidateHistory = vi.fn();
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("@features/pipes/components/EditPipeModal", () => ({ EditPipeModal: () => null }));
vi.mock("@features/pipes/context/PipeCatalogContext", () => ({ usePipeCatalog: () => ({ allPipes }) }));
vi.mock("@features/pipes/context/PipeSelectionContext", () => ({ usePipeSelection: () => ({ selectedPipePath: [] }) }));
vi.mock("@features/transactions/cache/EventHistoryCacheContext", () => ({ useEventHistoryCache: () => ({ invalidateHistory }) }));
vi.mock("@features/pipes/InnerPipesScreen/components/DeletePipeConfirmation", () => ({ DeletePipeConfirmation: () => null }));
vi.mock("@features/pipes/InnerPipesScreen/components/AddPipeModal", () => ({ AddPipeModal: () => null }));
vi.mock("@convex/_generated/api", () => ({ api: { pipes: { allocateFunding: "allocate", distributeFunding: "distribute" } } }));
vi.mock("convex/react", () => ({ useMutation: (name: string) => name === "allocate" ? allocate : distribute }));
vi.mock("@ui/Icon", () => ({ Icon: () => null, safeIconName: (name: string) => name }));
vi.mock("react-native", async importOriginal => {
  const native = await importOriginal<typeof import("react-native")>();
  return { ...native, Modal: (props: ComponentProps<typeof native.Modal>) => <native.Modal {...props} animationType="none" /> };
});

function button(name: string) { return screen.getByRole("button", { name }); }
function click(name: string) { fireEvent.click(button(name)); }
function acknowledge() { fireEvent.click(screen.getByRole("checkbox", { name: "I understand" })); }
function fill(name: string, value: string) { fireEvent.change(screen.getByLabelText(name), { target: { value } }); }
function menu(pipe: PipeModel) { return <ConfirmModalProvider><OptionsButton pipeId={pipe.id} hasChildren={allPipes.some(child => child.parentId === pipe.id)} /></ConfirmModalProvider>; }
function open(pipe: PipeModel) {
  const view = render(menu(pipe));
  click("Pipe options");
  click("Allocate funding");
  return view;
}

beforeEach(() => {
  allPipes = [root, trip, other];
  distribute.mockReset().mockResolvedValue(null);
  allocate.mockReset().mockResolvedValue(null);
  invalidateHistory.mockReset().mockResolvedValue(undefined);
});

it("opens from an inner pipe with its owner selected, previews own and total funding and refreshes History", async () => {
  open(trip);
  expect(button("From").textContent).toContain("Main");
  expect(button("To").textContent).toContain("Trip");
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  for (const invalid of ["0", "1.234", "1000000000.01"]) {
    fill("Amount", invalid);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  }
  fill("Amount", "12,34");
  expect(screen.getByText(/70.00 → 57.66.*150.00/)).toBeTruthy();
  expect(screen.getByText(/80.00 → 92.34/)).toBeTruthy();
  expect(screen.getByText(/funding only/i)).toBeTruthy();
  acknowledge();
  fill("Description", "  Summer  ");
  click("Allocate");
  await waitFor(() => expect(screen.queryByLabelText("Amount")).toBeNull());
  expect(allocate).toHaveBeenCalledWith({ from: root.id, to: trip.id, amountCents: 1234, expectedCapacityMovedCents: 0, description: "Summer" });
  expect(invalidateHistory).toHaveBeenCalledOnce();
});

it("lets roots choose either endpoint in their own tree and reverse direction", async () => {
  const leaf = { ...trip, id: id("leaf"), parentId: trip.id, name: "Flights", fed: 5000 };
  allPipes.push(leaf);
  open(root);
  click("To");
  expect(screen.queryByText("Other tree")).toBeNull();
  click("Flights");
  click("From");
  click("Trip");
  click("Swap pipes");
  expect(button("From").textContent).toContain("Flights");
  expect(button("To").textContent).toContain("Trip");
  fill("Amount", "1");
  acknowledge();
  click("Allocate");
  await waitFor(() => expect(allocate).toHaveBeenCalledWith({ from: leaf.id, to: trip.id, amountCents: 100, expectedCapacityMovedCents: 0 }));
});

it("starts automatic pipes without a source, swaps the empty side and confirms the capacity preview", async () => {
  const full = { ...trip, fundingMode: "automatic" as const, fed: 10000 };
  const sibling = { ...trip, fundingMode: "automatic" as const, id: id("food"), name: "Food" };
  allPipes = [{ ...root, fed: 18000, capacity: 20000 }, full, sibling];
  open(full);
  expect(button("From").textContent).toContain("Choose a source");
  expect(button("To").textContent).toContain("Trip");
  click("Swap pipes");
  expect(button("From").textContent).toContain("Trip");
  expect(button("To").textContent).toContain("Choose a destination");
  click("To");
  click("Food");
  fill("Amount", "50");
  expect(screen.getByText(/Target 100.00 → 70.00/)).toBeTruthy();
  expect(screen.getByText(/Target 100.00 → 130.00/)).toBeTruthy();
  expect(screen.getByText(/move 30.00 of capacity/)).toBeTruthy();
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  acknowledge();
  click("Allocate");
  await waitFor(() => expect(allocate).toHaveBeenCalledWith({
    from: full.id, to: sibling.id, amountCents: 5000, expectedCapacityMovedCents: 3000,
  }));
});

it("explains fully reversed funding without offering confirmation", () => {
  allPipes = [root, { ...trip, fundingMode: "automatic", fed: 10000 }];
  open(root);
  click("To");
  click("Trip");
  fill("Amount", "10");
  expect(screen.getByText(/All balances will stay the same/)).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  expect(allocate).not.toHaveBeenCalled();
});

it("requires a single acknowledgement for all current warnings and resets it when the live outcome changes", async () => {
  allPipes = [{ ...root, fed: 9000 }, { ...trip, fundingMode: "automatic" }];
  const view = open(trip);
  click("From");
  click("Main");
  const check = () => screen.getByRole("checkbox", { name: "I understand" });
  fill("Amount", "40");
  expect(screen.getByText(/10.00 available/)).toBeTruthy();
  expect(screen.getByText(/funding target/)).toBeTruthy();
  expect(screen.getByText(/Automatic funding.*30.00/)).toBeTruthy();
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(check());
  fill("Description", "Travel");
  expect(check().getAttribute("aria-checked")).toBe("true");
  fill("Amount", "45");
  expect(check().getAttribute("aria-checked")).toBe("false");
  fireEvent.click(check());
  allPipes = [{ ...root, fed: 9500 }, allPipes[1]];
  view.rerender(menu(trip));
  expect(check().getAttribute("aria-checked")).toBe("false");
  fireEvent.click(check());
  click("Allocate");
  await waitFor(() => expect(invalidateHistory).toHaveBeenCalledOnce());
  expect(allocate).toHaveBeenCalledOnce();
});

it("requires a fresh acknowledgement when switching between destinations with identical balances", () => {
  const twin = { ...trip, id: id("food"), name: "Food" };
  allPipes = [{ ...root, fed: 20000, capacity: 20000 }, trip, twin];
  open(trip);
  fill("Amount", "10");
  acknowledge();
  click("To");
  click("Food");
  expect(screen.getByRole("checkbox", { name: "I understand" }).getAttribute("aria-checked")).toBe("false");
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
});

it("blocks a newly frozen tree and protects the draft on dismissal", async () => {
  const view = open(trip);
  fill("Amount", "10");
  const frozen = { ...trip, id: id("frozen"), deletionJobId: "job" as PipeModel["deletionJobId"] };
  allPipes.push(frozen);
  view.rerender(menu(trip));
  expect(screen.getByRole("alert").textContent).toMatch(/deletion/i);
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByTestId("modal-backdrop"));
  click("Keep editing");
  expect(screen.getByDisplayValue("10")).toBeTruthy();
  fireEvent.click(screen.getByTestId("modal-backdrop"));
  click("Discard changes");
  await waitFor(() => expect(screen.queryByLabelText("Amount")).toBeNull());
  expect(allocate).not.toHaveBeenCalled();
});

it("keeps failed drafts editable and prevents dismissal or resubmission while saving", async () => {
  const pending = Promise.withResolvers<null>();
  allocate.mockReturnValueOnce(pending.promise);
  open(trip);
  fill("Amount", "10");
  acknowledge();
  click("Allocate");
  expect(button("Allocate").getAttribute("aria-busy")).toBe("true");
  fireEvent.click(screen.getByTestId("modal-backdrop"));
  expect(screen.getByLabelText("Amount")).toBeTruthy();
  await act(async () => pending.reject(new Error("offline")));
  expect(screen.getByText(/Couldn’t allocate/)).toBeTruthy();
  expect(invalidateHistory).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("10")).toBeTruthy();
  click("Allocate");
  await waitFor(() => expect(invalidateHistory).toHaveBeenCalledOnce());
});

it("previews the parent's own available funding, shows each hop and submits the reviewed plan once", async () => {
  const leaf = { ...trip, id: id("flights"), name: "Flights", parentId: trip.id, fundingMode: "automatic" as const };
  allPipes = [{ ...root, spent: 1000 }, trip, leaf, other];
  render(menu(root));
  click("Pipe options");
  click("Distribute available funding");
  expect(screen.getByText(/60.00 available/)).toBeTruthy();
  expect(screen.getByText(/40.00 remaining/)).toBeTruthy();
  expect(screen.getByLabelText("Main to Trip, 20.00")).toBeTruthy();
  expect(screen.getByLabelText("Trip to Flights, 20.00")).toBeTruthy();
  expect(distribute).not.toHaveBeenCalled();
  click("Distribute");
  await waitFor(() => expect(invalidateHistory).toHaveBeenCalledOnce());
  expect(distribute).toHaveBeenCalledWith({
    pipeId: root.id,
    movements: [
      { from: root.id, to: trip.id, amountCents: 2000 },
      { from: trip.id, to: leaf.id, amountCents: 2000 },
    ],
  });
  expect(screen.queryByRole("button", { name: "Distribute" })).toBeNull();
});

it("hides distribution on leaves and disables submission when balances or deletion block it", () => {
  const view = render(menu(trip));
  click("Pipe options");
  expect(screen.queryByRole("button", { name: "Distribute available funding" })).toBeNull();
  view.rerender(menu(root));
  click("Distribute available funding");
  allPipes = [{ ...root, fed: trip.fed }, trip];
  view.rerender(menu(root));
  expect(screen.getByText(/no funding available/i)).toBeTruthy();
  expect(button("Distribute").getAttribute("aria-disabled")).toBe("true");
  allPipes = [root, { ...trip, fed: trip.capacity }];
  view.rerender(menu(root));
  expect(screen.getByText(/funding targets/i)).toBeTruthy();
  allPipes = [root, { ...trip, deletionJobId: "job" as PipeModel["deletionJobId"] }];
  view.rerender(menu(root));
  expect(screen.getByRole("alert").textContent).toMatch(/deletion/i);
  expect(button("Distribute").getAttribute("aria-disabled")).toBe("true");
  expect(distribute).not.toHaveBeenCalled();
});

it("keeps distribution open while saving and refreshes the preview after a rejected request", async () => {
  const pending = Promise.withResolvers<null>();
  distribute.mockReturnValueOnce(pending.promise);
  const view = render(menu(root));
  click("Pipe options");
  click("Distribute available funding");
  click("Distribute");
  fireEvent.click(screen.getByTestId("modal-backdrop"));
  expect(button("Distribute").getAttribute("aria-busy")).toBe("true");
  await act(async () => pending.reject(new Error("changed")));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(invalidateHistory).not.toHaveBeenCalled();
  allPipes = [root, { ...trip, fed: 9000 }];
  view.rerender(menu(root));
  expect(screen.getByLabelText("Main to Trip, 10.00")).toBeTruthy();
  click("Distribute");
  await waitFor(() => expect(invalidateHistory).toHaveBeenCalledOnce());
  expect(distribute).toHaveBeenLastCalledWith({
    pipeId: root.id,
    movements: [{ from: root.id, to: trip.id, amountCents: 1000 }],
  });
});

it("shows the source limit while borrowing and allows an acknowledged over-limit allocation", async () => {
  const card = { ...trip, name: "Card", capacity: -100000, fed: -90000 };
  allPipes = [{ ...root, capacity: card.capacity, fed: 0 }, card];
  open(card);
  click("Swap pipes");
  expect(screen.getByText(/Borrowing limit 1,000.00/)).toBeTruthy();
  fill("Amount", "100");
  expect(screen.getByText(/-900.00 → -1,000.00.*Borrowing limit 1,000.00/)).toBeTruthy();
  expect(screen.getByText(/0.00 available/)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "I understand" }));
  expect(button("Allocate").getAttribute("aria-disabled")).not.toBe("true");

  fill("Amount", "100.01");
  expect(screen.getByText(/exceed the borrowing limit for Card by 0.01/)).toBeTruthy();
  expect(button("Allocate").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("checkbox", { name: "I understand" }));
  click("Allocate");
  await waitFor(() => expect(invalidateHistory).toHaveBeenCalledOnce());
  expect(allocate).toHaveBeenCalledWith({ from: card.id, to: root.id, amountCents: 10001, expectedCapacityMovedCents: 0 });
});
