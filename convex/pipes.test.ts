import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addPipe,
  executePipeRuleNow,
  runDueCronRules,
  updatePipe,
  updatePipeRule,
} from "./pipes";
import {
  countDueCronOccurrences,
  computeCronNextDate,
} from "../domain/scheduling";

vi.mock("./lib/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue("user-1"),
}));

function mockDb() {
  const chain = {
    collect: vi.fn().mockResolvedValue([]),
    first: vi.fn().mockResolvedValue(null),
  };
  return {
    get: vi.fn(),
    patch: vi.fn(),
    insert: vi.fn(),
    query: vi.fn(() => ({
      withIndex: vi.fn(() => chain),
    })),
    _chain: chain,
  };
}

function mockCtx() {
  return {
    db: mockDb(),
    scheduler: { runAfter: vi.fn() },
    auth: { getUserIdentity: vi.fn().mockResolvedValue({ subject: "user-1" }) },
  } as any;
}

const A_PIPE = { _id: "pipe-1", userId: "user-1", capacity: 500 };
function mockInnerPipe(ctx: ReturnType<typeof mockCtx>, pipe: Record<string, unknown>) {
  ctx.db.get.mockImplementation((_table: string, id: string) => Promise.resolve(id === "root"
    ? { ...A_PIPE, _id: "root" } : { ...pipe, parentId: "root" }));
}

describe("updatePipe", () => {
  it("clears an existing description when explicitly requested", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({
      ...A_PIPE,
      description: "Old description",
    });

    await (updatePipe as any)._handler(ctx, {
      pipeId: "pipe-1",
      description: null,
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      description: undefined,
    });
    expect(ctx.db._chain.collect).not.toHaveBeenCalled();
  });

  it("recascades after a capacity update", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipe as any)._handler(ctx, {
      pipeId: "pipe-1",
      capacity: 750,
    });

    expect(ctx.db._chain.collect).toHaveBeenCalledTimes(1);
  });

  it("recascades after a priority update", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipe as any)._handler(ctx, {
      pipeId: "pipe-1",
      priority: 2,
    });

    expect(ctx.db._chain.collect).toHaveBeenCalledTimes(1);
  });
});

describe("updatePipeRule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("clears the rule and all rule options when rule is null", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: null,
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: undefined,
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it("clears the rule and all rule options when rule is undefined", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: undefined,
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it("sets spend_overflow and clears rule options", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "spend_overflow",
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: "spend_overflow",
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it("persists capUpdateValue for spend_overflow", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "spend_overflow",
      capUpdateValue: 25,
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: "spend_overflow",
      capUpdateValue: 25,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it("persists capUpdateValue for instant_settlement", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "instant_settlement",
      capUpdateValue: -10,
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
       rule: "instant_settlement",
      capUpdateValue: -10,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it("sets instant_settlement and clears rule options", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "instant_settlement",
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
       rule: "instant_settlement",
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it("sets a cron rule with interval, computed next date, and capUpdateValue", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);
    const starting = Date.UTC(2099, 8, 15, 8, 30);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "cron",
      interval: 30,
      unit: "days",
      starting,
      capUpdateValue: 500,
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: "cron",
      capUpdateValue: 500,
      capacity: 500,
      cronNextDate: Date.UTC(2099, 8, 15, 5),
      cronInterval: { interval: 30, unit: "days" },
    });
    expect(ctx.db._chain.collect).toHaveBeenCalled();
  });

  it("sets a cron rule without capUpdateValue", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);
    const starting = Date.UTC(2099, 8, 15, 8, 30);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "cron",
      interval: 30,
      unit: "days",
      starting,
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: "cron",
      capUpdateValue: undefined,
      cronNextDate: Date.UTC(2099, 8, 15, 5),
      cronInterval: { interval: 30, unit: "days" },
    });
  });

  it("throws when cron interval, unit, or starting is missing", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await expect(
      (updatePipeRule as any)._handler(ctx, {
        pipeId: "pipe-1",
        rule: "cron",
      }),
    ).rejects.toThrow("Cron rule requires interval, unit, and starting");
  });

  it("throws when the pipe is not found", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue(null);

    await expect(
      (updatePipeRule as any)._handler(ctx, {
        pipeId: "pipe-1",
        rule: null,
      }),
    ).rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
  });

  it("throws when the user does not own the pipe", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({ _id: "pipe-1", userId: "other-user" });

    await expect(
      (updatePipeRule as any)._handler(ctx, {
        pipeId: "pipe-1",
        rule: "cron",
        interval: 1,
        unit: "days",
        starting: Date.UTC(2099, 0, 1),
      }),
    ).rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
  });

  it("credits missed intervals to capacity when started is in the past", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, { ...A_PIPE, capacity: 100 });
    const starting = Date.UTC(2026, 0, 15);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "cron",
      interval: 1,
      unit: "months",
      starting,
      capUpdateValue: 50,
    });

    const firstOccurrence = computeCronNextDate(starting, 1, "months", starting - 1);
    const elapsed = countDueCronOccurrences(firstOccurrence, 1, "months", Date.now());
    expect(ctx.db.patch).toHaveBeenCalledWith(
      "pipes",
      "pipe-1",
      expect.objectContaining({
        capacity: 100 + elapsed * 50,
      }),
    );
  });

  it("does not credit capacity when the same cron rule is saved again", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, { ...A_PIPE, capacity: 0 });
    const args = {
      pipeId: "pipe-1",
      rule: "cron",
      interval: 1,
      unit: "months",
      starting: Date.UTC(2026, 0, 15),
      capUpdateValue: 50,
    };

    await (updatePipeRule as any)._handler(ctx, args);
    const first = ctx.db.patch.mock.calls[0][2].capacity;
    const firstNextDate = ctx.db.patch.mock.calls[0][2].cronNextDate;

    mockInnerPipe(ctx, {
      _id: "pipe-1",
      userId: "user-1",
      capacity: first,
      rule: "cron",
      capUpdateValue: 50,
      cronInterval: { interval: 1, unit: "months" },
      cronNextDate: firstNextDate,
    });
    await (updatePipeRule as any)._handler(ctx, { ...args, starting: firstNextDate });

    expect(ctx.db.patch).toHaveBeenCalledTimes(1);
  });

  it("does not credit capacity when capUpdateValue is not provided", async () => {
    const ctx = mockCtx();
    mockInnerPipe(ctx, A_PIPE);

    await (updatePipeRule as any)._handler(ctx, {
      pipeId: "pipe-1",
      rule: "cron",
      interval: 1,
      unit: "months",
      starting: Date.UTC(2026, 0, 15),
    });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      rule: "cron",
      capUpdateValue: undefined,
      cronNextDate: expect.any(Number),
      cronInterval: { interval: 1, unit: "months" },
    });
  });
});

describe("executePipeRuleNow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when the pipe is not found", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue(null);

    await expect(
      (executePipeRuleNow as any)._handler(ctx, { pipeId: "pipe-1" }),
    ).rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
  });

  it("throws when the user does not own the pipe", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({ _id: "pipe-1", userId: "other-user" });

    await expect(
      (executePipeRuleNow as any)._handler(ctx, { pipeId: "pipe-1" }),
    ).rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
  });

  it("consolidates fed/spent and tops up capacity via the rule executor", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({
      _id: "pipe-1",
      userId: "user-1",
      fed: 100,
      spent: 40,
      capacity: 500,
      capUpdateValue: 50,
    });

    await (executePipeRuleNow as any)._handler(ctx, { pipeId: "pipe-1" });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      fed: 60,
      spent: 0,
      capacity: 510,
    });
  });

  it("consolidates without touching capacity when capUpdateValue is not set", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({
      _id: "pipe-1",
      userId: "user-1",
      fed: 100,
      spent: 40,
      capacity: 500,
    });

    await (executePipeRuleNow as any)._handler(ctx, { pipeId: "pipe-1" });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      fed: 60,
      spent: 0,
    });
  });

  it("advances cronNextDate for a cron pipe", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({
      _id: "pipe-1",
      userId: "user-1",
      rule: "cron",
      fed: 0,
      spent: 0,
      capacity: 100,
      capUpdateValue: 10,
      cronInterval: { interval: 1, unit: "days" },
      cronNextDate: Date.UTC(2020, 0, 1, 5),
    });

    await (executePipeRuleNow as any)._handler(ctx, { pipeId: "pipe-1" });

    expect(ctx.db.patch).toHaveBeenCalledWith(
      "pipes",
      "pipe-1",
      expect.objectContaining({
        cronNextDate: expect.any(Number),
      }),
    );
    const patch = ctx.db.patch.mock.calls[0][2];
    expect(patch.cronNextDate).toBeGreaterThan(Date.now());
    expect(patch.cronNextDate % (24 * 60 * 60 * 1000)).toBe(
      Date.UTC(2020, 0, 1, 5) % (24 * 60 * 60 * 1000),
    );
  });
});

describe("runDueCronRules", () => {
  const NOW = Date.UTC(2026, 5, 15, 13);
  const END_OF_TODAY = Date.UTC(2026, 5, 16);

  const dueToday = {
    _id: "pipe-1",
    userId: "user-1",
    rule: "cron" as const,
    cronNextDate: Date.UTC(2026, 5, 15, 5),
    cronInterval: { interval: 1, unit: "days" as const },
    fed: 500,
    spent: 200,
    capacity: 1000,
  };

  function withCapturedReport(query: () => unknown) {
    return (table: string) => table === "monthlySpendingStats"
      ? { withIndex: () => ({ unique: async () => ({ periodStart: Date.UTC(2026, 4, 1) }) }) }
      : query();
  }

  function mockQueryChain(pipes: any[]) {
    const calls: any[] = [];
    const q: any = {
      eq: (f: string, v: unknown) => {
        q.eqArgs = [f, v];
        return q;
      },
      gte: (f: string, v: unknown) => {
        q.gteArgs = [f, v];
        return q;
      },
      lt: (f: string, v: unknown) => {
        q.ltArgs = [f, v];
        return q;
      },
    };
    const withIndex = vi.fn((name: string, predicate: any) => {
      q.eqArgs = undefined;
      q.gteArgs = undefined;
      q.ltArgs = undefined;
      predicate(q);
      calls.push({ index: name, ...(q.eqArgs ? { eq: q.eqArgs } : {}), ...(q.ltArgs ? { lt: q.ltArgs } : {}) });
      return {
        collect: vi
          .fn()
          .mockResolvedValue(name === "by_parentId" ? [] : pipes),
        take: vi.fn().mockResolvedValue(pipes),
        paginate: vi.fn().mockResolvedValue({
          page: name === "by_parentId" ? [] : pipes,
          isDone: true,
          continueCursor: "done",
        }),
      };
    });
    const query = vi.fn(() => ({ withIndex }));
    return { calls, withIndex, query };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("queries the by_rule_cronNextDate index for cron pipes due before end of today", async () => {
    const { calls, query } = mockQueryChain([dueToday]);
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(dueToday);

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    const cronCall = calls.find((c) => c.index === "by_rule_cronNextDate");
    expect(cronCall).toBeDefined();
    expect(cronCall.eq).toEqual(["rule", "cron"]);
    expect(cronCall.lt).toEqual(["cronNextDate", END_OF_TODAY]);
  });

  it("uses one captured clock for the page bound and settlement", async () => {
    const laterClock = Date.UTC(2026, 5, 16, 13);
    const { calls, query } = mockQueryChain([dueToday]);
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(dueToday);
    const nowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(NOW)
      .mockReturnValue(laterClock);

    try {
      await (runDueCronRules as any)._handler(ctx, {});
    } finally {
      nowSpy.mockRestore();
    }

    const cronCall = calls.find((c) => c.index === "by_rule_cronNextDate");
    expect(cronCall.lt).toEqual(["cronNextDate", END_OF_TODAY]);
    expect(ctx.db.patch).toHaveBeenCalledWith(
      "pipes",
      "pipe-1",
      expect.objectContaining({
        cronNextDate: Date.UTC(2026, 5, 16, 5),
      }),
    );
  });

  it("loads one bounded snapshot for multiple due pipes in one tree", async () => {
    const root = {
      _id: "root",
      userId: "user-1",
      priority: 0,
      capacity: 1000,
      fed: 500,
      spent: 200,
      rule: "cron" as const,
      cronNextDate: Date.UTC(2026, 5, 15, 5),
      cronInterval: { interval: 1, unit: "days" as const },
    };
    const child = {
      _id: "child",
      userId: "user-1",
      parentId: "root",
      priority: 0,
      capacity: 100,
      fed: 0,
      spent: 0,
      rule: "cron" as const,
      cronNextDate: Date.UTC(2026, 5, 15, 5),
      cronInterval: { interval: 1, unit: "days" as const },
    };
    const takeUserSnapshot = vi.fn().mockResolvedValue([root, child]);
    const query = vi.fn(() => ({
      withIndex: vi.fn((name: string) => {
        if (name === "by_rule_cronNextDate") {
          return {
            paginate: vi.fn().mockResolvedValue({
              page: [root, child],
              isDone: true,
              continueCursor: "done",
            }),
          };
        }
        if (name === "by_userId") {
          return { take: takeUserSnapshot };
        }
        throw new Error(`unexpected index: ${name}`);
      }),
    }));
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(root);

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(takeUserSnapshot).toHaveBeenCalledTimes(1);
    expect(ctx.db.patch).toHaveBeenCalledWith(
      "pipes",
      "root",
      expect.objectContaining({
        spent: 0,
        cronNextDate: Date.UTC(2026, 5, 16, 5),
      }),
    );
    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "child", {
      fed: 100,
      cronNextDate: Date.UTC(2026, 5, 16, 5),
    });
  });

  it("does not load a user snapshot for a candidate that is not due yet", async () => {
    const futurePipe = {
      ...dueToday,
      cronNextDate: Date.UTC(2026, 5, 15, 23),
    };
    const takeUserSnapshot = vi.fn();
    const query = vi.fn(() => ({
      withIndex: vi.fn((name: string) => {
        if (name === "by_rule_cronNextDate") {
          return {
            paginate: vi.fn().mockResolvedValue({
              page: [futurePipe],
              isDone: true,
              continueCursor: "done",
            }),
          };
        }
        return { take: takeUserSnapshot };
      }),
    }));
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(takeUserSnapshot).not.toHaveBeenCalled();
    expect(ctx.db.patch).not.toHaveBeenCalled();
  });

  it("schedules the next bounded cron page with the original clock and cursor", async () => {
    const scheduler = { runAfter: vi.fn() };
    const page = {
      page: [dueToday],
      isDone: false,
      continueCursor: "cursor-2",
    };
    const paginate = vi.fn().mockResolvedValue(page);
    const query = vi.fn(() => ({
      withIndex: vi.fn((name: string) => ({
        collect: vi
          .fn()
          .mockResolvedValue(name === "by_parentId" ? [] : [dueToday]),
        take: vi.fn().mockResolvedValue([dueToday]),
        paginate,
      })),
    }));
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(dueToday);
    ctx.scheduler = scheduler;

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(paginate).toHaveBeenCalledWith({ numItems: 500, cursor: null });
    expect(scheduler.runAfter).toHaveBeenCalledWith(
      0,
      expect.anything(),
      { now: NOW, cursor: "cursor-2" },
    );
  });

  it("defers whole user groups when the aggregate snapshot bound is reached", async () => {
    const candidates = Array.from({ length: 5 }, (_, index) => ({
      ...dueToday,
      _id: `pipe-${index}`,
      userId: `user-${index}`,
    }));
    const snapshots = candidates.map((candidate) => [
      candidate,
      ...Array.from({ length: 499 }, (_, index) => ({
        _id: `${candidate._id}-filler-${index}`,
        userId: candidate.userId,
        priority: 0,
        capacity: 100,
        fed: 0,
        spent: 0,
      })),
    ]);
    const takeUserSnapshot = vi.fn().mockImplementation(() =>
      Promise.resolve(snapshots.shift()),
    );
    const scheduler = { runAfter: vi.fn() };
    const query = vi.fn(() => ({
      withIndex: vi.fn((name: string, predicate: (q: any) => void) => {
        const q = {
          eq: vi.fn(() => q),
          lt: vi.fn(() => q),
        };
        predicate(q);
        if (name === "by_rule_cronNextDate") {
          return {
            paginate: vi.fn().mockResolvedValue({
              page: candidates,
              isDone: true,
              continueCursor: "done",
            }),
          };
        }
        return { take: takeUserSnapshot };
      }),
    }));
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.scheduler = scheduler;

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(takeUserSnapshot).toHaveBeenCalledTimes(4);
    expect(scheduler.runAfter).toHaveBeenCalledWith(
      0,
      expect.anything(),
      { now: NOW, pendingPipeIds: ["pipe-4"] },
    );
  });

  it("processes deferred IDs before resuming the index cursor", async () => {
    const pendingPipe = {
      ...dueToday,
      _id: "pending-pipe",
    };
    const scheduler = { runAfter: vi.fn() };
    const query = vi.fn(() => ({
      withIndex: vi.fn((name: string, predicate: (q: any) => void) => {
        const q = {
          eq: vi.fn(() => q),
          lt: vi.fn(() => q),
        };
        predicate(q);
        if (name === "by_rule_cronNextDate") {
          throw new Error("the cursor must resume after pending IDs");
        }
        return {
          take: vi.fn().mockResolvedValue([pendingPipe]),
        };
      }),
    }));
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(pendingPipe);
    ctx.scheduler = scheduler;

    await (runDueCronRules as any)._handler(ctx, {
      now: NOW,
      cursor: "cursor-2",
      pendingPipeIds: ["pending-pipe"],
    });

    expect(ctx.db.get).toHaveBeenCalledWith("pipes", "pending-pipe");
    expect(ctx.db.patch).toHaveBeenCalledWith(
      "pipes",
      "pending-pipe",
      expect.objectContaining({
        cronNextDate: Date.UTC(2026, 5, 16, 5),
      }),
    );
    expect(scheduler.runAfter).toHaveBeenCalledWith(
      0,
      expect.anything(),
      { now: NOW, cursor: "cursor-2" },
    );
  });

  it("settles each due pipe from the grouped snapshot", async () => {
    const { query } = mockQueryChain([dueToday]);
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(dueToday);

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(ctx.db.patch.mock.calls.filter((call: unknown[]) => call[0] === "pipes")).toHaveLength(1);
    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      fed: 300,
      spent: 0,
      cronNextDate: Date.UTC(2026, 5, 16, 5),
    });
  });

  it("coalesces missed daily occurrences into one settlement", async () => {
    const stalePipe = {
      ...dueToday,
      cronNextDate: Date.UTC(2026, 5, 13, 5),
      capUpdateValue: 10,
    };
    const { query } = mockQueryChain([stalePipe]);
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);
    ctx.db.get.mockResolvedValue(stalePipe);

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "pipe-1", {
      fed: 300,
      spent: 0,
      capacity: 830,
      cronNextDate: Date.UTC(2026, 5, 16, 5),
    });
  });

  it("skips a due rule when its root contains a deleting member", async () => {
    const duePipe = {
      ...dueToday,
      _id: "due-pipe",
      parentId: "root",
    };
    const root = {
      _id: "root",
      userId: "user-1",
      fed: 0,
      spent: 0,
      capacity: 100,
    };
    const deletingChild = {
      _id: "deleting-child",
      parentId: "root",
      deletionJobId: "job-1",
      fed: 0,
      spent: 0,
      capacity: 100,
    };
    const query = vi.fn(() => ({
      withIndex: vi.fn((name: string) => {
        if (name === "by_rule_cronNextDate") {
          return {
            paginate: vi.fn().mockResolvedValue({
              page: [duePipe],
              isDone: true,
              continueCursor: "done",
            }),
          };
        }
        return {
          take: vi.fn().mockResolvedValue([root, duePipe, deletingChild]),
        };
      }),
    }));
    const ctx = mockCtx();
    ctx.db.query = withCapturedReport(query);

    await (runDueCronRules as any)._handler(ctx, { now: NOW });

    expect(ctx.db.patch).not.toHaveBeenCalled();
  });
});

describe("addPipe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a missing parent without writing", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue(null);

    await expect(
      (addPipe as any)._handler(ctx, {
        name: "Child",
        icon: "pipe",
        priority: 1,
        capacity: 50,
        parentId: "missing-parent",
      }),
    ).rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });

    expect(ctx.db.insert).not.toHaveBeenCalled();
    expect(ctx.db.patch).not.toHaveBeenCalled();
  });

  it("rejects a foreign parent without writing", async () => {
    const ctx = mockCtx();
    ctx.db.get.mockResolvedValue({
      _id: "foreign-parent",
      userId: "user-2",
    });

    await expect(
      (addPipe as any)._handler(ctx, {
        name: "Child",
        icon: "pipe",
        priority: 1,
        capacity: 50,
        parentId: "foreign-parent",
      }),
    ).rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });

    expect(ctx.db.insert).not.toHaveBeenCalled();
    expect(ctx.db.patch).not.toHaveBeenCalled();
  });

  it("replaces the former leaf rule with monthly settlement when adding a child", async () => {
    const parentPipe = {
      _id: "parent-1",
      userId: "user-1",
      name: "Parent",
      icon: "home-outline",
      capacity: 100,
      spent: 20,
      fed: 50,
      rule: "instant_settlement",
      capUpdateValue: 10,
      cronNextDate: 1234,
      cronInterval: { interval: 1, unit: "days" },
    };
    let indexName: string | undefined;
    const chain = {
      withIndex: vi.fn((name: string) => {
        indexName = name;
        return chain;
      }),
      collect: vi.fn(async () =>
        indexName === "by_userId" ? [parentPipe] : [],
      ),
      take: vi.fn(async () =>
        indexName === "by_userId" ? [parentPipe] : [],
      ),
      unique: vi.fn().mockResolvedValue(null),
    };
    const ctx = mockCtx();
    ctx.db.get.mockImplementation(async (_table: string, id: string) => id === "child-1"
      ? { ...parentPipe, _id: "child-1", _creationTime: 1000, parentId: "parent-1", name: "Child" }
      : parentPipe);
    ctx.db.insert.mockResolvedValue("child-1");
    ctx.db.query.mockReturnValue(chain);

    const childId = await (addPipe as any)._handler(ctx, {
      name: "Child",
      icon: "pipe",
      priority: 1,
      capacity: 50,
      parentId: "parent-1",
    });

    expect(childId).toBe("child-1");
    expect(ctx.db.get).toHaveBeenCalledWith("pipes", "parent-1");
    expect(ctx.db.insert).toHaveBeenCalledWith(
      "pipes",
      expect.objectContaining({
        capacity: 50,
      }),
    );
    expect(ctx.db.get.mock.invocationCallOrder[0]).toBeLessThan(
      ctx.db.insert.mock.invocationCallOrder[0],
    );
    const parentPatch = ctx.db.patch.mock.calls.find(
      (call: any[]) => call[0] === "pipes" && call[1] === "parent-1",
    )?.[2];
    expect(parentPatch).toMatchObject({
      capacity: 0, spent: 0, rule: "cron", cronInterval: { interval: 1, unit: "months" },
    });
    expect(parentPatch.capUpdateValue).toBeUndefined();
  });
});
