// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuleDraft, mergeRuleDraft, type RuleDraft } from "./rule-draft";
import {
  buildRuleConfiguration,
  calculateEffectiveCron,
  getPacingOptions,
  parseCapValue,
  todayMidday,
  unitPlural,
} from "./helpers";

describe("buildRuleConfiguration", () => {
  it("uses the effective normalized cron schedule", () => {
    const starting = Date.UTC(2026, 6, 21, 12);

    expect(
      buildRuleConfiguration({
        selectedRule: "cron",
        capNumber: 120000,
        effectiveCron: {
          capUpdateValue: 10000,
          interval: 1,
          unit: "months",
        },
        starting,
      }),
    ).toEqual({
      rule: "cron",
      interval: 1,
      unit: "months",
      starting,
      capUpdateValue: 10000,
    });
  });
});

describe("calculateEffectiveCron", () => {
  it("paces a yearly cap update monthly", () => {
    expect(
      calculateEffectiveCron({
        capUpdateValue: 120000,
        interval: 1,
        unit: "years",
        pacing: "months",
      }),
    ).toEqual({ capUpdateValue: 10000, interval: 1, unit: "months" });
  });

  it("paces a multi-month cap update monthly", () => {
    expect(
      calculateEffectiveCron({
        capUpdateValue: 120000,
        interval: 6,
        unit: "months",
        pacing: "months",
      }),
    ).toEqual({ capUpdateValue: 20000, interval: 1, unit: "months" });
  });

  it("paces a multi-year cap update yearly", () => {
    expect(
      calculateEffectiveCron({
        capUpdateValue: 120000,
        interval: 2,
        unit: "years",
        pacing: "years",
      }),
    ).toEqual({ capUpdateValue: 60000, interval: 1, unit: "years" });
  });

  it("preserves the cron when pacing is empty", () => {
    expect(
      calculateEffectiveCron({
        capUpdateValue: 120000,
        interval: 1,
        unit: "years",
        pacing: undefined,
      }),
    ).toEqual({ capUpdateValue: 120000, interval: 1, unit: "years" });
  });

  it("does not calculate pacing without a cap update", () => {
    expect(
      calculateEffectiveCron({
        capUpdateValue: undefined,
        interval: 1,
        unit: "years",
        pacing: "months",
      }),
    ).toEqual({ capUpdateValue: undefined, interval: 1, unit: "years" });
  });

  it("rounds an indivisible cap update and reports the cumulative drift", () => {
    expect(
      calculateEffectiveCron({
        capUpdateValue: 100000,
        interval: 3,
        unit: "months",
        pacing: "months",
      }),
    ).toEqual({
      capUpdateValue: 33333,
      interval: 1,
      unit: "months",
      pacingDrift: -1,
    });
  });
});

describe("getPacingOptions", () => {
  it("offers only compatible pacing units", () => {
    expect(getPacingOptions("days")).toEqual([]);
    expect(getPacingOptions("months").map(({ id }) => id)).toEqual(["months"]);
    expect(getPacingOptions("years").map(({ id }) => id)).toEqual(["months", "years"]);
  });
});

describe("changing the schedule unit", () => {
  const draft: RuleDraft = { ...createRuleDraft(), unit: "years", pacing: "months" };

  it("keeps compatible pacing", () => {
    expect(mergeRuleDraft(draft, { unit: "months" })).toMatchObject({ unit: "months", pacing: "months" });
  });

  it("clears incompatible pacing", () => {
    expect(mergeRuleDraft(draft, { unit: "days" })).toMatchObject({ unit: "days", pacing: null });
  });
});

describe("todayMidday", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns today at UTC noon", () => {
    vi.setSystemTime(Date.UTC(2026, 5, 15, 7, 30));
    const result = todayMidday();
    expect(result.getTime()).toBe(Date.UTC(2026, 5, 15, 12));
  });
});

describe("unitPlural", () => {
  it("returns singular for one", () => {
    expect(unitPlural(1, "days")).toBe("day");
    expect(unitPlural(1, "months")).toBe("month");
    expect(unitPlural(1, "years")).toBe("year");
  });

  it("returns plural otherwise", () => {
    expect(unitPlural(2, "days")).toBe("days");
    expect(unitPlural(12, "months")).toBe("months");
    expect(unitPlural(0, "years")).toBe("years");
  });
});

describe("parseCapValue", () => {
  it("parses a numeric string", () => {
    expect(parseCapValue("100")).toBe(10000);
    expect(parseCapValue("12.5")).toBe(1250);
  });

  it("returns undefined for empty input", () => {
    expect(parseCapValue("")).toBeUndefined();
    expect(parseCapValue("  ")).toBeUndefined();
  });

  it("returns undefined for non-numeric input", () => {
    expect(parseCapValue("abc")).toBeUndefined();
  });
});
