// @vitest-environment jsdom
import { render as renderComponent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PipesScreen } from "./PipesScreen";
import { PipesNavigationProvider } from "@features/app/PipesNavigationProvider/PipesNavigationProvider";
import { PipeSelectionStateProvider } from "@features/pipes/PipeSelectionStateProvider/PipeSelectionStateProvider";

const render = (ui: React.ReactNode) => renderComponent(ui, {
  wrapper: ({ children }) => <PipeSelectionStateProvider><PipesNavigationProvider>{children}</PipesNavigationProvider></PipeSelectionStateProvider>,
});

const mocks = vi.hoisted(() => ({
  monthlyCardReady: true,
  showMonthlyCard: true,
  addEventListener: vi.fn(),
  remove: vi.fn(),
  selectPipe: vi.fn(),
  deselectPipe: vi.fn(),
  selectedPipePath: [] as string[],
  selectedName: null as string | null,
  useFocusEffect: vi.fn(),
  focusEffect: undefined as undefined | (() => void | (() => void)),
  feeds: [] as any[],
  allPipes: [] as any[],
  historyEntries: [] as any[],
  historySnapshot: {
    entries: [] as any[],
    complete: true,
    hasMore: false,
    updatedAt: 1,
  },
  historyOptions: undefined as any,
}));

vi.mock("@features/statistics/preferences/MonthlyCardPreference", () => ({
  useMonthlyCardPreference: () => ({ ready: mocks.monthlyCardReady, showInMain: mocks.showMonthlyCard }),
}));

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  BackHandler: { addEventListener: mocks.addEventListener },
}));

vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("expo-router/react-navigation", () => ({
  StackActions: { popTo: (name: string) => ({ type: "POP_TO", payload: { name } }) },
  useFocusEffect: mocks.useFocusEffect,
  useIsFocused: () => true,
}));
vi.mock("expo-router", () => ({
  usePathname: () => "/pipes",
  useSegments: () => ["(main)", "(tabs)", "pipes"],
  useNavigation: () => ({ dispatch: vi.fn() }),
  useRouter: () => ({ navigate: vi.fn() }),
}));

vi.mock("@features/app/AppScreenHeader", () => ({
  AppScreenHeader: ({ right }: { right: React.ReactNode }) => <div>{right}</div>,
}));
vi.mock("@ui/SlideToggle", () => ({
  SlideToggle: ({ onChange, value }: { onChange: (v: string) => void; value: string }) => (
    <button
      data-testid="mode-toggle"
      onClick={() => onChange(value === "tree" ? "bar" : "tree")}
    />
  ),
}));
vi.mock("@features/pipes/InnerPipesScreen", () => ({
  InnerPipesScreen: () => <div data-testid="selected-pipe-screen" />,
}));
vi.mock("@features/pipes/PipeTreeView", () => ({ PipeTreeView: () => null }));
vi.mock("@features/pipes/FeedListScreen", () => ({
  FeedListScreen: ({ pipes }: any) => (
    <div data-testid="feed-order">{pipes.map((pipe: any) => pipe.id).join(",")}</div>
  ),
}));
vi.mock("@features/statistics/CurrentMonthReportContext", () => ({
  useCurrentMonthReportContext: () => ({
    report: {
      periodStart: Date.UTC(2026, 5, 1),
      grossSpendingCents: 600,
      refundCents: 0,
      offenders: [{ pipeId: "leaf", name: "Groceries", netSpendingCents: 600, capacityCents: 400, overageCents: 200 }],
    }
  }),
}));
vi.mock("@ui/Icon", () => ({
  Icon: ({ name, testID }: any) => (
    <span data-testid={testID ?? "icon"} data-icon-name={name} />
  ),
  safeIconName: (name: string) => name,
}));
vi.mock("@features/transactions/cache/EventHistoryCacheContext", () => ({
  useEventHistoryCache: () => ({
    eventHistory: mocks.historySnapshot,
  }),
}));
vi.mock("@features/transactions/cache/useEventHistory", () => ({
  useEventHistory: (options: unknown) => {
    mocks.historyOptions = options;
    return { entries: mocks.historyEntries, isLoading: false };
  },
}));
vi.mock("@features/pipes/context/PipeSelectionContext", () => ({
  usePipeSelection: () => ({
    feeds: [],
    isLoading: false,
    selectedName: mocks.selectedName,
    selectedPipePath: mocks.selectedPipePath,
    selectPipe: mocks.selectPipe,
    deselectPipe: mocks.deselectPipe,
  }),
}));
vi.mock("@features/pipes/context/PipeCatalogContext", () => ({
  usePipeCatalog: () => ({
    feeds: mocks.feeds,
    allPipes: mocks.allPipes,
    childrenByParent: new Map(mocks.allPipes.reduce((entries: [string, any[]][], pipe: any) => {
      if (pipe.parentId) {
        const entry = entries.find(([id]) => id === pipe.parentId);
        if (entry) entry[1].push(pipe);
        else entries.push([pipe.parentId, [pipe]]);
      }
      return entries;
    }, [])),
    isLoading: false,
  }),
}));

describe("Pipes Android back handling", () => {
  it("opens the current ancestor path when navigating from a creation event", async () => {
    mocks.allPipes = [
      { id: "root", name: "Travel" },
      { id: "child", name: "Madrid", parentId: "root" },
    ];
    const onPipeOpened = vi.fn();
    render(<PipesScreen openPipeId="child" onPipeOpened={onPipeOpened} />);
    await waitFor(() => expect(mocks.selectPipe).toHaveBeenCalledWith(["root", "child"]));
    expect(onPipeOpened).toHaveBeenCalledOnce();
  });
  it("leaves tree mode when a deep link resolves to a pipe", async () => {
    const user = userEvent.setup();
    mocks.allPipes = [{ id: "root", name: "Travel" }];
    mocks.selectedPipePath = ["root"];
    mocks.selectedName = "Travel";
    const { rerender } = render(<PipesScreen />);

    expect(screen.getByTestId("selected-pipe-screen")).toBeDefined();
    await user.click(screen.getByTestId("mode-toggle"));
    expect(screen.queryByTestId("selected-pipe-screen")).toBeNull();

    rerender(<PipesScreen openPipeId="other" />);
    expect(screen.queryByTestId("selected-pipe-screen")).toBeNull();
    mocks.allPipes = [{ id: "root", name: "Travel" }, { id: "other", name: "Savings" }];
    rerender(<PipesScreen openPipeId="other" />);
    expect(screen.getByTestId("selected-pipe-screen")).toBeDefined();
    expect(mocks.selectPipe).toHaveBeenCalledWith(["other"]);
  });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.monthlyCardReady = true;
    mocks.showMonthlyCard = true;
    mocks.selectedPipePath = [];
    mocks.selectedName = null;
    mocks.feeds = [];
    mocks.allPipes = [];
    mocks.historyEntries = [];
    mocks.historySnapshot = {
      entries: [],
      complete: true,
      hasMore: false,
      updatedAt: 1,
    };
    mocks.historyOptions = undefined;
    mocks.addEventListener.mockReturnValue({ remove: mocks.remove });
    mocks.useFocusEffect.mockImplementation((effect) => {
      mocks.focusEffect = effect;
    });
  });

  it("withholds the monthly card until preferences load and respects the saved visibility", () => {
    mocks.monthlyCardReady = false;
    const { rerender } = render(<PipesScreen />);
    expect(screen.queryByRole("button", { name: /live spending report/ })).toBeNull();
    expect(screen.getByTestId("feed-order")).toBeDefined();
    mocks.monthlyCardReady = true;
    mocks.showMonthlyCard = false;
    rerender(<PipesScreen />);
    expect(screen.queryByRole("button", { name: /live spending report/ })).toBeNull();
    mocks.showMonthlyCard = true;
    rerender(<PipesScreen />);
    expect(screen.getByRole("button", { name: /live spending report/ })).toBeDefined();
    mocks.selectedName = "Travel";
    rerender(<PipesScreen />);
    expect(screen.queryByRole("button", { name: /live spending report/ })).toBeNull();
  });

  it("orders FeedListScreen roots by cached History tree usage", () => {
    const feedA = {
      id: "feed-a",
      name: "A",
      icon: "cash-outline",
      priority: 0,
      capacity: 1000,
      fed: 2000,
      spent: 0,
    };
    const feedB = { ...feedA, id: "feed-b", name: "B", fed: 1000 };
    const childA = { ...feedA, id: "child-a", parentId: feedA.id };
    const childB = { ...feedB, id: "child-b", parentId: feedB.id };
    mocks.feeds = [feedA, feedB];
    mocks.allPipes = [feedA, feedB, childA, childB];
    mocks.historyEntries = [
      { id: "tx-1", operationId: "tx-1", type: "transaction", pipeId: childB.id, occurredAt: 3, createdAt: 3, title: "lunch", value: -100 },
      { id: "tx-2", operationId: "tx-2", type: "transaction", pipeId: childA.id, occurredAt: 2, createdAt: 2, title: "lunch", value: -100 },
      { id: "tx-3", operationId: "tx-3", type: "transaction", pipeId: childB.id, occurredAt: 1, createdAt: 1, title: "lunch", value: -100 },
    ];

    render(<PipesScreen />);

    expect(screen.getByTestId("feed-order").textContent).toBe("feed-b,feed-a");
    expect(mocks.historyOptions).toEqual({
      enabled: true,
      minimumCachedRows: 100,
    });
  });

  it("collapses mirror entries before ranking feed trees", () => {
    const a = { id: "a", name: "A", fed: 2000 };
    const b = { id: "b", name: "B", fed: 1000 };
    const c = { id: "c", name: "C", fed: 500 };
    mocks.feeds = [b, c, a];
    mocks.allPipes = [a, b, c];
    mocks.historyEntries = [
      { id: "logical", operationId: "logical", type: "third_party_transaction", pipeId: "c", targetPipeId: "b", occurredAt: 3, createdAt: 3, title: "lunch", value: -100 },
      { id: "payment", operationId: "logical", type: "transaction", pipeId: "b", targetPipeId: "c", occurredAt: 3, createdAt: 3, title: "lunch", value: 100 },
      { id: "a-one", operationId: "a-one", type: "transaction", pipeId: "a", occurredAt: 2, createdAt: 2, title: "lunch", value: -100 },
      { id: "a-two", operationId: "a-two", type: "transaction", pipeId: "a", occurredAt: 1, createdAt: 1, title: "lunch", value: -100 },
    ];
    render(<PipesScreen />);
    expect(screen.getByTestId("feed-order").textContent).toBe("a,b,c");
  });

  it("navigates to the parent, falls through at root, and scopes its listener to focus", () => {
    mocks.selectedPipePath = ["root", "child"];
    const { rerender } = render(<PipesScreen />);
    expect(mocks.addEventListener).not.toHaveBeenCalled();

    const removeNestedListener = mocks.focusEffect?.();
    const nestedBackHandler = mocks.addEventListener.mock.calls[0][1];

    expect(nestedBackHandler()).toBe(true);
    expect(mocks.selectPipe).toHaveBeenCalledWith(["root"]);
    removeNestedListener?.();
    expect(mocks.remove).toHaveBeenCalledOnce();

    mocks.selectedPipePath = [];
    rerender(<PipesScreen />);
    const removeRootListener = mocks.focusEffect?.();
    const rootBackHandler = mocks.addEventListener.mock.calls[1][1];
    expect(rootBackHandler()).toBe(false);

    removeRootListener?.();
    expect(mocks.remove).toHaveBeenCalledTimes(2);
  });

  it("shows the live report above feeds and opens the report without mounting the selected-pipe view", async () => {
    const user = userEvent.setup();
    const onOpenCurrentReport = vi.fn();
    mocks.allPipes = [{ id: "leaf", name: "Groceries", icon: "cart" }];
    const { rerender } = render(<PipesScreen onOpenCurrentReport={onOpenCurrentReport} />);
    expect(screen.getByRole("button", { name: "Open June 2026 live spending report" })).toBeDefined();
    expect(screen.getByTestId("offender-pipe-icon").getAttribute("data-icon-name")).toBe("cart");
    mocks.allPipes = [];
    rerender(<PipesScreen onOpenCurrentReport={onOpenCurrentReport} />);
    expect(screen.queryByTestId("offender-pipe-icon")).toBeNull();
    expect(screen.getByTestId("feed-order")).toBeDefined();
    expect(screen.queryByTestId("selected-pipe-screen")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open June 2026 live spending report" }));
    expect(onOpenCurrentReport).toHaveBeenCalledOnce();
  });

  it("mounts the selected-pipe screen only while a pipe is selected", () => {
    const { rerender } = render(<PipesScreen />);
    expect(screen.queryByTestId("selected-pipe-screen")).toBeNull();

    mocks.selectedPipePath = ["root"];
    mocks.selectedName = "Travel";
    rerender(<PipesScreen />);
    expect(screen.getByTestId("selected-pipe-screen")).toBeDefined();

    mocks.selectedPipePath = [];
    mocks.selectedName = null;
    rerender(<PipesScreen />);
    expect(screen.queryByTestId("selected-pipe-screen")).toBeNull();
  });

  it("hides the report card in tree view without resetting the shared report", async () => {
    const user = userEvent.setup();
    render(<PipesScreen />);
    expect(screen.getByRole("button", { name: "Open June 2026 live spending report" })).toBeDefined();
    await user.click(screen.getByTestId("mode-toggle"));
    expect(screen.queryByRole("button", { name: "Open June 2026 live spending report" })).toBeNull();
    await user.click(screen.getByTestId("mode-toggle"));
    expect(screen.getByRole("button", { name: "Open June 2026 live spending report" })).toBeDefined();
  });
});
