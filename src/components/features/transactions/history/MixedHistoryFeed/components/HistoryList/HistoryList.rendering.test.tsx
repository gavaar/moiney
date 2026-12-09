// @vitest-environment jsdom
import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { usePaginatedQuery } from "convex/react";
import { expect, it, vi } from "vitest";
import type { Id } from "@convex/_generated/dataModel";
import { HistoryList } from "./HistoryList";
import type { HistoryEntry } from "@features/transactions/history/events/event-groups";

vi.mock("react-native", async importOriginal => ({
  ...await importOriginal<typeof import("react-native")>(),
  FlatList: <Item,>({ data, keyExtractor, renderItem }: {
    data: Item[]; keyExtractor: (item: Item) => string; renderItem: (info: { item: Item; index: number }) => ReactNode;
  }) => <div>{data.map((item, index) => <div key={keyExtractor(item)}>{renderItem({ item, index })}</div>)}</div>,
}));
const noop = () => undefined;
vi.mock("convex/react", () => ({ useConvex: () => ({ query: noop }), useMutation: () => noop, usePaginatedQuery: vi.fn() }));
vi.mock("expo-router", () => ({ useRouter: () => ({ navigate: noop }) }));
vi.mock("@ui/ConfirmModal", () => ({ useConfirmWithModal: () => noop }));
vi.mock("@ui/Alert", () => ({ useAlert: () => ({ error: noop, success: noop }) }));
vi.mock("@ui/Modal", () => ({
  ModalShell: ({ visible, children }: { visible: boolean; children: ReactNode }) => visible ? children : null,
}));
vi.mock("@features/transactions/TransactionForm/TransactionForm", () => ({ TransactionForm: () => null }));
vi.mock("@features/transactions/cache/EventHistoryCacheContext", () => ({ useOptionalEventHistoryCache: () => null }));
vi.mock("@features/pipes/context/PipeCatalogContext", () => ({ usePipeCatalog: () => catalog }));
vi.mock("@ui/Icon", async importOriginal => ({
  ...await importOriginal<typeof import("@ui/Icon")>(),
  Icon: () => <span />,
}));
const pipeId = "source" as Id<"pipes">;
const payerId = "payer" as Id<"pipes">;
const catalog = {
  pipesById: {
    [pipeId]: { id: pipeId, name: "Source", icon: "wallet-outline", priority: 0, capacity: 1000, fed: 1000, spent: 0 },
    [payerId]: { id: payerId, name: "Card", icon: "wallet-outline", priority: 0, capacity: 1000, fed: 1000, spent: 0 },
  },
  childrenByParent: new Map(),
  isLoading: false,
  isPaidFromEligible: () => false,
};
function transaction(id: string, title: string, day: number): Extract<HistoryEntry, { type: "transaction" }> {
  return {
    id: id as Id<"events">,
    operationId: id as Id<"events">,
    type: "transaction",
    pipeId,
    title,
    value: -100,
    occurredAt: Date.UTC(2026, 5, day),
    createdAt: 0,
  };
}
const props = {
  filters: {},
  deletedPipes: [],
  isLoading: false,
  isRefreshing: false,
  error: null,
  hasMore: false,
  loadMore: noop,
  refresh: noop,
};

it("shows payer additions, replacements, and removals from the Edited button", () => {
  const entry = transaction("lunch", "lunch", 16);
  const deletedPayerId = "previous-payer" as Id<"pipes">;
  const deletedEventId = "delete-payer" as Id<"events">;
  const deletedPayer = {
    ...entry,
    id: deletedEventId,
    operationId: deletedEventId,
    type: "pipe_deletion",
    pipeId: deletedPayerId,
    name: "Old card",
    icon: "wallet-outline",
    pipeType: "pipe",
    ancestorIds: [],
  } satisfies HistoryEntry;
  const ordinary = { title: entry.title, value: entry.value, date: entry.occurredAt, kind: "expense", from: pipeId };
  const paidByCard = { ...ordinary, paidFrom: payerId };
  const paidByOldCard = { ...ordinary, paidFrom: deletedPayerId };
  const paidByUnknown = { ...ordinary, paidFrom: "missing-payer" as Id<"pipes"> };
  const legacy = { title: entry.title, value: entry.value, date: entry.occurredAt };
  vi.mocked(usePaginatedQuery).mockReturnValue({
    results: [
      { previous: ordinary, current: paidByCard },
      { previous: paidByOldCard, current: ordinary },
      { previous: paidByUnknown, current: paidByOldCard },
      { previous: legacy, current: { ...legacy, value: -50 } },
    ].map((change, index) => ({ ...change, correctionId: `correction-${index}`, editedAt: entry.occurredAt + 5 - index })),
    status: "Exhausted",
    isLoading: false,
    loadMore: vi.fn(),
  });
  render(
    <HistoryList
      {...props}
      entries={[{ ...entry, type: "third_party_transaction", targetPipeId: payerId, editedAt: entry.occurredAt + 5 }]}
      deletedPipes={[deletedPayer]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "View edit history for lunch" }));

  expect(screen.getAllByText("Paid by")).toHaveLength(3);
  expect(screen.getByText("No external payer → Card")).toBeTruthy();
  expect(screen.getByText("Old card → No external payer")).toBeTruthy();
  expect(screen.getByText("Unavailable pipe → Old card")).toBeTruthy();
  expect(screen.getByText("Amount changed")).toBeTruthy();
});

it("does not reformat a mounted transaction when an unrelated group toggles, but still applies refreshed data", () => {
  const outside = transaction("outside", "unrelated", 16);
  const entries = [outside, transaction("first", "group", 15), transaction("second", "group", 14)];
  const originalFormat = Date.prototype.toLocaleDateString;
  let outsideFormats = 0;
  const format = vi.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(function (this: Date, ...args) {
    if (this.getTime() === outside.occurredAt) outsideFormats++;
    return originalFormat.apply(this, args);
  });
  try {
    const { rerender } = render(<HistoryList {...props} entries={entries} />);
    const outsideButton = screen.getByRole("button", { name: /^Edit unrelated/ });
    const initialFormats = outsideFormats;
    expect(initialFormats).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId("transaction-group-main"));
    expect(screen.getAllByRole("button", { name: /^Edit group/ })).toHaveLength(2);
    fireEvent.click(screen.getByTestId("transaction-group-main"));
    expect(screen.queryByRole("button", { name: /^Edit group/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Edit unrelated/ })).toBe(outsideButton);
    expect(outsideFormats).toBe(initialFormats);

    rerender(<HistoryList {...props} entries={[{ ...outside, value: -500 }, ...entries.slice(1)]} />);
    expect(screen.getByRole("button", { name: /^Edit unrelated, -5.00/ })).toBeTruthy();
    expect(outsideFormats).toBeGreaterThan(initialFormats);
  } finally {
    format.mockRestore();
  }
});
