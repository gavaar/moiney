import { describe, expect, it } from "vitest";
import { buildPipeRulePatch, matchesPipeRule, monthlyParentRule, selfDestructProgress, topologyRulePatch } from "./rules";

const now = Date.UTC(2026, 8, 20, 17);
const deadline = Date.UTC(2026, 8, 21, 5);

describe("matching a saved pipe rule", () => {
  const pipe = {
    capacity: 0,
    rule: "cron",
    cronInterval: { interval: 1, unit: "months" },
    cronNextDate: deadline,
    capUpdateValue: 100,
  } as const;
  const command = { rule: "cron", ...pipe.cronInterval, starting: Date.UTC(2026, 8, 21, 12), capUpdateValue: 100 } as const;

  it("ignores the hour on the saved UTC day even when the update is overdue", () => {
    expect(matchesPipeRule(pipe, command)).toBe(true);
    expect(buildPipeRulePatch(pipe, command, deadline + 86400000)).toBeNull();
  });

  it.each([
    { rule: "instant_settlement" },
    { interval: 2 },
    { unit: "days" },
    { starting: deadline + 86400000 },
    { capUpdateValue: 0 },
  ] as const)("detects a changed schedule or update (%j)", change => {
    expect(matchesPipeRule(pipe, { ...command, ...change })).toBe(false);
  });

  it("requires the stored schedule fields", () => {
    expect(matchesPipeRule({ ...pipe, cronInterval: undefined }, command)).toBe(false);
    expect(matchesPipeRule({ ...pipe, cronNextDate: undefined }, command)).toBe(false);
  });

  it("compares the active fields for manual, spending and deletion rules", () => {
    expect(matchesPipeRule({ capacity: 0 }, { rule: null })).toBe(true);
    expect(matchesPipeRule({ capacity: 0, rule: "spend_overflow" }, { rule: "spend_overflow", capUpdateValue: 0 })).toBe(false);
    expect(matchesPipeRule({ ...pipe, rule: "self_destruct" }, { rule: "self_destruct", starting: command.starting })).toBe(true);
  });
});

describe("pipe rule configuration", () => {
  it.each([0, 5, 12, 23])("counts the starting day at 05:00 UTC regardless of the supplied hour (%i)", hour => {
    const first = Date.UTC(2026, 1, 15, 5);
    const command = {
      rule: "cron", interval: 1, unit: "months", starting: Date.UTC(2026, 1, 15, hour), capUpdateValue: 100,
    } as const;
    const save = (clock: number) => buildPipeRulePatch({ capacity: 500 }, command, clock);
    expect(save(first - 1)).toMatchObject({ capacity: 500, cronNextDate: first });
    expect(save(first)).toMatchObject({ capacity: 600, cronNextDate: Date.UTC(2026, 2, 15, 5) });
    expect(save(Date.UTC(2026, 2, 15, 5))).toMatchObject({ capacity: 700, cronNextDate: Date.UTC(2026, 3, 15, 5) });
  });

  it("normalizes deletion to 05:00 UTC and stores a fractional-day countdown", () => {
    const patch = buildPipeRulePatch({ capacity: 1000 }, { rule: "self_destruct", starting: Date.UTC(2026, 8, 21, 12) }, now);
    expect(patch).toMatchObject({ rule: "self_destruct", cronNextDate: deadline, cronInterval: { interval: 0.5, unit: "days" } });
    expect(selfDestructProgress(deadline, 0.5, now)).toBe(0);
    expect(selfDestructProgress(deadline, 0.5, now + 6 * 3600000)).toBe(0.5);
    expect(selfDestructProgress(deadline, 0.5, deadline + 1)).toBe(1);
  });
  it.each([undefined, NaN, Infinity, now, deadline - 86400000])("rejects nonfuture or invalid dates: %s", (starting) => {
    expect(() => buildPipeRulePatch({ capacity: 0 }, { rule: "self_destruct", starting }, now)).toThrow("INVALID_SELF_DESTRUCT_DATE");
  });
  it("preserves an unchanged countdown and restarts a changed deadline", () => {
    const pipe = { capacity: 0, rule: "self_destruct" as const, cronNextDate: deadline, cronInterval: { interval: 0.5, unit: "days" as const } };
    expect(buildPipeRulePatch(pipe, { rule: "self_destruct", starting: deadline }, now + 1000)).toBeNull();
    expect(buildPipeRulePatch(pipe, { rule: "self_destruct", starting: deadline + 86400000 }, now)).toMatchObject({ cronInterval: { interval: 1.5, unit: "days" } });
    expect(buildPipeRulePatch(pipe, {}, now)).toEqual({ rule: undefined, capUpdateValue: undefined, cronNextDate: undefined, cronInterval: undefined });
  });
});

describe("monthly parent schedule", () => {
  const first = Date.UTC(2028, 1, 1, 5);
  it.each([
    [first - 1, first],
    [first, Date.UTC(2028, 2, 1, 5)],
    [Date.UTC(2028, 1, 29, 22), Date.UTC(2028, 2, 1, 5)],
  ])("selects the first occurrence strictly after %s", (clock, expected) => {
    expect(monthlyParentRule(clock).cronNextDate).toBe(expected);
  });
});

describe("existing pipe schedules", () => {
  const parent = { parentId: "root", capacity: -100 };
  const monthly = { interval: 1, unit: "months" } as const;
  const overdue = Date.UTC(2026, 8, 1, 5);
  const next = Date.UTC(2026, 9, 1, 5);

  it.each([
    { rule: undefined },
    { rule: "self_destruct", cronNextDate: deadline },
    { rule: "instant_settlement" },
    { rule: "cron", cronInterval: monthly, cronNextDate: overdue + 1 },
    { rule: "cron", cronInterval: monthly, cronNextDate: Date.UTC(2026, 8, 2, 5) },
    { rule: "cron", cronInterval: { interval: 2, unit: "months" }, cronNextDate: overdue },
  ] as const)("replaces an incompatible parent rule (%j) with the next monthly reset", stale => {
    expect(topologyRulePatch({ ...parent, ...stale }, true, now)).toMatchObject({
      rule: "cron", cronInterval: monthly, cronNextDate: next,
    });
  });

  it("keeps a valid parent deadline even when overdue and removes stale options once", () => {
    const pipe = { ...parent, rule: "cron", cronInterval: monthly, cronNextDate: overdue } as const;
    expect(topologyRulePatch(pipe, true, now)).toBeNull();
    const stale = { ...pipe, capUpdateValue: 0, contingencyPipeId: "donor" };
    const patch = topologyRulePatch(stale, true, now);
    expect({ ...stale, ...patch }).toEqual(pipe);
  });

  it("leaves non-root leaves configurable, including a parent that became a leaf", () => {
    for (const pipe of [parent, { ...parent, ...monthlyParentRule(now) }]) {
      expect(topologyRulePatch(pipe, false, now)).toBeNull();
    }
  });

  it("repairs a childless root's options once", () => {
    const root = { capacity: 100, ...monthlyParentRule(now), contingencyPipeId: "donor" };
    const updated = { ...root, ...topologyRulePatch(root, false, now) };
    expect(updated).toEqual({ capacity: 100, rule: "instant_settlement" });
    expect(topologyRulePatch(updated, false, now)).toBeNull();
  });
});
