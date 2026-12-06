// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render as renderComponent, screen, waitFor, within } from "@testing-library/react";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { Keyboard, type KeyboardEvent, type LayoutChangeEvent, type ScrollViewProps } from "react-native";
import { ConfirmModalProvider } from "@ui/ConfirmModal";
import userEvent from "@testing-library/user-event";
import { InnerPipesScreen } from "./InnerPipesScreen";
function render(element: ReactNode) {
  return renderComponent(element, { wrapper: ConfirmModalProvider });
}
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));

const overlayLayout = vi.hoisted(() => ({ onLayout: undefined as ((event: LayoutChangeEvent) => void) | undefined }));
vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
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

afterEach(() => vi.restoreAllMocks());

const mockAddPipe = vi.fn();
const mockConvexQuery = vi.fn();
let mockMonthlySpending: { pipeId: string; netSpendingCents: number }[] = [];

vi.mock("@features/statistics/CurrentMonthReportContext", () => ({
  useCurrentMonthReportContext: () => {
    const now = new Date();
    return {
      report: { periodStart: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) },
      pipeSpending: mockMonthlySpending,
    };
  },
}));

vi.mock("convex/react", () => ({
  useMutation: () => mockAddPipe,
  useQuery: (query: unknown) => query === "deletedPipes" ? { events: [], cursor: null, isDone: true } : undefined,
  useConvex: () => ({ query: mockConvexQuery }),
}));

vi.mock("@convex/_generated/api", () => ({
  api: {
    events: { deletedPipes: "deletedPipes" },
    pipes: {
      addPipe: {},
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
  Icon: ({ name, testID }: any) => <span data-testid={testID ?? "icon"} data-name={name} />,
}));

const mockShowAlert = { success: vi.fn(), error: vi.fn() };
vi.mock("@ui/Alert", () => ({
  useAlert: () => mockShowAlert,
}));

vi.mock("@features/components/AmountForm", () => ({
  AmountForm: () => <div data-testid="spent-form" />,
}));

vi.mock("@features/transactions/history/MixedHistoryFeed/MixedHistoryFeed", () => ({
  MixedHistoryFeed: ({ filters, recent, enabled }: { filters: { pipeIds: string[] }; recent: boolean; enabled: boolean }) => (
    <button disabled={!enabled}>{recent ? "Recent history" : "Full history"} for {filters.pipeIds.join(", ")}</button>
  ),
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

describe("InnerPipesScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMonthlySpending = [];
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

  it("temporarily collapses the expense form panel while the native keyboard is visible", async () => {
    const user = userEvent.setup();
    const addListener = vi.spyOn(Keyboard, "addListener");
    const dismiss = vi.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    const frame = { width: 400, height: 300, screenX: 0, screenY: 500 };
    const event: KeyboardEvent = { startCoordinates: frame, endCoordinates: frame, duration: 0, easing: "keyboard" };
    mockUsePipeSelection.mockReturnValue({
      ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes: [childPipe1],
    });
    render(<InnerPipesScreen />);
    const emit = (type: "keyboardDidShow" | "keyboardDidHide") => {
      act(() => addListener.mock.calls.filter(([name]) => name === type).forEach(([, listener]) => listener(event)));
    };

    await user.click(screen.getByRole("tab", { name: "Latest" }));
    const history = screen.getByRole("button", { name: "Recent history for child-1" });

    emit("keyboardDidShow");
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(history.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("tab", { name: "Latest", selected: true })).toBeDefined();
    emit("keyboardDidHide");
    expect(screen.getByRole("tabpanel", { name: "Latest" })).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Collapse Pipe details" }));
    emit("keyboardDidShow");
    emit("keyboardDidHide");
    expect(screen.queryByRole("tabpanel")).toBeNull();

    emit("keyboardDidShow");
    await user.click(screen.getByRole("tab", { name: "Stats" }));
    expect(dismiss).toHaveBeenCalledOnce();
    emit("keyboardDidHide");
    expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();

    emit("keyboardDidShow");
    await user.click(screen.getByRole("button", { name: "Expand Pipe details" }));
    expect(dismiss).toHaveBeenCalledTimes(2);
    emit("keyboardDidHide");
    expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
  });

  it("collapses the expense form panel when a mobile browser keyboard reduces the visual viewport", () => {
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    try {
      mockUsePipeSelection.mockReturnValue({
        ...baseMock, selectedPipePath: [childPipe1.id], selectedPipe: childPipe1, allPipes: [childPipe1],
      });
      render(<InnerPipesScreen />);
      const resize = (height: number, scale = 1) => {
        viewport.height = height;
        viewport.scale = scale;
        act(() => viewport.dispatchEvent(new Event("resize")));
      };

      resize(window.innerHeight - 250, 1.5);
      expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
      resize(window.innerHeight - 250);
      expect(screen.queryByRole("tabpanel")).toBeNull();
      resize(window.innerHeight);
      expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses the shared monthly report for the daily card without changing settlement statistics", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 6, 15, 12));
    try {
      const pipe = { ...childPipe1, spent: 0 };
      mockMonthlySpending = [{ pipeId: pipe.id, netSpendingCents: 45000 }];
      mockUsePipeSelection.mockReturnValue({
        ...baseMock,
        selectedPipePath: [pipe.id],
        selectedPipe: pipe,
        allPipes: [pipe],
        pipesById: { [pipe.id]: pipe },
      });
      render(<InnerPipesScreen />);
      expect(screen.getByRole("button", { name: "Spent this month per day, 30.00" })).toBeDefined();
      expect(screen.getByRole("button", { name: "Remaining expected, 1,000.00" })).toBeDefined();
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
    expect(screen.queryByTestId("bar-capacity-fill")).toBeNull();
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

  it("uses a child's cap update for the selected parent's expected value", () => {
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
        capacity: 36000,
        fed: 0,
        spent: 0,
      },
      selectedName: "Parent",
      childrenByParent,
    });

    render(<InnerPipesScreen />);

    const expectedRow = screen.getByText("expected").parentElement!;
    expect(within(expectedRow).getByText("120.00")).toBeDefined();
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
    expect(screen.queryByTestId("bar-capacity-fill")).toBeNull();
  });

  it("renders statistics row", () => {
    mockUsePipeSelection.mockReturnValue({
      ...baseMock,
      selectedPipePath: ["pipe-1"],
      selectedName: "Groceries",
    });
    render(<InnerPipesScreen />);
    expect(
      screen.getByRole("button", { name: "Remaining expected, 0.00" }),
    ).toBeDefined();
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
