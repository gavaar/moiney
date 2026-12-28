import { describe, expect, it, vi } from "vitest";
import { processPipeDeletionOperation } from "./operations";

const scheduleNext = (ctx: any, jobId: string) =>
  ctx.scheduler.runAfter(0, "processPipeDeletion", { jobId });

describe("processPipeDeletionOperation finalization", () => {
  it("rejects when the current subtree balance drifted", async () => {
    const job = {
      _id: "job-1",
      userId: "user-1",
      parentPipeId: "parent",
      memberPipeIds: ["child"],
      initialBalance: 30,
      phase: "readyToFinalize",
      historySource: "events",
      deleteTransactions: true,
    };
    const allPipes = [
      { _id: "parent", userId: "user-1", priority: 0, fed: 100, spent: 0 },
      {
        _id: "child",
        userId: "user-1",
        parentId: "parent",
        deletionJobId: "job-1",
        priority: 0,
        fed: 41,
        spent: 10,
      },
    ];
    const ctx = {
      db: {
        get: vi.fn().mockResolvedValue(job),
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            take: vi.fn().mockResolvedValue(allPipes),
            unique: vi.fn().mockResolvedValue(null),
          })),
        })),
        delete: vi.fn(),
        patch: vi.fn(),
      },
      scheduler: { runAfter: vi.fn() },
    };

    await expect(
      processPipeDeletionOperation(ctx as any, "job-1" as any, scheduleNext),
    ).rejects.toThrow("Pipe deletion balance changed");
    expect(ctx.db.delete).not.toHaveBeenCalled();
    expect(ctx.db.patch).not.toHaveBeenCalled();
  });

  it("credits the balance and restores instant settlement after deleting a root's last child", async () => {
    const job = {
      _id: "job-1",
      userId: "user-1",
      parentPipeId: "parent",
      memberPipeIds: ["child"],
      initialBalance: 30,
      phase: "readyToFinalize",
      historySource: "events",
      deleteTransactions: true,
    };
    const allPipes = [
      {
        _id: "parent",
        userId: "user-1",
        priority: 0,
        fed: 100,
        spent: 0,
        capUpdateValue: 25,
        cronNextDate: 1000,
        cronInterval: { interval: 1, unit: "months" },
      },
      {
        _id: "child",
        userId: "user-1",
        parentId: "parent",
        deletionJobId: "job-1",
        priority: 0,
        fed: 40,
        spent: 10,
      },
    ];
    const take = vi.fn().mockResolvedValue(allPipes);
    const ctx = {
      db: {
        get: vi.fn().mockResolvedValue(job),
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({ take, unique: vi.fn().mockResolvedValue(null) })),
        })),
        delete: vi.fn(),
        patch: vi.fn(),
      },
      scheduler: { runAfter: vi.fn() },
    };

    await processPipeDeletionOperation(
      ctx as any,
      "job-1" as any,
      scheduleNext,
    );

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "parent", {
      fed: 130,
      spent: 0,
      rule: "instant_settlement",
      contingencyPipeId: undefined,
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
    expect(ctx.db.delete).toHaveBeenCalledWith("pipes", "child");
    expect(ctx.db.patch).toHaveBeenCalledWith("pipeDeletionJobs", "job-1", {
      phase: "complete",
    });
    expect(ctx.scheduler.runAfter).not.toHaveBeenCalled();
  });

  it("uses pending external adjustment when validating the final balance", async () => {
    const job = {
      _id: "job-1",
      userId: "user-1",
      parentPipeId: "parent",
      memberPipeIds: ["child"],
      initialBalance: 20,
      phase: "readyToFinalize",
      historySource: "events",
      deleteTransactions: true,
    };
    const allPipes = [
      { _id: "parent", userId: "user-1", priority: 0, fed: 100, spent: 0 },
      {
        _id: "child",
        userId: "user-1",
        parentId: "parent",
        deletionJobId: "job-1",
        priority: 0,
        fed: 40,
        spent: 10,
        pendingFedAdjustment: -10,
      },
    ];
    const ctx = {
      db: {
        get: vi.fn().mockResolvedValue(job),
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            take: vi.fn().mockResolvedValue(allPipes),
            unique: vi.fn().mockResolvedValue(null),
          })),
        })),
        delete: vi.fn(),
        patch: vi.fn(),
      },
      scheduler: { runAfter: vi.fn() },
    };

    await processPipeDeletionOperation(
      ctx as any,
      "job-1" as any,
      scheduleNext,
    );

    expect(ctx.db.patch).toHaveBeenCalledWith("pipes", "parent", {
      fed: 120,
      spent: 0,
      rule: "instant_settlement",
      contingencyPipeId: undefined,
      capUpdateValue: undefined,
      cronNextDate: undefined,
      cronInterval: undefined,
    });
  });

  it.each([
    {
      name: "a sibling survives",
      extraPipes: [
        {
          _id: "sibling",
          userId: "user-1",
          parentId: "parent",
          priority: 0,
          capacity: 100,
          fed: 0,
          spent: 0,
        },
      ],
    },
    {
      name: "the surviving parent is nested",
      parentId: "root",
      extraPipes: [
        {
          _id: "root",
          userId: "user-1",
          priority: 0,
          capacity: 0,
          fed: 0,
          spent: 0,
        },
      ],
    },
  ])("does not restore the root default when $name", async ({ parentId, extraPipes }) => {
    const job = {
      _id: "job-1",
      userId: "user-1",
      parentPipeId: "parent",
      memberPipeIds: ["child"],
      initialBalance: 30,
      phase: "readyToFinalize",
      historySource: "events",
      deleteTransactions: true,
    };
    const allPipes = [
      {
        _id: "parent",
        userId: "user-1",
        parentId,
        priority: 0,
        capacity: 0,
        fed: 100,
        spent: 0,
      },
      {
        _id: "child",
        userId: "user-1",
        parentId: "parent",
        deletionJobId: "job-1",
        priority: 0,
        capacity: 100,
        fed: 40,
        spent: 10,
      },
      ...extraPipes,
    ];
    const ctx = {
      db: {
        get: vi.fn().mockResolvedValue(job),
        query: vi.fn(() => ({
          withIndex: vi.fn(() => ({
            take: vi.fn().mockResolvedValue(allPipes),
            unique: vi.fn().mockResolvedValue(null),
          })),
        })),
        insert: vi.fn().mockResolvedValueOnce("source").mockResolvedValueOnce("destination"),
        delete: vi.fn(),
        patch: vi.fn(),
      },
      scheduler: { runAfter: vi.fn() },
    };

    await processPipeDeletionOperation(
      ctx as any,
      "job-1" as any,
      scheduleNext,
    );

    const parentPatch = ctx.db.patch.mock.calls.find(
      ([table, id]) => table === "pipes" && id === "parent",
    )?.[2];
    expect(parentPatch).not.toHaveProperty("rule");
  });
});
