import { describe, expect, it } from "vitest";
import { MAX_AMOUNT } from "../money/money";
import { eventFinancialContribution, eventFundingCents, type FinancialEvent, type HistoryEvent } from "./index";

const base = {
  id: "entry",
  operationId: "entry",
  userId: "owner",
  pipeId: "root",
  occurredAt: Date.UTC(2026, 9, 1),
};

describe("event contributions", () => {
  it("counts a feed as both income and incoming funding", () => {
    const event: FinancialEvent = { ...base, type: "feed", title: "Salary", value: 10_000 };
    expect(eventFundingCents(event)).toBe(10_000);
    expect(eventFinancialContribution(event)).toEqual({ incomeCents: 10_000, grossSpendingCents: 0, refundCents: 0 });
  });

  it("rejects invalid transfer amounts", () => {
    const transfer = { ...base, type: "transfer", title: "Savings", targetPipeId: "bank" } as const;
    for (const value of [0, 0.5, MAX_AMOUNT + 1]) {
      expect(() => eventFundingCents({ ...transfer, value })).toThrow();
    }
  });

  it.each([
    { value: -2_000, grossSpendingCents: 2_000, refundCents: 0 },
    { value: 500, grossSpendingCents: 0, refundCents: 500 },
  ])("counts a root transaction of $value only as spending or a refund", ({ value, grossSpendingCents, refundCents }) => {
    const event: FinancialEvent = { ...base, type: "transaction", title: "groceries", value };
    expect(eventFundingCents(event)).toBe(0);
    expect(eventFinancialContribution(event)).toEqual({ incomeCents: 0, grossSpendingCents, refundCents });
  });

  it.each([
    { value: -2_000, grossSpendingCents: 2_000, refundCents: 0 },
    { value: 500, grossSpendingCents: 0, refundCents: 500 },
  ])("counts externally paid spending/refund of $value once against the spender", ({ value, grossSpendingCents, refundCents }) => {
    const spender: FinancialEvent = {
      ...base,
      type: "third_party_transaction",
      title: "groceries",
      pipeId: "budget",
      targetPipeId: "bank",
      value,
    };
    const payer: FinancialEvent = {
      ...base,
      id: "mirror",
      type: "transaction",
      title: "groceries",
      pipeId: "bank",
      targetPipeId: "budget",
      value: -value,
    };

    expect(eventFinancialContribution(spender)).toEqual({ incomeCents: 0, grossSpendingCents, refundCents });
    expect(eventFinancialContribution(payer)).toEqual({ incomeCents: 0, grossSpendingCents: 0, refundCents: 0 });
    expect(eventFundingCents(spender)).toBe(0);
    expect(eventFundingCents(payer)).toBe(0);
  });

  it.each([-2_000, 2_000])("counts both sides of a transfer of %i only as signed funding", value => {
    const source: FinancialEvent = { ...base, type: "transfer", title: "Savings", targetPipeId: "bank", value };
    const destination = { ...source, id: "mirror", pipeId: "bank", targetPipeId: "root", value: -value };
    expect(eventFundingCents(source)).toBe(value);
    expect(eventFundingCents(destination)).toBe(-value);
    for (const event of [source, destination]) {
      expect(eventFinancialContribution(event)).toEqual({ incomeCents: 0, grossSpendingCents: 0, refundCents: 0 });
    }
  });

  it.each(["pipe_creation", "pipe_deletion"] as const)("excludes %s from financial totals", (type) => {
    const event: HistoryEvent = {
      ...base,
      type,
      name: "savings",
      icon: "wallet",
      pipeType: "boiler",
      ancestorIds: [],
    };
    expect(eventFundingCents(event)).toBe(0);
    expect(eventFinancialContribution(event)).toEqual({ incomeCents: 0, grossSpendingCents: 0, refundCents: 0 });
  });

  it.each([0, 0.5, MAX_AMOUNT + 1, Number.NaN])("rejects invalid transaction cents %s", (value) => {
    expect(() => eventFinancialContribution({
      ...base,
      type: "transaction",
      title: "groceries",
      value,
    })).toThrow();
  });

  it.each([0, -100])("rejects non-positive feed cents %i", (value) => {
    const event: FinancialEvent = { ...base, type: "feed", title: "Salary", value };
    expect(() => eventFinancialContribution(event)).toThrow();
    expect(() => eventFundingCents(event)).toThrow();
  });
});
