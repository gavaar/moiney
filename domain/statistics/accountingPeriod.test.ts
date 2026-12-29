import { describe, expect, it } from "vitest";
import { accountingPeriod } from "./accountingPeriod";

describe("pipe accounting periods", () => {
  it.each(["self_destruct", "cron"] as const)("counts UTC days across month boundaries for a %s leaf", rule => {
    const pipe = {
      rule,
      balancePeriodStart: Date.UTC(2026, 0, 20, 23),
      cronNextDate: Date.UTC(2026, 1, 19, 5),
    };
    expect(accountingPeriod(pipe, false, Date.UTC(2026, 0, 29, 12))).toEqual({
      kind: "settlement",
      end: Date.UTC(2026, 1, 19),
      remainingDays: 21,
      progress: { start: Date.UTC(2026, 0, 20), totalDays: 30, elapsedDays: 10 },
    });
  });

  it.each([
    { rule: undefined, hasChildren: false },
    { rule: "instant_settlement", hasChildren: false },
    { rule: "spend_overflow", hasChildren: false },
    { rule: "cron", hasChildren: true },
  ] as const)("uses calendar months for $rule with hasChildren=$hasChildren", ({ rule, hasChildren }) => {
    const pipe = {
      createdAt: Date.UTC(2024, 1, 21, 19),
      balancePeriodStart: Date.UTC(2024, 1, 25),
      rule,
      cronNextDate: hasChildren ? Date.UTC(2024, 2, 1, 5) : undefined,
    };
    expect(accountingPeriod(pipe, hasChildren, Date.UTC(2024, 1, 29, 23, 59))).toEqual({
      kind: "calendar",
      end: Date.UTC(2024, 2, 1),
      remainingDays: 1,
      progress: { start: Date.UTC(2024, 1, 21), totalDays: 9, elapsedDays: 9 },
    });
    expect(accountingPeriod(pipe, hasChildren, Date.UTC(2024, 2, 1))).toEqual({
      kind: "calendar",
      end: Date.UTC(2024, 3, 1),
      remainingDays: 31,
      progress: { start: Date.UTC(2024, 2, 1), totalDays: 31, elapsedDays: 1 },
    });
  });

  it.each([0, 5, 48])("stops counting on the deadline day, %i hours after midnight", hours => {
    const end = Date.UTC(2026, 6, 10);
    const pipe = { rule: "cron", balancePeriodStart: Date.UTC(2026, 6, 1, 5), cronNextDate: Date.UTC(2026, 6, 10, 5) } as const;
    expect(accountingPeriod(pipe, false, Date.UTC(2026, 6, 10, hours))).toEqual({
      kind: "settlement",
      end,
      remainingDays: 0,
      progress: { start: Date.UTC(2026, 6, 1), totalDays: 9, elapsedDays: 9 },
    });
  });

  it("does not invent a day for a deadline configured before 05:00 UTC on the same day", () => {
    const start = Date.UTC(2026, 6, 10, 3);
    const pipe = { rule: "self_destruct", balancePeriodStart: start, cronNextDate: Date.UTC(2026, 6, 10, 5) } as const;
    expect(accountingPeriod(pipe, false, start)).toMatchObject({ remainingDays: 0, progress: null });
  });

  it.each(["cron", "self_destruct"] as const)("keeps remaining days without guessing the start of a legacy %s period", rule => {
    const pipe = { rule, createdAt: Date.UTC(2024, 0, 1), cronNextDate: Date.UTC(2026, 6, 10, 5) };
    expect(accountingPeriod(pipe, false, Date.UTC(2026, 6, 7))).toEqual({
      kind: "settlement",
      end: Date.UTC(2026, 6, 10),
      remainingDays: 3,
      progress: null,
    });
  });

  it.each([undefined, NaN])("leaves a scheduled period unavailable without a usable deadline (%s)", cronNextDate => {
    const now = Date.UTC(2026, 6, 1);
    expect(accountingPeriod({ rule: "cron", balancePeriodStart: now, cronNextDate }, false, now)).toBeNull();
  });
});
