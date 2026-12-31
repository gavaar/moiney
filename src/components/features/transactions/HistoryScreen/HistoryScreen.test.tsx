// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryScreen } from "./HistoryScreen";

const mocks = vi.hoisted(() => ({
  renderHistoryFeed: vi.fn(),
}));

vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("@features/app/AppScreenHeader", () => ({
  AppScreenHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@features/transactions/history/MixedHistoryFeed/MixedHistoryFeed", () => ({
  MixedHistoryFeed: ({ filters }: any) => {
    mocks.renderHistoryFeed(filters);
    return <div data-testid="history-list" />;
  },
}));
vi.mock("@features/pipes/context/PipeCatalogContext", () => {
  const allPipes = [
    { id: "parent", name: "Household", icon: "home" },
    { id: "groceries", name: "Groceries", icon: "cart", parentId: "parent" },
    { id: "coffee", name: "Coffee", icon: "coffee" },
  ];
  return {
    PipeCatalogProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    usePipeCatalog: () => ({
      allPipes,
      childrenByParent: new Map([["parent", [allPipes[1]]]]),
    }),
  };
});
vi.mock("@ui/Input", async importOriginal => {
  const actual = await importOriginal<typeof import("@ui/Input")>();
  return {
  Input: (props: any) => {
    const label = props.accessibilityLabel ?? props.label;
    if (props.type === "text") {
      return (
        <input
          aria-label={label}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
        />
      );
    }
    if (props.type === "date") {
      return (
        <button
          aria-label={label}
          data-value={props.value?.toISOString() ?? ""}
          onClick={() =>
            props.onChange(
              new Date(Date.UTC(2026, label === "From date" ? 0 : 1, 1, 12)),
            )
          }
        />
      );
    }
    return <actual.Input {...props} />;
  },
};
});
vi.mock("@ui/Button", () => ({
  Button: ({ title, accessibilityLabel, onPress }: any) => (
    <button aria-label={accessibilityLabel} onClick={onPress}>
      {title}
    </button>
  ),
}));

describe("HistoryScreen filters", () => {
  beforeEach(() => {
    mocks.renderHistoryFeed.mockReset();
  });

  it("limits activity to manual, automatic or all allocations and clears the selection", async () => {
    render(<HistoryScreen />);
    const activity = () => screen.getByRole("button", { name: "Activity" });
    expect(activity().textContent).toContain("All activity");
    const modes = { manual: "Manual allocations", automatic: "Automatic allocations", all: "All allocations" };
    for (const [mode, label] of Object.entries(modes)) {
      await userEvent.click(activity());
      await userEvent.click(screen.getByText(label));
      expect(activity().textContent).toContain(label);
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({ fromDate: expect.any(Number), allocations: mode });
    }
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(activity().textContent).toContain("All activity");
    expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({});
  });

  it("keeps the previous history for an inverted date range and updates immediately once fixed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 2, 1));
    try {
      render(<HistoryScreen />);

      fireEvent.click(screen.getByRole("button", { name: "To date" }));
      expect(screen.getByRole("alert").textContent).toBe("From date must not be after to date.");
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({ fromDate: Date.UTC(2026, 2, 1) });

      fireEvent.click(screen.getByRole("button", { name: "From date" }));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({
        fromDate: Date.UTC(2026, 0, 1),
        toDate: Date.UTC(2026, 1, 1, 23, 59, 59, 999),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("debounces title edits for 1000 ms while date changes use the last settled title", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 0, 15));
    try {
      render(<HistoryScreen />);
      const title = screen.getByRole("textbox", { name: "Title contains" });
      fireEvent.change(title, { target: { value: "Tea" } });
      act(() => vi.advanceTimersByTime(1000));
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({ fromDate: Date.UTC(2026, 0, 1), title: "tea" });

      fireEvent.change(title, { target: { value: "Cof" } });
      act(() => vi.advanceTimersByTime(500));
      fireEvent.change(title, { target: { value: " Coffee " } });
      fireEvent.blur(title);
      fireEvent.click(screen.getByRole("button", { name: "To date" }));
      act(() => vi.advanceTimersByTime(999));
      const dates = { fromDate: Date.UTC(2026, 0, 1), toDate: Date.UTC(2026, 1, 1, 23, 59, 59, 999) };
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({ ...dates, title: "tea" });

      act(() => vi.advanceTimersByTime(1));
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({ ...dates, title: "coffee" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears every active filter immediately and discards a pending title", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 0, 15));
    try {
      render(<HistoryScreen />);
      const title = screen.getByRole<HTMLInputElement>("textbox", { name: "Title contains" });
      fireEvent.change(title, { target: { value: "Tea" } });
      act(() => vi.advanceTimersByTime(1000));
      fireEvent.click(screen.getByRole("button", { name: "To date" }));
      fireEvent.change(title, { target: { value: "Coffee" } });
      fireEvent.click(screen.getByRole("button", { name: "Pipes" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Groceries" }));
      fireEvent.click(screen.getByTestId("modal-backdrop"));
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({
        fromDate: Date.UTC(2026, 0, 1),
        toDate: Date.UTC(2026, 1, 1, 23, 59, 59, 999),
        pipeIds: ["groceries"],
        title: "tea",
      });

      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({});
      expect(title.value).toBe("");
      expect(screen.getByRole("button", { name: "From date" }).getAttribute("data-value")).toBe("");
      expect(screen.getByRole("button", { name: "To date" }).getAttribute("data-value")).toBe("");
      expect(screen.getByRole("button", { name: "Pipes" }).textContent).toBe("Any pipe");
      expect(screen.queryByRole("button", { name: "Apply filters" })).toBeNull();

      act(() => vi.advanceTimersByTime(1000));
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({});
    } finally {
      vi.useRealTimers();
    }
  });

  it("commits the final pipe selection when the picker closes, including collapsed children", async () => {
    render(<HistoryScreen />);
    await userEvent.click(screen.getByRole("button", { name: "Pipes" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Household" }));
    expect(screen.getByRole("checkbox", { name: "Groceries" }).getAttribute("aria-checked")).toBe("false");
    await userEvent.click(screen.getByRole("checkbox", { name: "Groceries" }));
    await userEvent.click(screen.getByRole("button", { name: "Collapse Household" }));
    expect(screen.queryByRole("checkbox", { name: "Groceries" })).toBeNull();
    expect(screen.getByLabelText("1 selected inside")).toBeTruthy();
    expect(mocks.renderHistoryFeed.mock.calls.at(-1)?.[0].pipeIds).toBeUndefined();
    await userEvent.click(screen.getByTestId("modal-backdrop"));
    expect(mocks.renderHistoryFeed.mock.calls.at(-1)?.[0].pipeIds).toEqual(["parent", "groceries"]);
  });

  it("advances the untouched default filter and date control across UTC month rollover", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 0, 31, 23, 59));
    try {
      render(<HistoryScreen />);
      expect(mocks.renderHistoryFeed.mock.calls.at(-1)?.[0]).toEqual({ fromDate: Date.UTC(2026, 0, 1) });

      act(() => vi.advanceTimersByTime(2 * 60 * 1000));

      expect(mocks.renderHistoryFeed.mock.calls.at(-1)?.[0]).toEqual({ fromDate: Date.UTC(2026, 1, 1) });
      expect(screen.getByRole("button", { name: "From date" }).getAttribute("data-value"))
        .toBe(new Date(Date.UTC(2026, 1, 1)).toISOString());
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not restore the default filter after Clear when UTC month rolls over", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 0, 31, 23, 59));
    try {
      render(<HistoryScreen />);
      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

      act(() => vi.advanceTimersByTime(2 * 60 * 1000));

      expect(mocks.renderHistoryFeed.mock.calls.at(-1)?.[0]).toEqual({});
      expect(screen.getByRole("button", { name: "From date" }).getAttribute("data-value")).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the default advancing when the first date edit is invalid", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 2, 31, 23, 59));
    try {
      render(<HistoryScreen />);
      fireEvent.click(screen.getByRole("button", { name: "To date" }));
      expect(screen.getByRole("alert")).toBeTruthy();

      act(() => vi.advanceTimersByTime(2 * 60 * 1000));
      const april = Date.UTC(2026, 3, 1);
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({ fromDate: april });
      expect(screen.getByRole("button", { name: "From date" }).getAttribute("data-value"))
        .toBe(new Date(april).toISOString());
      expect(screen.getByRole("alert")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "From date" }));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(mocks.renderHistoryFeed).toHaveBeenLastCalledWith({
        fromDate: Date.UTC(2026, 0, 1),
        toDate: Date.UTC(2026, 1, 1, 23, 59, 59, 999),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("preserves effective filters when the UTC month changes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 0, 31, 23, 59));
    try {
      render(<HistoryScreen />);
      fireEvent.change(screen.getByRole("textbox", { name: "Title contains" }), { target: { value: "Coffee" } });
      act(() => vi.advanceTimersByTime(1000));

      act(() => vi.advanceTimersByTime(2 * 60 * 1000));

      expect(mocks.renderHistoryFeed.mock.calls.at(-1)?.[0]).toEqual({
        fromDate: Date.UTC(2026, 0, 1), title: "coffee",
      });
      expect(screen.getByRole("button", { name: "From date" }).getAttribute("data-value"))
        .toBe(new Date(Date.UTC(2026, 0, 1)).toISOString());
    } finally {
      vi.useRealTimers();
    }
  });
});
