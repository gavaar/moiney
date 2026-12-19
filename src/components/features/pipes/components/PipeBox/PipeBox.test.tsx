// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PipeBox } from "./PipeBox";

vi.mock("@ui/ProgressRing", () => ({
  ProgressRing: ({ progress }: { progress: number }) => <meter min={0} max={1} value={progress} aria-label="Rule progress" />,
}));

describe("PipeBox", () => {
  const baseProps = {
    name: "Groceries",
    icon: "cart-outline",
    description: "Food and household items",
    priority: 0,
    capacity: 150000,
    fed: 100000,
    spent: 50000,
    showPriority: true,
  };

  it("renders feed name", () => {
    render(<PipeBox {...baseProps} />);
    expect(screen.getByText("Groceries")).toBeDefined();
  });

  it("renders summary text with spent, fed, and capacity", () => {
    render(<PipeBox {...baseProps} />);
    expect(screen.getByText("500.00 / 1,000.00")).toBeDefined();
  });

  it("calls onPress when tapped", async () => {
    const user = userEvent.setup();
    const onPress = vi.fn();
    render(<PipeBox {...baseProps} onPress={onPress} />);
    await user.click(screen.getByText("Groceries"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("opens options on a held pipe without selecting it", async () => {
    const onLongPress = vi.fn();
    const onPress = vi.fn();
    render(<PipeBox {...baseProps} onPress={onPress} onLongPress={onLongPress} />);
    const pipe = screen.getByRole("button", { name: "Groceries" });
    const touch = { identifier: 1, clientX: 10, clientY: 10, pageX: 10, pageY: 10, target: pipe };
    fireEvent.touchStart(pipe, { touches: [touch], changedTouches: [touch] });
    await waitFor(() => expect(onLongPress).toHaveBeenCalledTimes(1), { timeout: 1200 });
    fireEvent.touchEnd(pipe, { changedTouches: [{ identifier: 1, pageX: 10, pageY: 10 }] });
    expect(onPress).not.toHaveBeenCalled();
  });

  it("renders with zero capacity, fed, and spent", () => {
    render(
      <PipeBox
        {...baseProps}
        capacity={0}
        fed={0}
        spent={0}
      />,
    );
    expect(screen.getByText("0.00")).toBeDefined();
  });
  it.each([
    { spent: 75000, progress: 0.5 },
    { spent: 200000, progress: 1 },
  ])("shows overflow progress for $spent cents spent", ({ spent, progress }) => {
    render(<PipeBox {...baseProps} kind="spend_overflow" spent={spent} />);
    expect(screen.getByRole("meter", { name: "Rule progress" })).toHaveProperty("value", progress);
  });

  it.each([
    { now: Date.UTC(2026, 6, 6, 5), nextDate: Date.UTC(2026, 6, 10, 5), progress: 0.5 },
    { now: Date.UTC(2026, 6, 10, 6), nextDate: Date.UTC(2026, 6, 10, 5), progress: 1 },
    { now: Date.UTC(2026, 6, 10, 5), nextDate: Date.UTC(2026, 6, 17, 5), progress: 0 },
  ])("shows timed rule progress of $progress for the current interval", ({ now, nextDate, progress }) => {
    render(
      <PipeBox
        {...baseProps}
        kind="cron"
        now={now}
        cronNextDate={nextDate}
        cronInterval={{ interval: 7, unit: "days" }}
      />,
    );
    expect(Number(screen.getByRole("meter", { name: "Rule progress" }).getAttribute("value"))).toBeCloseTo(progress);
  });

  it("keeps the self-destruct countdown visible during deletion", () => {
    const end = Date.UTC(2026, 8, 21, 5);
    render(
      <PipeBox
        {...baseProps}
        kind="self_destruct"
        now={end + 1}
        cronNextDate={end}
        cronInterval={{ interval: 1, unit: "days" }}
        editDisabled
      />,
    );
    expect(screen.getByRole("meter", { name: "Rule progress" })).toHaveProperty("value", 1);
  });

});
