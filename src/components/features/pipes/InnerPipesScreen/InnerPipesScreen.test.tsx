// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render as renderComponent, screen, waitFor, within } from "@testing-library/react";
import { useState, type ComponentProps, type ComponentPropsWithRef, type ReactNode } from "react";
import { Keyboard, TextInput, type KeyboardEvent, type LayoutChangeEvent, type ScrollViewProps } from "react-native";
import { colors } from "@/lib/styles";
import type { FundingEntry } from "@domain/statistics/monthlyFunding";
import { ModalShell } from "@ui/Modal";
import { ConfirmModalProvider } from "@ui/ConfirmModal";
import userEvent from "@testing-library/user-event";
import { InnerPipesScreen } from "./InnerPipesScreen";
function render(element: ReactNode) {
  return renderComponent(element, { wrapper: ConfirmModalProvider });
}
let focused = true;
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => focused }));

const platform = vi.hoisted(() => ({ os: "web" as "web" | "android" }));
const overlayLayout = vi.hoisted(() => ({ onLayout: undefined as ((event: LayoutChangeEvent) => void) | undefined }));
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    Platform: { ...actual.Platform, get OS() { return platform.os; } },
    Modal: (props: ComponentProps<typeof actual.Modal>) => <actual.Modal {...props} animationType="none" />,
    View: (props: ComponentPropsWithRef<typeof actual.View>) => {
      if (props.testID === "collapsible-select-overlay") {
        overlayLayout.onLayout = props.onLayout;
        return <actual.View {...props} onLayout={undefined} />;
      }
      return <actual.View {...props} />;
    },
    ScrollView: ({ children, keyboardShouldPersistTaps, accessibilityRole, accessibilityLabel }: ScrollViewProps) => (
      <div
        role={accessibilityRole}
        aria-label={accessibilityLabel}
        data-testid="amount-form-scroll"
        data-keyboard-should-persist-taps={keyboardShouldPersistTaps}
      >
        {children}
      </div>
    ),
  };
});

afterEach(() => {
  focused = true;
  platform.os = "web";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mockAddPipe = vi.fn();
const mockAllocateFunding = vi.fn();
const mockConvexQuery = vi.fn();
let mockMonthlySpending: { pipeId: string; netSpendingCents: number }[] = [];
let mockMonthlyFunding: FundingEntry[] = [];

vi.mock("@features/statistics/CurrentMonthReportContext", () => ({
  useCurrentMonthReportContext: () => {
    const now = new Date();
    return {
      report: { periodStart: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) },
      pipeSpending: mockMonthlySpending,
      funding: mockMonthlyFunding,
    };
  },
}));

vi.mock("convex/react", () => ({
  useMutation: (mutation: unknown) => mutation === "allocateFunding" ? mockAllocateFunding : mockAddPipe,
  useQuery: (query: unknown) => query === "deletedPipes" ? { events: [], cursor: null, isDone: true } : undefined,
  useConvex: () => ({ query: mockConvexQuery }),
}));

vi.mock("@convex/_generated/api", () => ({
  api: {
    events: { deletedPipes: "deletedPipes" },
    pipes: {
      addPipe: {},
      allocateFunding: "allocateFunding",
    },
  },
}));

vi.mock("@features/pipes/components/PipesList", () => ({
  PipesList: ({ pipes, onSelectPipe, leading, footer }: any) => (
    <div data-testid="pipes-list" data-count={pipes.length}>
      {pipes.map((pipe: any) => (
        <div key={pipe.id} data-testid="pipe-row">
          {leading?.(pipe)}
          <button
            data-testid="select-child"
            onClick={() => onSelectPipe?.(pipe.id)}
          >
            {pipe.name}
          </button>
        </div>
      ))}
      {footer}
    </div>
  ),
}));
vi.mock("@ui/Icon", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ui/Icon")>()),
  Icon: ({ name, testID, color }: any) => <span data-testid={testID ?? "icon"} data-name={name} data-color={color} />,
}));

const mockShowAlert = { success: vi.fn(), error: vi.fn() };
vi.mock("@ui/Alert", () => ({
  useAlert: () => mockShowAlert,
}));

const mockSaveTransaction = vi.fn<() => Promise<void>>();
vi.mock("@features/components/AmountForm", () => ({
  AmountForm: ({ onSuccess }: { onSuccess?: () => void }) => (
    <div data-testid="spent-form">
      <TextInput accessibilityLabel="New expense title" />
      <button onClick={async () => { await mockSaveTransaction(); onSuccess?.(); }}>
        Save transaction
      </button>
    </div>
  ),
}));

vi.mock("@features/transactions/cache/EventHistoryCacheContext", () => ({
  useEventHistoryCache: () => ({ invalidateHistory: async () => {} }),
  useOptionalEventHistoryCache: () => null,
}));

vi.mock("@features/transactions/history/MixedHistoryFeed/MixedHistoryFeed", () => ({
  MixedHistoryFeed: ({ filters, recent, enabled }: { filters: { pipeIds: string[] }; recent: boolean; enabled: boolean }) => {
    const [repeating, setRepeating] = useState(false);
    return <>
      <button disabled={!enabled}>{recent ? "Recent history" : "Full history"} for {filters.pipeIds.join(", ")}</button>
      <button disabled={!enabled} onClick={() => setRepeating(true)}>Repeat lunch</button>
      <ModalShell visible={repeating} onClose={() => setRepeating(false)}>
        <TextInput accessibilityLabel="Repeat expense title" />
      </ModalShell>
    </>;
  },
}));

const mockUsePipeSelection = vi.fn();

vi.mock("@features/pipes/context/PipeSelectionContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@features/pipes/context/PipeSelectionContext")>();
  return {
    ...actual,
    usePipeSelection: () => mockUsePipeSelection(),
  };
});
vi.mock("@features/pipes/context/PipeCatalogContext", () => ({
  usePipeCatalog: () => mockUsePipeSelection(),
}));

const baseMock = {
  selectedPipePath: [],
  allPipes: [],
  pipesById: {},
  childrenByParent: new Map(),
  selectPipe: vi.fn(),
  deselectPipe: vi.fn(),
  selectedName: null,
  selectedPipe: null,
};

const childPipe1 = { id: "child-1", name: "Rent", icon: "home-outline", capacity: 100000, fed: 80000, spent: 60000 };
const childPipe2 = { id: "child-2", name: "Food", icon: "restaurant-outline", capacity: 50000, fed: 40000, spent: 30000 };

function trackNativeKeyboard() {
  const addListener = vi.spyOn(Keyboard, "addListener");
  const frame = { width: 400, height: 300, screenX: 0, screenY: 500 };
  const event: KeyboardEvent = { startCoordinates: frame, endCoordinates: frame, duration: 0, easing: "keyboard" };
  return (type: "keyboardDidShow" | "keyboardDidHide") => {
    act(() => addListener.mock.calls.filter(([name]) => name === type).forEach(([, listener]) => listener(event)));
  };
}

describe("InnerPipesScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMonthlySpending = [];
    mockMonthlyFunding = [];
  });

  it("shows Stats below the pipe list and opens the existing recent subtree history in Latest", async () => {
    const user = userEvent.setup();
    const parent = { ...childPipe1, id: "parent", name: "Household" };
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: [parent.id],
      selectedPipe: parent,
      allPipes: [parent, childPipe2],
      childrenByParent: new Map([[parent.id, [childPipe2]]]),
    });
    render(<InnerPipesScreen />);

    const list = screen.getByTestId("pipes-list");
    const stats = screen.getByRole("tabpanel", { name: "Stats" });
    const details = stats.parentElement!;
    expect(list.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(stats).getByTestId("bar-fed-fill")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Recent history for/ })).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Latest" }));
    const history = screen.getByRole("button", { name: "Recent history for parent, child-2" });
    expect(history.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByRole("tabpanel", { name: "Stats" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(getComputedStyle(details).flexGrow).toBe("0");
    expect(history.hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Expand Pipe details" }));
    expect(screen.getByRole("button", { name: "Recent history for parent, child-2" })).toBe(history);
    expect(history.hasAttribute("disabled")).toBe(false);
  });

  it("carries the panel state between pipes and resets it on a new explicit pipe link", async () => {
    const user = userEvent.setup();
    const parent = { ...childPipe1, id: "parent", name: "Household" };
    const catalog = {
      allPipes: [parent, childPipe2],
      childrenByParent: new Map([[parent.id, [childPipe2]]]),
    };
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, ...catalog, selectedPipePath: [parent.id], selectedPipe: parent,
    });
    const { rerender } = render(<InnerPipesScreen />);
    await user.click(screen.getByRole("tab", { name: "Latest" }));
    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));

    mockUsePipeSelection.mockReturnValue({
      ...baseMock, ...catalog, selectedPipePath: [parent.id, childPipe2.id], selectedPipe: childPipe2,
    });
    rerender(<InnerPipesScreen />);
    const form = screen.getByTestId("spent-form");
    expect(form.compareDocumentPosition(screen.getByRole("tablist")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Latest", selected: true })).toBeDefined();
    expect(screen.queryByRole("tabpanel")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Expand Pipe details" }));
    expect(screen.getByRole("button", { name: "Recent history for child-2" })).toBeDefined();

    rerender(<InnerPipesScreen openPipeId={childPipe2.id} />);
    expect(screen.getByRole("tab", { name: "Stats", selected: true })).toBeDefined();
    expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
    expect(screen.getByTestId("spent-form")).toBe(form);

    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    rerender(<InnerPipesScreen />);
    expect(screen.queryByRole("tabpanel")).toBeNull();
  });

  it.each(["same pipe", "another pipe"])("opens Latest only after an allocation saves on the same pipe (viewing %s)", async viewing => {
    const user = userEvent.setup();
    const parent = { ...childPipe1, id: "parent", name: "Household", priority: 1 };
    const child = { ...childPipe2, parentId: parent.id, fundingMode: "manual", priority: 1 };
    const catalog = {
      ...baseMock,
      allPipes: [parent, child],
      childrenByParent: new Map([[parent.id, [child]]]),
    };
    mockUsePipeSelection.mockReturnValue({
      ...catalog, selectedPipePath: [parent.id, child.id], selectedPipe: child,
    });
    const save = Promise.withResolvers<null>();
    mockAllocateFunding.mockRejectedValueOnce(new Error("offline")).mockReturnValueOnce(save.promise);
    const { rerender } = render(<InnerPipesScreen />);
    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    await user.click(screen.getByRole("button", { name: "Pipe options" }));
    await user.click(screen.getByRole("button", { name: "Allocate funding" }));
    await user.type(screen.getByLabelText("Amount"), "10");
    await user.click(screen.getByRole("checkbox", { name: "I understand" }));
    await user.click(screen.getByRole("button", { name: "Allocate" }));
    expect(await screen.findByText(/Couldn’t allocate funding/)).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Stats", selected: true, hidden: true })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Allocate" }));
    if (viewing === "another pipe") {
      mockUsePipeSelection.mockReturnValue({
        ...catalog,
        selectedPipePath: [parent.id],
        selectedPipe: parent,
      });
      rerender(<InnerPipesScreen />);
    }
    await act(async () => save.resolve(null));
    if (viewing === "another pipe") {
      expect(screen.getByRole("tab", { name: "Stats", selected: true })).toBeTruthy();
      expect(screen.queryByRole("tabpanel")).toBeNull();
      return;
    }
    expect(screen.getByRole("tabpanel", { name: "Latest" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Recent history for child-2" }).hasAttribute("disabled")).toBe(false);
  });

  it("selects and expands Latest when the inline transaction saves", async () => {
    const user = userEvent.setup();
    const save = Promise.withResolvers<void>();
    mockSaveTransaction.mockReturnValueOnce(save.promise);
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes: [childPipe1],
    });
    render(<InnerPipesScreen />);

    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    await user.click(screen.getByRole("button", { name: "Save transaction" }));
    expect(screen.queryByRole("tabpanel")).toBeNull();

    await act(async () => save.resolve());

    expect(screen.getByRole("tab", { name: "Latest", selected: true })).toBeDefined();
    expect(within(screen.getByRole("tabpanel", { name: "Latest" })).getByRole("button", {
      name: "Recent history for child-1",
    }).hasAttribute("disabled")).toBe(false);
  });

  it.each(["another pipe", "another screen"])("keeps Stats if the user goes to %s before the save finishes", async destination => {
    const user = userEvent.setup();
    const save = Promise.withResolvers<void>();
    mockSaveTransaction.mockReturnValueOnce(save.promise);
    const allPipes = [childPipe1, childPipe2];
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes,
    });
    const { rerender } = render(<InnerPipesScreen />);
    await user.click(screen.getByRole("button", { name: "Save transaction" }));

    if (destination === "another pipe") {
      mockUsePipeSelection.mockReturnValue({
        ...baseMock, selectedPipePath: [childPipe2.id], selectedPipe: childPipe2, allPipes,
      });
    } else {
      focused = false;
    }
    rerender(<InnerPipesScreen />);
    await act(async () => save.resolve());
    focused = true;
    rerender(<InnerPipesScreen />);

    expect(screen.getByRole("tab", { name: "Stats", selected: true })).toBeDefined();
    expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
  });

  it.each(["Stats", "Latest"])("keeps %s open while the native keyboard is visible", async tab => {
    platform.os = "android";
    const user = userEvent.setup();
    const emit = trackNativeKeyboard();
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes: [childPipe1],
    });
    render(<InnerPipesScreen />);
    await user.click(screen.getByRole("tab", { name: tab }));
    await user.click(screen.getByRole("textbox", { name: "New expense title" }));

    emit("keyboardDidShow");
    expect(screen.getByRole("tabpanel", { name: tab })).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    expect(screen.queryByRole("tabpanel")).toBeNull();

    emit("keyboardDidHide");
    expect(screen.queryByRole("tabpanel")).toBeNull();
  });

  it("keeps Stats open when a mobile browser keyboard reduces the visual viewport", () => {
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes: [childPipe1],
    });
    render(<InnerPipesScreen />);
    act(() => screen.getByRole("textbox", { name: "New expense title" }).focus());

    viewport.height -= 250;
    act(() => viewport.dispatchEvent(new Event("resize")));

    expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
  });

  it.each(["web", "android"] as const)("keeps Latest expanded and the repeat input focused when its keyboard opens on %s", async os => {
    platform.os = os;
    const user = userEvent.setup();
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    const emit = trackNativeKeyboard();
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes: [childPipe1],
    });
    render(<InnerPipesScreen />);
    await user.click(screen.getByRole("tab", { name: "Latest" }));
    await user.click(screen.getByRole("button", { name: "Repeat lunch" }));
    const repeat = screen.getByRole("textbox", { name: "Repeat expense title" });
    await user.click(repeat);

    if (os === "android") {
      emit("keyboardDidShow");
    } else {
      viewport.height -= 250;
      act(() => viewport.dispatchEvent(new Event("resize")));
    }

    expect(screen.queryByRole("tabpanel", { name: "Latest" })).toBeTruthy();
    expect(document.activeElement).toBe(repeat);
    await user.keyboard("today");
    expect(screen.getByDisplayValue("today")).toBe(repeat);
  });

  it("shows monthly funding separately from a six-month settlement period", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 5, 10, 12));
    try {
      const pipe = {
        ...childPipe1,
        fed: 90500,
        spent: 64400,
        rule: "cron",
        balancePeriodStart: Date.UTC(2026, 0, 1, 5),
        cronNextDate: Date.UTC(2026, 6, 1, 5),
        cronInterval: { interval: 6, unit: "months" },
      };
      mockMonthlySpending = [{ pipeId: pipe.id, netSpendingCents: 45000 }];
      mockMonthlyFunding = [{ pipeId: pipe.id, targetPipeId: "owner", amountCents: 10000 }];
      mockUsePipeSelection.mockReturnValue({
        ...baseMock,
        selectedPipePath: [pipe.id],
        selectedPipe: pipe,
        allPipes: [pipe],
        pipesById: { [pipe.id]: pipe },
      });
      render(<InnerPipesScreen />);
      expect(screen.getByRole("button", { name: "Daily net spending, 4.00" })).toBeDefined();
      expect(screen.getByRole("button", { name: "Monthly net funding, +100.00" })).toBeDefined();
      expect(screen.getByRole("button", { name: "Remaining capacity, 356.00" })).toBeDefined();
      expect(screen.getByRole("button", { name: "Daily allowance, 12.43" })).toBeDefined();
      expect(screen.getByRole("button", { name: "Accumulated allowance, 161.00" })).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens child creation from the list with the current parent selected", async () => {
    // jsdom has no layout engine; provide the platform measurements before tapping options.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 80, 400, 560));
    const user = userEvent.setup();
    const parent = { ...childPipe1, id: "parent", name: "Household" };
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: [parent.id],
      selectedPipe: parent,
      allPipes: [parent, childPipe2],
      childrenByParent: new Map([[parent.id, [childPipe2]]]),
    });
    render(<InnerPipesScreen />);
    await user.click(within(screen.getByTestId("pipes-list")).getByRole("button", { name: "Add child pipe" }));
    expect(screen.getByRole("heading", { name: "Household" })).toBeDefined();
    act(() => overlayLayout.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 368, height: 200 } } } as LayoutChangeEvent));
    await waitFor(() => expect(screen.getByTestId("collapsible-select-overlay").style.opacity).toBe("1"));
    await user.click(screen.getByRole("button", { name: "Manual" }));
    expect(screen.getByRole("button", { name: "Owner pipe" }).textContent).toContain("Household");
    expect(screen.getByRole("textbox", { name: "Name" })).toBeDefined();
  });

  it("renders breadcrumb", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      allPipes: [{ id: "pipe-1", name: "Groceries" }],
      selectedName: "Groceries",
    });
    render(<InnerPipesScreen />);
    expect(screen.getByTestId("breadcrumb-home")).toBeDefined();
  });

  it("renders pipe bars", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: {
        id: "pipe-1",
        name: "Groceries",
        icon: "pipe",
        capacity: 200000,
        fed: 150000,
        spent: 120000,
      },
      selectedName: "Groceries",
    });
    render(<InnerPipesScreen />);
    expect(screen.getByTestId("bar-fed-fill")).toBeDefined();
    expect(screen.getByTestId("bar-spent-fill")).toBeDefined();
    expect(screen.getByTestId("bar-capacity-fill")).toBeDefined();
  });

  it("explains tracked spending with this pipe and each direct child subtree exactly once", async () => {
    const user = userEvent.setup();
    const parent = { ...childPipe1, id: "parent", name: "Household", spent: 18000, pendingFedAdjustment: 1000 };
    const groceries = { ...childPipe2, parentId: parent.id, name: "Groceries", spent: 5000 };
    const rent = { ...childPipe1, parentId: parent.id, spent: 3000 };
    const fruit = { ...groceries, id: "fruit", parentId: groceries.id, name: "Fruit", spent: 2000 };
    mockMonthlySpending = [{ pipeId: parent.id, netSpendingCents: 99900 }];
    const catalog = {
      ...baseMock,
      selectedPipePath: [parent.id],
      selectedPipe: parent,
      allPipes: [parent, groceries, rent, fruit],
      childrenByParent: new Map([[parent.id, [groceries, rent]], [groceries.id, [fruit]]]),
    };
    mockUsePipeSelection.mockReturnValue(catalog);
    const { rerender } = render(<InnerPipesScreen />);
    const trigger = screen.getByRole("button", { name: /spent 180.00.*spending breakdown/i, expanded: false });
    await user.click(trigger);
    const details = within(screen.getByTestId("popover-content"));
    expect(details.getByLabelText("This pipe, 100.00")).toBeTruthy();
    expect(details.getByLabelText("Groceries, 50.00")).toBeTruthy();
    expect(details.getByLabelText("Rent, 30.00")).toBeTruthy();
    expect(details.getByLabelText("Total, 180.00")).toBeTruthy();
    expect(details.queryByText("Fruit")).toBeNull();

    const refund = { ...rent, spent: -5000 };
    const updatedParent = { ...parent, spent: -1200 };
    mockUsePipeSelection.mockReturnValue({
      ...catalog,
      selectedPipe: updatedParent,
      allPipes: [updatedParent, groceries, refund, fruit],
      childrenByParent: new Map([[parent.id, [groceries, refund]], [groceries.id, [fruit]]]),
    });
    rerender(<InnerPipesScreen />);
    expect(details.getByLabelText("This pipe, -12.00")).toBeTruthy();
    expect(details.getByLabelText("Rent, -50.00")).toBeTruthy();
    expect(details.getByLabelText("Total, -12.00")).toBeTruthy();
    await user.click(screen.getByTestId("popover-backdrop"));
    expect(screen.queryByTestId("popover-content")).toBeNull();
    expect(baseMock.selectPipe).not.toHaveBeenCalled();
  });

  it("lets a large breakdown scroll independently and keeps the total for all children", async () => {
    const user = userEvent.setup();
    const parent = { ...childPipe1, id: "parent", name: "Household", spent: 20100 };
    const children = Array.from({ length: 200 }, (_, index) => ({
      ...childPipe2,
      id: `child-${index}`,
      parentId: parent.id,
      name: `Budget ${index}`,
      spent: 100,
    }));
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: [parent.id],
      selectedPipe: parent,
      allPipes: [parent, ...children],
      childrenByParent: new Map([[parent.id, children]]),
    });
    render(<InnerPipesScreen />);
    await user.click(screen.getByRole("button", { name: /spending breakdown/i }));
    const details = within(screen.getByTestId("popover-content"));
    const first = details.getByLabelText("Budget 0, 1.00");
    expect(first.closest('[data-testid="amount-form-scroll"]')).toBeNull();
    expect(details.getAllByLabelText(/^Budget /).length).toBeLessThan(children.length);
    expect(details.getByLabelText("This pipe, 1.00")).toBeTruthy();
    expect(details.getByLabelText("Total, 201.00")).toBeTruthy();
    await user.click(first);
    expect(screen.getByTestId("popover-content")).toBeTruthy();
  });

  function selectParentWithSpending(id: string, spent: number) {
    const parent = { ...childPipe1, id, spent };
    const child = { ...childPipe2, parentId: id, spent: 3000 };
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: [id],
      selectedPipe: parent,
      allPipes: [parent, child],
      childrenByParent: new Map([[id, [child]]]),
    });
  }

  it("dismisses the breakdown when the screen loses focus and leaves it closed on return", async () => {
    const user = userEvent.setup();
    selectParentWithSpending("parent", 4500);
    const { rerender } = render(<InnerPipesScreen />);
    await user.click(screen.getByRole("button", { name: /spending breakdown/i }));
    expect(screen.getByLabelText("This pipe, 15.00")).toBeTruthy();

    focused = false;
    rerender(<InnerPipesScreen />);
    expect(screen.queryByTestId("popover-content")).toBeNull();
    focused = true;
    rerender(<InnerPipesScreen />);
    expect(screen.getByRole("button", { name: /spending breakdown/i, expanded: false })).toBeTruthy();
  });

  it("dismisses the breakdown when pipe details collapse", async () => {
    const user = userEvent.setup();
    selectParentWithSpending("parent", 4500);
    render(<InnerPipesScreen />);
    await user.click(screen.getByRole("button", { name: /spending breakdown/i }));
    expect(screen.getByLabelText("This pipe, 15.00")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    expect(screen.queryByTestId("popover-content")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Expand Pipe details" }));
    expect(screen.getByRole("button", { name: /spending breakdown/i, expanded: false })).toBeTruthy();
  });

  it("keeps the breakdown on the selected parent and hides it when there is no own spending", async () => {
    const user = userEvent.setup();
    selectParentWithSpending("a", 0);
    const { rerender } = render(<InnerPipesScreen />);
    await user.click(screen.getByRole("button", { name: /spending breakdown/i }));
    expect(screen.getByLabelText("This pipe, -30.00")).toBeTruthy();
    expect(screen.getByLabelText("Total, 0.00")).toBeTruthy();
    selectParentWithSpending("b", 4500);
    rerender(<InnerPipesScreen />);
    expect(screen.queryByTestId("popover-content")).toBeNull();
    await user.click(screen.getByRole("button", { name: /spending breakdown/i, expanded: false }));
    expect(screen.getByLabelText("This pipe, 15.00")).toBeTruthy();
    selectParentWithSpending("b", 3000);
    rerender(<InnerPipesScreen />);
    expect(screen.queryByTestId("popover-content")).toBeNull();
    expect(screen.getByTestId("bar-spent-fill")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /spending breakdown/i })).toBeNull();
  });

  it("uses the same shared donor estimate in the spent bar and the coverage pill", () => {
    const root = { ...childPipe1, id: "root", name: "Main" };
    const donor = { ...childPipe1, id: "donor", parentId: "root", name: "Reserve", fed: 10000, capacity: 10000, spent: 4000 };
    const source = { ...childPipe2, parentId: "root", fed: 4000, capacity: 4000, spent: 8000, contingencyPipeId: "donor" };
    const allPipes = [root, donor, source];
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["root", "donor"],
      selectedPipe: donor,
      allPipes,
      pipesById: Object.fromEntries(allPipes.map(pipe => [pipe.id, pipe])),
      childrenByParent: new Map([["root", [donor, source]]]),
    });
    render(<InnerPipesScreen />);
    expect(screen.getByTestId("bar-spent-fill").style.width).toBe("40%");
    expect(screen.getByTestId("bar-spent-coverage-fill").style.left).toBe("40%");
    expect(screen.getByTestId("bar-spent-coverage-fill").style.width).toBe("40%");
    expect(screen.getByText("80.00")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Possible coverage provided, 40.00, estimated" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /spending breakdown/i })).toBeNull();
  });

  it("uses boiler contributions for detail bars and growth", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["boiler-1"],
      selectedPipe: {
        id: "boiler-1",
        name: "Savings",
        icon: "water-boiler",
        capacity: 0,
        fed: 15000,
        spent: 0,
        sourceType: "boiler",
        contributedFed: 10000,
        rule: "instant_settlement",
      },
      selectedName: "Savings",
    });

    render(<InnerPipesScreen />);

    expect(screen.getByTestId("bar-contributed-fill")).toBeDefined();
    expect(screen.queryByTestId("bar-spent-fill")).toBeNull();
    const contributedRow = screen.getByText("contributed").parentElement!;
    expect(within(contributedRow).getByText("100.00")).toBeDefined();
    expect(screen.getByTestId("boiler-growth-chip").textContent).toContain(
      "+50%",
    );
  });

  it("shows the aggregated parent capacity independently of a child’s cap update", () => {
    const childrenByParent = new Map();
    childrenByParent.set("parent", [
      {
        id: "child",
        name: "Child",
        icon: "pipe",
        capacity: 36000,
        fed: 0,
        spent: 0,
        capUpdateValue: 12000,
        rule: "instant_settlement",
      },
    ]);

    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["parent"],
      selectedPipe: {
        id: "parent",
        name: "Parent",
        icon: "pipe",
        rule: "instant_settlement",
        capacity: 36000,
        fed: 0,
        spent: 0,
      },
      selectedName: "Parent",
      childrenByParent,
    });

    render(<InnerPipesScreen />);

    expect(screen.getByTestId("bar-spent-fill")).toBeDefined();
    const capacityRow = screen.getByText("capacity").parentElement!;
    expect(within(capacityRow).getByText("360.00")).toBeDefined();
    expect(screen.getByRole("button", { name: "Remaining capacity, 360.00" })).toBeDefined();
  });

  it("hides the spent bar when the selected pipe rule is instant_settlement", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: {
        id: "pipe-1",
        name: "Groceries",
        icon: "pipe",
        capacity: 200000,
        fed: 150000,
        spent: 0,
        rule: "instant_settlement",
      },
      selectedName: "Groceries",
    });
    render(<InnerPipesScreen />);
    expect(screen.queryByTestId("bar-spent-fill")).toBeNull();
    expect(screen.getByTestId("bar-fed-fill")).toBeDefined();
    expect(screen.getByTestId("bar-capacity-fill")).toBeDefined();
  });

  it("keeps funding statistics but hides remaining capacity on a zero-capacity pipe", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: { ...childPipe1, id: "pipe-1", capacity: 0 },
      selectedName: "Groceries",
    });
    render(<InnerPipesScreen />);
    expect(screen.getByRole("button", { name: "Monthly net funding, 0.00" })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Remaining capacity|borrowing limit/i })).toBeNull();
  });

  it("renders children of selected pipe in PipesList", () => {
    const childrenByParent = new Map();
    childrenByParent.set("pipe-1", [childPipe1, childPipe2]);

    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: { id: "pipe-1", name: "Groceries", icon: "pipe", capacity: 200000, fed: 150000, spent: 120000 },
      selectedName: "Groceries",
      childrenByParent,
    });

    render(<InnerPipesScreen />);
    const pipesList = screen.getByTestId("pipes-list");
    expect(pipesList.getAttribute("data-count")).toBe("2");
  });

  it("calls selectPipe with extended path when a child is tapped", async () => {
    const user = userEvent.setup();
    const selectPipe = vi.fn();
    const childrenByParent = new Map();
    childrenByParent.set("pipe-1", [childPipe1]);

    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectPipe,
      childrenByParent,
      selectedPipe: { id: "pipe-1", name: "Groceries", icon: "pipe", capacity: 200000, fed: 150000, spent: 120000 },
      selectedName: "Groceries",
    });

    render(<InnerPipesScreen />);
    await user.click(screen.getByTestId("select-child"));
    expect(selectPipe).toHaveBeenCalledWith(["pipe-1", "child-1"]);
  });

  it("does not render selected name text", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedName: "Groceries",
    });

    render(<InnerPipesScreen />);
    expect(screen.queryByText(/selected Groceries/i)).toBeNull();
  });

  it("renders AmountForm when pipe has no children", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: { id: "pipe-1", name: "Groceries", icon: "pipe" },
      selectedName: "Groceries",
    });

    render(<InnerPipesScreen />);
    expect(screen.getByTestId("spent-form")).toBeDefined();
    expect(screen.queryByTestId("pipes-list")).toBeNull();
  });

  it("lets the leaf form own its scrolling without a surrounding ScrollView", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: { id: "pipe-1", name: "Groceries", icon: "pipe" },
      selectedName: "Groceries",
    });

    render(<InnerPipesScreen />);

    expect(screen.getByTestId("spent-form").closest('[data-testid="amount-form-scroll"]')).toBeNull();
  });

  it("keeps a frozen pipe visible without spend controls", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: {
        id: "pipe-1",
        name: "Groceries",
        icon: "pipe",
        deletionJobId: "job-1",
      },
      selectedName: "Groceries",
    });

    render(<InnerPipesScreen />);

    expect(screen.queryByTestId("spent-form")).toBeNull();
    expect(screen.getByText("Pipe deletion in progress")).toBeDefined();
  });

  it("does not render AmountForm when pipe has children", () => {
    const childrenByParent = new Map();
    childrenByParent.set("pipe-1", [childPipe1]);

    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedPipe: { id: "pipe-1", name: "Groceries", icon: "pipe", capacity: 200000, fed: 150000, spent: 120000 },
      selectedName: "Groceries",
      childrenByParent,
    });

    render(<InnerPipesScreen />);
    expect(screen.queryByTestId("spent-form")).toBeNull();
  });
});

describe("Pipe detail coverage", () => {
  const root = { ...childPipe1, id: "root", name: "Main" };
  const sibling = { ...childPipe1, id: "sibling", parentId: root.id };
  const donor = { ...sibling, id: "donor", name: "Reserve", icon: "wallet-outline", fed: 6000, spent: 4000, capacity: 6000 };
  const source = { ...sibling, id: "source", name: "Groceries", capacity: 4000, spent: 7000, fed: 4000, contingencyPipeId: donor.id };

  type TestPipe = typeof childPipe1 & {
    parentId?: string;
    contingencyPipeId?: string;
    deletionJobId?: string;
    rule?: string;
    pendingFedAdjustment?: number;
  };

  function renderCoverage(selectedPipe: TestPipe, ...others: TestPipe[]) {
    function select(pipes: TestPipe[]) {
      const allPipes = [root, selectedPipe, ...pipes];
      mockUsePipeSelection.mockReturnValue({
        ...baseMock,
        selectedPipePath: [root.id, selectedPipe.id],
        selectedPipe,
        allPipes,
        pipesById: Object.fromEntries(allPipes.map(pipe => [pipe.id, pipe])),
      });
    }
    select(others);
    const { rerender } = render(<InnerPipesScreen />);
    return (...pipes: TestPipe[]) => {
      select(pipes);
      rerender(<InnerPipesScreen />);
    };
  }

  it.each([
    { capacity: 9000, fed: 3500, pending: 500, spent: 7000, donorFed: 6000, donorSpent: 4000, amount: "20.00", demand: "30.00", available: "20.00", uncovered: "10.00" },
    { capacity: -8000, fed: -3000, pending: 0, spent: 0, donorFed: 6000, donorSpent: 1000, amount: "30.00", demand: "30.00", available: "50.00", uncovered: "0.00" },
    { capacity: 0, fed: 1000, pending: 0, spent: 1000, donorFed: 6000, donorSpent: 0, amount: "0.00", demand: "0.00", available: "60.00", uncovered: "0.00" },
    { capacity: 4000, fed: 4000, pending: 0, spent: 7000, donorFed: 1000, donorSpent: 6000, amount: "0.00", demand: "30.00", available: "0.00", uncovered: "30.00" },
  ])("shows current coverage of $amount and explains settlement-time use", async ({ capacity, fed, pending, spent, donorFed, donorSpent, amount, demand, available, uncovered }) => {
    renderCoverage({ ...source, capacity, fed, pendingFedAdjustment: pending, spent }, { ...donor, fed: donorFed, spent: donorSpent });
    const pill = screen.getByRole("button", { name: `Possible coverage, ${amount}, estimated` });
    expect(pill.textContent).toBe(`${amount} ?`);
    expect(within(pill).getByTestId("icon").getAttribute("data-color")).toBe(colors.warningSoft);
    await userEvent.setup().click(pill);
    expect(screen.getByLabelText(`Funding shortfall, ${demand}`)).toBeDefined();
    expect(screen.getByLabelText(`Reserve funding, ${available}`)).toBeDefined();
    expect(within(screen.getByLabelText(`Reserve funding, ${available}`)).getByTestId("icon").getAttribute("data-name")).toBe("wallet-outline");
    expect(screen.getByText("check donor pipe details for current breakdown")).toBeDefined();
    expect(screen.getByLabelText(`Possible coverage, ${amount}`)).toBeDefined();
    expect(screen.getByLabelText(`Still uncovered, ${uncovered}`)).toBeDefined();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText(/payments and refunds made elsewhere/)).toBeDefined();
    expect(screen.getByText("Estimate · Funding is not reserved")).toBeDefined();
    expect(screen.getByText(/Applied at settlement/)).toBeDefined();
  });

  it("updates the estimate with donor balances and hides it when the donor becomes ineligible", () => {
    const update = renderCoverage(source, donor);
    expect(screen.getByRole("button", { name: "Possible coverage, 20.00, estimated" })).toBeTruthy();
    update({ ...donor, spent: 6000 });
    expect(screen.getByRole("button", { name: "Possible coverage, 0.00, estimated" })).toBeTruthy();
    update({ ...donor, spent: 6000, deletionJobId: "deletion" });
    expect(screen.queryByRole("button", { name: /Possible coverage/ })).toBeNull();
  });

  it.each([
    { fed: 6000, spent: 4000, sourceSpent: 7000, amount: "20.00", allocation: "10.00", available: "20.00", left: "0.00" },
    { fed: 10000, spent: 0, sourceSpent: 5500, amount: "30.00", allocation: "15.00", available: "100.00", left: "70.00" },
    { fed: 6000, spent: 6000, sourceSpent: 7000, amount: "0.00", allocation: null, available: "0.00", left: "0.00" },
    { fed: 6000, spent: 0, sourceSpent: 3000, amount: "0.00", allocation: null, available: "60.00", left: "60.00" },
  ])("shows donor coverage of $amount without counting shared funding twice", async ({ fed, spent, sourceSpent, amount, allocation, available, left }) => {
    renderCoverage(
      { ...donor, fed, spent },
      { ...source, fed: 3500, pendingFedAdjustment: 500, spent: sourceSpent },
      { ...source, id: "rent", name: "Rent", spent: sourceSpent },
      { ...source, id: "transport", name: "Transport", spent: 1000 },
      // An instant-settlement source's stale selection must not increase the estimate.
      { ...source, id: "instant", name: "Instant", capacity: 0, spent: 10000, rule: "instant_settlement" },
    );
    const pill = screen.getByRole("button", { name: `Possible coverage provided, ${amount}, estimated` });
    expect(pill.textContent).toBe(`${amount} ?`);
    expect(within(pill).getByTestId("icon").getAttribute("data-color")).toBe(colors.warningSoft);
    await userEvent.setup().click(pill);
    expect(screen.getByLabelText(`Available funding, ${available}`)).toBeDefined();
    expect(screen.getByLabelText(`Possible coverage, ${amount}`)).toBeDefined();
    expect(screen.getByLabelText(`Funding left if applied, ${left}`)).toBeDefined();
    if (allocation) {
      expect(screen.getByLabelText(`Groceries, ${allocation}`)).toBeDefined();
      expect(screen.getByLabelText(`Rent, ${allocation}`)).toBeDefined();
    } else {
      expect(screen.queryByText("Groceries")).toBeNull();
      expect(screen.queryByText("Rent")).toBeNull();
      expect(screen.getByText("No pipes could receive coverage right now.")).toBeDefined();
    }
    expect(screen.queryByText("Transport")).toBeNull();
    expect(screen.queryByText("Instant")).toBeNull();
    expect(screen.getByText("Estimate · Funding is not reserved")).toBeDefined();
    expect(screen.getByText(/Applied at settlement/)).toBeDefined();
  });

  it("updates donor coverage with source debt and hides it during tree freezes or after the last selection is cleared", () => {
    const debt = { ...source, capacity: -8000, fed: -3000, spent: 0 };
    const update = renderCoverage({ ...donor, spent: 0 }, debt, sibling);
    expect(screen.getByRole("button", { name: "Possible coverage provided, 30.00, estimated" })).toBeTruthy();
    const moreDebt = { ...debt, fed: -5000 };
    update(moreDebt, sibling);
    expect(screen.getByRole("button", { name: "Possible coverage provided, 50.00, estimated" })).toBeTruthy();
    update(moreDebt, { ...sibling, deletionJobId: "deletion" });
    expect(screen.queryByRole("button", { name: /Possible coverage provided/ })).toBeNull();
    update(moreDebt, sibling);
    expect(screen.getByRole("button", { name: "Possible coverage provided, 50.00, estimated" })).toBeTruthy();
    update({ ...moreDebt, contingencyPipeId: undefined }, sibling);
    expect(screen.queryByRole("button", { name: /Possible coverage provided/ })).toBeNull();
  });

  it("hides coverage during sibling deletion, restores it afterward, and ignores freezes in other trees", () => {
    const deleting = { ...source, id: "deleting", parentId: sibling.id, contingencyPipeId: undefined, deletionJobId: "deletion" };
    const update = renderCoverage(source, donor, sibling, deleting);
    expect(screen.queryByRole("button", { name: /Possible coverage/ })).toBeNull();

    update(donor, sibling, { ...deleting, deletionJobId: undefined });
    expect(screen.getByRole("button", { name: "Possible coverage, 20.00, estimated" })).toBeTruthy();

    update(donor, sibling, { ...root, id: "otherRoot" }, { ...deleting, parentId: "otherRoot" });
    expect(screen.getByRole("button", { name: "Possible coverage, 20.00, estimated" })).toBeTruthy();
  });
});
