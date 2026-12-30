// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { colors } from "@/lib/styles";
import userEvent from "@testing-library/user-event";
import { StatisticsRow } from "./StatisticsRow";

vi.mock("@ui/Popover", () => ({
  Popover: ({ visible, children, onClose, testID }: any) =>
    visible ? (
      <div data-testid={testID ?? "popover"}>
        <div data-testid="popover-backdrop" onClick={onClose} />
        {children}
      </div>
    ) : null,
}));

vi.mock("@ui/Icon", async (importOriginal) => ({
  ...await importOriginal<typeof import("@ui/Icon")>(),
  Icon: ({ name, testID, color }: any) => (
    <span data-testid={testID ?? "icon"} data-name={name} data-color={color} />
  ),
}));

const baseProps = {
  createdAt: Date.UTC(2025, 0, 1),
  hasChildren: false,
  fed: 100000,
  spent: 40000,
  monthlySpending: { netSpendingCents: 40000, externallyPaidCents: 0 },
  monthlyFunding: { receivedCents: 0, releasedCents: 0, netCents: 0 },
  capacity: 90000,
};

function renderStatistics(
  overrides: Partial<React.ComponentProps<typeof StatisticsRow>> = {},
) {
  return render(<StatisticsRow {...baseProps} now={Date.now()} {...overrides} />);
}

describe("StatisticsRow", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses current capacity and tracked spending for the remaining amount", async () => {
    const user = userEvent.setup();
    renderStatistics({ fed: 200000, capacity: 90000, spent: 40000 });

    await user.click(
      screen.getByRole("button", { name: "Remaining capacity, 500.00" }),
    );
    expect(
      screen.getByText((_, element) =>
        element?.textContent === "The current capacity is 900.00.",
      ),
    ).toBeDefined();
    expect(screen.getByText((_, element) => element?.textContent ===
      "After 400.00 in currently tracked spending, 500.00 remains. Spending before the last settlement is not included.")).toBeDefined();
    expect(screen.queryByText(/this is not your available balance/)).toBeNull();
  });

  it.each([
    { fed: 100000, spent: 40000, pendingFedAdjustment: 25000, sentence: "Before settlement, the funding balance is 850.00." },
    { fed: 100000, spent: 40000, pendingFedAdjustment: -25000, sentence: "Before settlement, the funding balance is 350.00." },
    { fed: 40000, spent: 40000, pendingFedAdjustment: 0, sentence: "Before settlement, the funding balance is 0.00." },
    { fed: 10000, spent: 40000, pendingFedAdjustment: 5000, sentence: "Before settlement, the funding shortfall is 250.00." },
    { fed: 100000, spent: -40000, sentence: "Before settlement, the funding balance is 1,400.00." },
  ])("shows the pre-settlement balance including pending adjustments: $sentence", async ({ sentence, ...props }) => {
    renderStatistics(props);
    await userEvent.setup().click(screen.getByRole("button", { name: /Remaining capacity,/ }));
    expect(screen.getByText((_, element) => element?.textContent === sentence)).toBeDefined();
  });

  it.each([
    { capacity: 90000, spent: 40000, pendingFedAdjustment: 25000, capacityLabel: "900.00", spentLabel: "400.00", externalLabel: "250.00", simpleLabel: "150.00" },
    { capacity: 10000, spent: 40000, pendingFedAdjustment: -25000, capacityLabel: "100.00", spentLabel: "400.00", externalLabel: "-250.00", simpleLabel: "650.00" },
    { capacity: 10000, spent: -40000, pendingFedAdjustment: -25000, capacityLabel: "100.00", spentLabel: "-400.00", externalLabel: "-250.00", simpleLabel: "-150.00" },
    { capacity: 10000, spent: 0, pendingFedAdjustment: 0, capacityLabel: "100.00", spentLabel: "0.00", externalLabel: "0.00", simpleLabel: "0.00" },
  ])("exposes signed capacity and net spending breakdown: $spentLabel", async ({ capacityLabel, spentLabel, externalLabel, simpleLabel, ...props }) => {
    renderStatistics(props);
    await userEvent.setup().click(screen.getByRole("button", { name: /Remaining capacity,/ }));
    expect(screen.getByRole("img", { name: `Capacity ${capacityLabel}` })).toBeDefined();
    expect(screen.getByRole("img", { name: `Spent ${spentLabel}: paid elsewhere ${externalLabel}, simple ${simpleLabel}` })).toBeDefined();
  });

  it("does not show coverage without a selected donor", () => {
    renderStatistics();
    expect(screen.queryByRole("button", { name: /Possible coverage/ })).toBeNull();
  });

  it("shows a negative remaining capacity amount after exceeding the target", () => {
    renderStatistics({ spent: 100000 });
    expect(screen.getByRole("button", { name: "Remaining capacity, -100.00" })).toBeDefined();
  });

  it("explains unused borrowing limit from current debt, before pending adjustments settle", () => {
    renderStatistics({ capacity: -100000, fed: -30000, spent: 5000, pendingFedAdjustment: 5000 });
    expect(screen.queryByRole("button", { name: /Remaining repayment target/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unused borrowing limit, 650.00" }));
    const details = within(screen.getByTestId("popover"));
    expect(details.getByLabelText("Funding, -300.00")).toBeDefined();
    expect(details.getByLabelText("Tracked spending, 50.00")).toBeDefined();
    expect(details.getByLabelText("Borrowing limit, 1,000.00")).toBeDefined();
    expect(details.getByLabelText("Outstanding debt, 350.00")).toBeDefined();
    expect(details.getByLabelText("Unused borrowing limit, 650.00")).toBeDefined();
    expect(details.getByText(/pending adjustments/i)).toBeDefined();
  });

  it("dismisses the open limit breakdown when capacity becomes zero", () => {
    const now = Date.UTC(2026, 5, 1);
    const { rerender } = renderStatistics({ now, capacity: -100000 });
    fireEvent.click(screen.getByRole("button", { name: /Unused borrowing limit,/ }));
    expect(screen.getByTestId("popover")).toBeDefined();
    rerender(<StatisticsRow {...baseProps} now={now} capacity={0} />);
    expect(screen.queryByTestId("popover")).toBeNull();
    rerender(<StatisticsRow {...baseProps} now={now} />);
    expect(screen.queryByTestId("popover")).toBeNull();
  });

  it("updates the borrowing limit breakdown when the balance crosses the limit", () => {
    const props = { ...baseProps, capacity: -100000, fed: -100000, spent: 0, now: Date.UTC(2026, 5, 1) };
    const { rerender } = render(<StatisticsRow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Unused borrowing limit, 0.00" }));
    rerender(<StatisticsRow {...props} spent={2500} />);
    expect(screen.getByRole("button", { name: "Over borrowing limit, 25.00" })).toBeDefined();
    expect(screen.getByLabelText("Outstanding debt, 1,025.00")).toBeDefined();
    expect(within(screen.getByTestId("popover")).getByLabelText("Over borrowing limit, 25.00")).toBeDefined();
    rerender(<StatisticsRow {...props} fed={5000} />);
    expect(screen.getByRole("button", { name: "Unused borrowing limit, 1,000.00" })).toBeDefined();
    expect(screen.getByLabelText("Outstanding debt, 0.00")).toBeDefined();
  });

  it.each([
    { capacity: 0, receivedCents: 10000, releasedCents: 10000, netCents: 0, net: "0.00", released: "100.00" },
    { capacity: -100000, receivedCents: 10000, releasedCents: 12500, netCents: -2500, net: "-25.00", released: "125.00" },
  ])("breaks down monthly net funding of $net even when movements cancel out", ({ capacity, receivedCents, releasedCents, netCents, net, released }) => {
    renderStatistics({ capacity, monthlyFunding: { receivedCents, releasedCents, netCents } });
    fireEvent.click(screen.getByRole("button", { name: `Monthly net funding, ${net}` }));
    const details = within(screen.getByTestId("popover"));
    expect(details.getByLabelText("Received, 100.00")).toBeDefined();
    expect(details.getByLabelText(`Released, ${released}`)).toBeDefined();
    expect(details.getByLabelText(`Net funding, ${net}`)).toBeDefined();
  });

  it("keeps the boiler funding breakdown open as the report loads and updates", () => {
    const props = { ...baseProps, now: Date.UTC(2026, 6, 1), sourceType: "boiler" as const };
    const { rerender } = render(<StatisticsRow {...props} monthlyFunding={undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Monthly net funding, Loading" }));
    expect(screen.getByText("Loading monthly funding…")).toBeDefined();
    expect(screen.queryByLabelText(/Received,/)).toBeNull();

    rerender(<StatisticsRow {...props} />);
    expect(screen.getByLabelText("Net funding, 0.00")).toBeDefined();
    expect(screen.getByLabelText("Received, 0.00")).toBeDefined();

    rerender(<StatisticsRow {...props} monthlyFunding={{ receivedCents: 15000, releasedCents: 5000, netCents: 10000 }} />);
    expect(screen.getByLabelText("Net funding, +100.00")).toBeDefined();
    expect(screen.getByLabelText("Received, 150.00")).toBeDefined();
    expect(screen.getByLabelText("Released, 50.00")).toBeDefined();
  });

  it.each([
    { fed: 27500, title: "Daily allowance", value: "8.33", advice: "spend about 8.33" },
    { fed: -7500, title: "Daily repayment", value: "-8.33", advice: "repay about 8.33" },
    { fed: 10000, title: "Daily allowance", value: "0.00", advice: "no balance" },
  ])("shows $title from the live balance while monthly data loads ($fed)", ({ fed, title, value, advice }) => {
    renderStatistics({
      fed,
      spent: 10000,
      pendingFedAdjustment: 5000,
      now: Date.UTC(2026, 5, 10),
      monthlySpending: undefined,
      hasChildren: true,
      rule: "cron",
      cronNextDate: Date.UTC(2026, 5, 13, 5),
    });
    fireEvent.click(screen.getByRole("button", { name: `${title}, ${value}` }));
    const details = screen.getByTestId("popover").textContent;
    expect(details).toContain(advice);
    expect(details).toContain("21 days");
    expect(details).toContain("includes all children");
    expect(details).toContain("Pending adjustments");
  });

  it("keeps the direction of sub-cent daily repayment and net refunds", () => {
    renderStatistics({
      fed: -2,
      spent: -1,
      capacity: 0,
      monthlySpending: { netSpendingCents: -1, externallyPaidCents: 0 },
      now: Date.UTC(2026, 5, 10),
    });
    fireEvent.click(screen.getByRole("button", { name: "Daily repayment, <0.01 owed" }));
    expect(screen.getByTestId("popover").textContent).toContain("repay less than 0.01 per day");
    expect(screen.getByRole("button", { name: "Daily net spending, <0.01 refunded" })).toBeDefined();
  });

  it("stops daily guidance at midnight UTC on the execution date", () => {
    const props = { ...baseProps, rule: "self_destruct" as const, cronNextDate: Date.UTC(2026, 6, 2, 5) };
    const { rerender } = render(<StatisticsRow {...props} now={Date.UTC(2026, 5, 30, 1)} />);
    expect(screen.getByRole("button", { name: "Days left, 2" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Daily allowance, 300.00" }));
    rerender(<StatisticsRow {...props} now={Date.UTC(2026, 6, 2, 0)} />);
    expect(screen.getByRole("button", { name: "Days left, 0" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Daily allowance, Due" })).toBeDefined();
    expect(screen.getByTestId("popover").textContent).toContain("period has ended");
    fireEvent.click(screen.getByRole("button", { name: "Days left, 0" }));
    expect(screen.getByTestId("popover").textContent).toContain("due to self-destroy");
  });

  it("updates the period average and projection from the screen clock while open", () => {
    const props = { ...baseProps, spent: 0, monthlySpending: { netSpendingCents: 45000, externallyPaidCents: 0 } };
    const { rerender } = render(<StatisticsRow {...props} now={Date.UTC(2026, 6, 15)} />);
    fireEvent.click(screen.getByRole("button", { name: "Daily net spending, 30.00" }));
    const details = screen.getByTestId("popover");
    expect(details.textContent).toContain("30.00 per day over 15 days");
    expect(details.textContent).toContain("Projected net spending for this period is 930.00.");
    expect(details.textContent).not.toContain("capacity");

    rerender(<StatisticsRow {...props} now={Date.UTC(2026, 6, 16)} />);
    expect(screen.getByRole("button", { name: "Daily net spending, 28.13" })).toBeDefined();
    expect(details.textContent).toContain("28.13 per day over 16 days");
    expect(details.textContent).toContain("871.88");
  });

  it("uses the creation day for a new parent and keeps refunds negative", () => {
    renderStatistics({
      createdAt: Date.UTC(2026, 6, 11),
      now: Date.UTC(2026, 6, 20),
      monthlySpending: { netSpendingCents: -20000, externallyPaidCents: 0 },
      hasChildren: true,
      rule: "cron",
    });
    fireEvent.click(screen.getByRole("button", { name: "Daily net spending, -20.00" }));
    expect(screen.getByTestId("popover").textContent).toContain("Projected net spending for this period is -420.00.");
  });

  it("shows loading for incomplete history and unavailable for an unknown period", () => {
    const now = Date.UTC(2026, 6, 15);
    const { rerender } = renderStatistics({ now, monthlySpending: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Daily net spending, Loading" }));
    expect(screen.getByText("Loading monthly spending…")).toBeDefined();

    rerender(<StatisticsRow {...baseProps} now={now} rule="cron" cronNextDate={Date.UTC(2026, 6, 16)} />);
    expect(screen.getByRole("button", { name: "Daily net spending, Unavailable" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Daily allowance, 600.00" })).toBeDefined();
    expect(screen.getByTestId("popover").textContent).toContain("period dates");
    rerender(<StatisticsRow {...baseProps} now={now} rule="cron" />);
    expect(screen.getByRole("button", { name: "Daily allowance, Unavailable" })).toBeDefined();
    expect(screen.queryByText(/Projected net spending/)).toBeNull();
  });

  it("keeps the average when the projection exceeds the supported range", () => {
    renderStatistics({
      rule: "cron",
      balancePeriodStart: Date.UTC(2026, 6, 1),
      cronNextDate: Date.UTC(2026, 7, 1),
      now: Date.UTC(2026, 6, 1),
      spent: 400000000000000,
    });
    fireEvent.click(screen.getByRole("button", { name: "Daily net spending, 4,000,000,000,000.00" }));
    expect(screen.getByTestId("popover").textContent).toContain("Projection unavailable");
  });

  it.each([
    { spent: -10000, progress: "-50.00", today: "50.00 behind" },
    { spent: -15000, progress: "0.00", today: "on target" },
    { spent: -20000, progress: "50.00", today: "50.00 ahead" },
  ])("compares spending of $spent with a negative period budget", ({ spent, progress, today }) => {
    renderStatistics({
      fed: -30000,
      spent,
      monthlySpending: { netSpendingCents: spent, externallyPaidCents: 0 },
      now: Date.UTC(2026, 5, 15),
    });
    fireEvent.click(screen.getByRole("button", { name: `Repayment progress, ${progress}` }));
    const details = screen.getByTestId("popover").textContent;
    expect(details).toContain("10.00 per day");
    expect(details).toContain("150.00 through today");
    expect(details).toContain(today);
    expect(details).toContain("Funding changes");
    expect(details).not.toContain("used up this period");
  });

  it.each([
    { spent: -500, direction: "behind" },
    { spent: -501, direction: "ahead" },
  ])("shows the direction of a half-cent repayment gap ($direction)", ({ spent, direction }) => {
    renderStatistics({
      fed: -1001,
      spent,
      monthlySpending: { netSpendingCents: spent, externallyPaidCents: 0 },
      now: Date.UTC(2026, 5, 15),
    });
    const chip = screen.getByRole("button", { name: /Repayment progress,/ });
    fireEvent.click(chip);
    expect(screen.getByTestId("popover").textContent).toContain(`less than 0.01 ${direction}`);
    expect(chip.textContent).toBe(`<0.01 ${direction}`);
  });

  it("shows refunds minus expenses for a zero budget even with positive capacity", () => {
    renderStatistics({
      fed: 0,
      spent: -20000,
      monthlySpending: { netSpendingCents: -20000, externallyPaidCents: 0 },
      now: Date.UTC(2026, 6, 20),
    });
    fireEvent.click(screen.getByRole("button", { name: "Refunds minus expenses, 200.00" }));
    expect(screen.getByTestId("popover").textContent).toContain("budget of zero");
    expect(screen.getByRole("button", { name: "Daily allowance, 16.67" })).toBeDefined();
  });

  it("explains the day-ten allowance and recovery before and after an external expense settles", () => {
    const props = {
      ...baseProps,
      fed: 30000,
      spent: 12500,
      capacity: 0,
      pendingFedAdjustment: 5000,
      monthlySpending: { netSpendingCents: 12500, externallyPaidCents: 5000 },
      now: Date.UTC(2026, 5, 10),
    };
    const { rerender } = render(<StatisticsRow {...props} />);
    expect(screen.getByRole("button", { name: "Daily allowance, 8.33" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Accumulated allowance, -25.00" }));
    const details = screen.getByTestId("popover");
    expect(details.textContent).toContain("300.00");
    expect(details.textContent).toContain("10.00 per day");
    expect(details.textContent).toContain("100.00 through today");
    expect(details.textContent).toContain("10 of 30 days");
    expect(details.textContent).toContain("125.00");
    expect(details.textContent).toContain("positive again in 3 days");
    rerender(<StatisticsRow {...props} fed={22500} spent={0} pendingFedAdjustment={0} />);
    expect(screen.getByRole("button", { name: "Daily allowance, 10.71" })).toBeDefined();
    expect(details.textContent).toContain("-25.00");
    expect(details.textContent).toContain("positive again in 3 days");
  });

  it("keeps full progress on the due date even with no monthly history", () => {
    const props = {
      ...baseProps,
      monthlySpending: undefined,
      rule: "self_destruct" as const,
      now: Date.UTC(2026, 6, 2),
      cronNextDate: Date.UTC(2026, 6, 2, 5),
    };
    const { rerender } = render(<StatisticsRow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Accumulated allowance, Unavailable" }));
    expect(screen.getByTestId("popover").textContent).toContain("period dates");
    rerender(<StatisticsRow {...props} balancePeriodStart={Date.UTC(2026, 5, 29)} />);
    expect(screen.getByTestId("popover").textContent).toContain("600.00");
    expect(screen.getByRole("button", { name: "Daily net spending, 133.33" })).toBeDefined();
  });

  it("keeps accumulated allowance loading until the monthly spending total is ready", () => {
    renderStatistics({ monthlySpending: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Accumulated allowance, Loading" }));
    expect(screen.getByText("Loading monthly spending…")).toBeDefined();
    expect(screen.queryByText(/accumulated allowance|positive again|used up this period/)).toBeNull();
  });

  it.each([
    { spent: 50000, amount: "-50.00", color: colors.errorMuted },
    { spent: 40000, amount: "50.00", color: colors.primaryMuted },
    { spent: 45000, amount: "0.00", color: colors.primaryMuted },
    { spent: undefined, amount: "Loading", color: colors.text },
  ])("colors the accumulated allowance chip for $amount", ({ spent, amount, color }) => {
    renderStatistics({
      fed: 90000,
      spent: spent ?? 0,
      monthlySpending: spent === undefined ? undefined : { netSpendingCents: spent, externallyPaidCents: 0 },
      now: Date.UTC(2026, 5, 15),
    });
    const chip = screen.getByRole("button", { name: `Accumulated allowance, ${amount}` });
    expect(within(chip).getByTestId("icon").getAttribute("data-color")).toBe(color);
  });

  it.each([
    { now: "2026-07-01T00:30:00Z", fed: 31000, spent: 0, amount: "10.00", recovery: null },
    { now: "2028-02-29T23:30:00Z", fed: 29000, spent: 0, amount: "290.00", recovery: null },
    { now: "2026-06-15T12:00:00Z", fed: 100, spent: 0, amount: "0.50", recovery: null },
    { now: "2026-06-15T12:00:00Z", fed: 90000, spent: -1000, amount: "460.00", recovery: null },
    { now: "2026-06-15T12:00:00Z", fed: 90000, spent: 45000, amount: "0.00", recovery: null },
    { now: "2026-06-15T12:00:00Z", fed: 90000, spent: 48000, amount: "-30.00", recovery: "2 days" },
    { now: "2026-06-29T12:00:00Z", fed: 90000, spent: 89000, amount: "-20.00", recovery: "1 day" },
    { now: "2026-06-29T12:00:00Z", fed: 90000, spent: 90000, amount: "-30.00", recovery: "never" },
    { now: "2026-06-30T12:00:00Z", fed: 90000, spent: 90001, amount: "-0.01", recovery: "never" },
    { now: "2026-06-15T12:00:00Z", fed: 0, spent: 1, amount: "-0.01", recovery: null },
    { now: "2026-06-15T12:00:00Z", fed: 0, spent: 0, amount: "0.00", recovery: null },
  ])("shows accumulated allowance $amount with recovery $recovery at $now", ({ now, amount, recovery, fed, spent }) => {
    renderStatistics({ fed, spent, monthlySpending: { netSpendingCents: spent, externallyPaidCents: 0 }, now: Date.parse(now) });
    fireEvent.click(screen.getByRole("button", { name: `${fed === 0 ? "Refunds minus expenses" : "Accumulated allowance"}, ${amount}` }));
    if (recovery === "never") {
      expect(screen.getByText("You’ve used up this period’s allowance. It won’t recover before the period ends.")).toBeDefined();
      expect(screen.queryByText(/positive again/)).toBeNull();
    } else if (recovery) {
      expect(screen.getByText(`Assuming no further spending, this value will be positive again in ${recovery}.`)).toBeDefined();
      expect(screen.queryByText(/used up this period/)).toBeNull();
    } else {
      expect(screen.queryByText(/positive again|used up this period/)).toBeNull();
    }
  });

  it("uses accessible icon-only chips and removes StM", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 6, 15, 12));
    renderStatistics();

    expect(
      screen.getByRole("button", { name: "Remaining capacity, 500.00" }),
    ).toBeDefined();
    expect(
      screen.getByRole("button", {
        name: "Daily net spending, 26.67",
      }),
    ).toBeDefined();
    expect(screen.queryByText(/L2S:|StM:|StMpD:/)).toBeNull();
  });

  it("hides boiler remaining capacity and presents growth as a statistic", () => {
    renderStatistics({
      fed: 150000,
      spent: 0,
      capacity: 0,
      sourceType: "boiler",
      contributedFed: 100000,
    });

    expect(screen.queryByRole("button", { name: /Remaining capacity/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Growth, +50%" })).toBeDefined();
    expect(screen.getByTestId("boiler-growth-chip").textContent).toBe("+50%");
  });

  it.each([
    [
      25000,
      "+250.00",
      "Paid elsewhere",
      "Expenses were added and counted towards this pipe’s spending budget, but actual funding was taken from somewhere else.",
    ],
    [
      -25000,
      "-250.00",
      "Refunded elsewhere",
      "Refunds were added and reduced this pipe’s spending, but actual funding was received somewhere else.",
    ],
  ])(
    "keeps an external adjustment of %s out of remaining capacity and explains it",
    async (pendingFedAdjustment, displayValue, title, description) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 9, 5, 12));
      const user = userEvent.setup();
      renderStatistics({ pendingFedAdjustment });

      expect(
        screen.getByRole("button", { name: "Remaining capacity, 500.00" }),
      ).toBeDefined();
      const adjustment = screen.getByRole("button", { name: `${title}, ${displayValue}` });
      expect(adjustment.textContent).toBe(displayValue);
      await user.click(adjustment);
      expect(screen.getByText(new RegExp(title))).toBeDefined();
      expect(screen.queryByText("Next rule run")).toBeNull();
      expect(screen.queryByText("Funding adjustment")).toBeNull();
      const direction = pendingFedAdjustment > 0 ? "adds" : "subtracts";
      expect(screen.getByText((_, element) => element?.textContent ===
        `The settlement calculation ${direction} 250.00 before checking for a funding shortfall.`)).toBeDefined();
      expect(screen.getByText(description)).toBeDefined();
    },
  );

  it("hides the external adjustment when payments and refunds net to zero", () => {
    renderStatistics({ pendingFedAdjustment: 0 });
    expect(screen.queryByTestId("external-adjustment-chip")).toBeNull();
  });

  it("shows positive boiler growth with an explanation", async () => {
    const user = userEvent.setup();
    renderStatistics({
      fed: 150000,
      spent: 0,
      sourceType: "boiler",
      contributedFed: 100000,
    });

    await user.click(screen.getByTestId("boiler-growth-chip"));
    expect(
      screen.getByText(
        "This pipe has received 1,000.00 value, but now holds 1,500.00, meaning it has grown +50%.",
      ),
    ).toBeDefined();
  });

  it("shows negative and unavailable boiler growth", () => {
    const { rerender } = renderStatistics({
      fed: 75000,
      spent: 0,
      sourceType: "boiler",
      contributedFed: 100000,
    });
    expect(screen.getByRole("button", { name: "Growth, -25%" })).toBeDefined();

    rerender(
      <StatisticsRow
        {...baseProps}
        now={Date.now()}
        fed={10000}
        spent={0}
        sourceType="boiler"
        contributedFed={0}
      />,
    );
    expect(screen.getByRole("button", { name: "Growth, N/A" })).toBeDefined();
  });

  it("keeps the active statistic open across budget changes and respects dismissal", () => {
    const now = Date.UTC(2026, 5, 15);
    const { rerender } = renderStatistics({ now, fed: -30000 });
    fireEvent.click(screen.getByRole("button", { name: /Repayment progress,/ }));
    expect(screen.getByTestId("popover").textContent).toContain("Repayment progress");

    rerender(<StatisticsRow {...baseProps} now={now} />);
    expect(screen.getByTestId("popover").textContent).toContain("Accumulated allowance");
    fireEvent.click(screen.getByTestId("popover-backdrop"));
    rerender(<StatisticsRow {...baseProps} now={now} fed={-30000} />);
    expect(screen.queryByTestId("popover")).toBeNull();
  });

  it("closes a stat popover on backdrop tap", async () => {
    const user = userEvent.setup();
    renderStatistics();
    await user.click(
      screen.getByRole("button", { name: "Remaining capacity, 500.00" }),
    );
    expect(screen.getByText(/Remaining capacity:/)).toBeDefined();
    await user.click(screen.getByTestId("popover-backdrop"));
    expect(screen.queryByText(/Remaining capacity:/)).toBeNull();
  });

  it("renders days left for cron pipes and clamps past dates to zero", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 6, 6, 12));
    const { rerender } = renderStatistics({ rule: "cron", cronNextDate: Date.UTC(2026, 6, 13, 12) });
    expect(screen.getByText("7")).toBeDefined();

    rerender(<StatisticsRow {...baseProps} now={Date.now()} rule="cron" cronNextDate={Date.UTC(2026, 6, 1, 12)} />);
    expect(screen.getByText("0")).toBeDefined();
  });

  it.each([
    { rule: "cron", days: 7, event: "settle", date: "Jul 13, 2026" },
    { rule: "self_destruct", days: 7, event: "self-destroy", date: "Jul 13, 2026" },
    { rule: "cron", days: 1, event: "settle", date: "Jul 7, 2026" },
    { rule: "self_destruct", days: 0, event: "self-destroy", date: "Jul 6, 2026" },
  ] as const)("explains the $rule event in $days days with its date", ({ rule, days, event, date }) => {
    const now = Date.UTC(2026, 6, 6, 5);
    renderStatistics({ now, rule, cronNextDate: now + days * 86400000 });
    fireEvent.click(screen.getByRole("button", { name: `Days left, ${days}` }));
    const details = screen.getByTestId("popover").textContent;
    expect(details).toContain(event);
    expect(details).toContain(`${date} UTC`);
    if (days > 0) expect(details).toContain(`in ${days} ${days === 1 ? "day" : "days"}`);
  });

  it("renders no days-left chip for unscheduled pipes", () => {
    renderStatistics();
    const timerIcon = screen
      .queryAllByTestId("icon")
      .find((icon) => icon.getAttribute("data-name") === "timer-outline");
    expect(timerIcon).toBeUndefined();
  });
});
