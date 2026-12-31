// @vitest-environment jsdom
import type { Id } from "@convex/_generated/dataModel";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SettlementDetailsModal } from "./SettlementDetailsModal";
import { event, coverage } from "../../settlement.test-fixtures";
import { colors } from "@/lib/styles";

vi.mock("@expo/vector-icons", () => {
  const FontIcon = ({ name, color }: { name: string; color: string }) => <span data-testid={`icon-${name}`} data-color={color} />;
  return { Ionicons: FontIcon, MaterialCommunityIcons: FontIcon, MaterialIcons: FontIcon };
});
vi.mock("react-native-svg", () => vi.importActual<typeof import("react-native-svg")>("react-native-svg/src/elements.web.ts"));

it.each(["settlement", "settlement_coverage"] as const)("uses warning only for coverage-symbol shields in %s details", type => {
  render(<SettlementDetailsModal event={{ ...event, type, icon: "shield", coverage }} onClose={() => {}} />);
  expect(screen.getByLabelText(`20.00 covered ${type === "settlement" ? "by" : "for"} Safety net`)).toBeTruthy();
  expect(screen.getAllByTestId("icon-shield").map(icon => icon.getAttribute("data-color")))
    .toEqual([colors.muted, colors.warning, colors.muted]);
});

it("shows original capacity/spending, coverage, uncovered funding, and signed outcome amounts", () => {
  render(<SettlementDetailsModal event={{ ...event, coverage }} onClose={() => {}} />);
  expect(screen.getByText("Before settlement")).toBeTruthy();
  expect(screen.getByText("After settlement")).toBeTruthy();
  expect(screen.getByText("Manually settled")).toBeTruthy();
  expect(screen.queryByText(/Configured rule/)).toBeNull();
  expect(screen.queryByLabelText(/Funding change for/)).toBeNull();
  expect(screen.getByLabelText("Capacity before settlement: 40.00")).toBeTruthy();
  expect(screen.getByLabelText("Funding before settlement: 40.00")).toBeTruthy();
  expect(screen.getByLabelText("Spent before settlement: 70.00")).toBeTruthy();
  expect(screen.getByText("Covered by")).toBeTruthy();
  expect(screen.getByLabelText("20.00 covered by Safety net")).toBeTruthy();
  expect(screen.getByText("Safety net")).toBeTruthy();
  expect(screen.getByLabelText("Remaining shortfall: 5.00")).toBeTruthy();
  expect(screen.getByLabelText("Paid from elsewhere: 5.00")).toBeTruthy();
  expect(screen.getByLabelText("Leftover funding: -5.00")).toBeTruthy();
  expect(screen.getByLabelText("New capacity: 30.00")).toBeTruthy();
});

it.each([
  { spent: 3000, amountCents: 500, displayed: "+5.00", retained: 1000, leftover: "10.00", coverage: undefined },
  { spent: 7000, amountCents: -500, displayed: "-5.00", retained: 0, leftover: "0.00", coverage },
])("shows the recorded $displayed change to parent funding separately from the child balance", ({
  spent, amountCents, displayed, retained, leftover, coverage: applied,
}) => {
  render(<SettlementDetailsModal event={{
    ...event,
    type: "settlement",
    before: { ...event.before, spent },
    after: { ...event.after, capacity: 1000, fed: retained },
    coverage: applied,
    parentTransfer: { pipeId: "parent" as Id<"pipes">, name: "Household", icon: "wallet", amountCents },
  }} onClose={() => {}} />);
  expect(screen.getByLabelText(`Funding change for Household: ${displayed}`)).toBeTruthy();
  expect(screen.getByText(displayed)).toBeTruthy();
  expect(screen.getByLabelText(`Leftover funding: ${leftover}`)).toBeTruthy();
});

it("omits a cleared shortfall and distinguishes pending refunds from external payments", () => {
  render(<SettlementDetailsModal event={{
    ...event,
    before: { ...event.before, fed: 4500, pendingFedAdjustment: -500 },
    after: { ...event.after, fed: 0 },
    coverage: { ...coverage, amountCents: 3000, before: { ...coverage.before, spent: 3000 } }
  }} onClose={() => {}} />);
  expect(screen.queryByLabelText(/Remaining shortfall/)).toBeNull();
  expect(screen.queryByLabelText(/Paid from elsewhere/)).toBeNull();
  expect(screen.getByLabelText("Refunded elsewhere: 5.00")).toBeTruthy();
});

it("shows outstanding debt even when spending is zero", () => {
  render(<SettlementDetailsModal event={{
    ...event,
    before: { capacity: -5000, fed: -1500, spent: 0, pendingFedAdjustment: 0 },
    after: { capacity: -5000, fed: -1500, spent: 0, pendingFedAdjustment: 0 },
  }} onClose={() => {}} />);
  expect(screen.getByLabelText("Capacity before settlement: -50.00")).toBeTruthy();
  expect(screen.getByLabelText("Remaining shortfall: 15.00")).toBeTruthy();
});

it("presents the donor mirror as coverage, not a second settlement of the donor", () => {
  render(<SettlementDetailsModal event={{
    ...event,
    type: "settlement_coverage",
    parentTransfer: { pipeId: "parent" as Id<"pipes">, name: "Household", icon: "wallet", amountCents: -500 },
    name: "Safety net",
    icon: "shield",
    before: { capacity: 6000, fed: 6000, spent: 2000, pendingFedAdjustment: 0 },
    after: { capacity: 6000, fed: 6000, spent: 4000, pendingFedAdjustment: 0 },
    coverage: { ...coverage, pipeId: event.pipeId, name: event.name, icon: event.icon, before: event.before, after: event.after },
  }} onClose={() => {}} />);
  expect(screen.getByText("Covered for")).toBeTruthy();
  expect(screen.getByLabelText("20.00 covered for Groceries")).toBeTruthy();
  expect(screen.getByText("Before coverage")).toBeTruthy();
  expect(screen.getByText("After coverage")).toBeTruthy();
  expect(screen.getByLabelText("Spent after coverage: 40.00")).toBeTruthy();
  expect(screen.getByLabelText("Available funding: 20.00")).toBeTruthy();
  expect(screen.getByLabelText("Capacity after coverage: 60.00")).toBeTruthy();
  expect(screen.queryByLabelText(/Remaining shortfall|New capacity|Funding change for/)).toBeNull();
});

it.each([
  { capacity: 0, displayed: "0.00" },
  { capacity: -1500, displayed: "-15.00" },
])("shows no shortfall for a zero balance with capacity $capacity", ({ capacity, displayed }) => {
  render(<SettlementDetailsModal event={{
    ...event,
    before: { capacity, fed: 0, spent: 0, pendingFedAdjustment: 0 },
    after: { capacity, fed: 0, spent: 0, pendingFedAdjustment: 0 },
  }} onClose={() => {}} />);
  expect(screen.getByLabelText("Spent before settlement: 0.00")).toBeTruthy();
  expect(screen.getByLabelText("Leftover funding: 0.00")).toBeTruthy();
  expect(screen.getByLabelText(`New capacity: ${displayed}`)).toBeTruthy();
  expect(screen.queryByLabelText(/Remaining shortfall|Paid from elsewhere|Refunded elsewhere/)).toBeNull();
});
