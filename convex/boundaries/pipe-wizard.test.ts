// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it, vi, afterEach } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async ctx => {
    const userId = await ctx.db.insert("users", { username: "alice", email: "alice@example.com", password: "hash" });
    const root = await ctx.db.insert("pipes", { userId, name: "Root", icon: "pipe", priority: 0, capacity: 0, fed: 1000, spent: 0 });
    const source = await ctx.db.insert("pipes", { userId, parentId: root, name: "Source", icon: "pipe", priority: 0, capacity: 100, fed: 0, spent: 0, rule: "instant_settlement" });
    const donor = await ctx.db.insert("pipes", { userId, parentId: root, name: "Reserve", icon: "pipe", priority: 1, capacity: 500, fed: 0, spent: 0 });
    return { userId, root, source, donor };
  });
  return { t, auth: t.withIdentity({ subject: ids.userId }), ...ids };
}

describe("pipe wizard saves", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps the original balance period through deadline edits and switches between scheduled rules", async () => {
    vi.useFakeTimers();
    const created = Date.UTC(2026, 0, 20, 12);
    vi.setSystemTime(created);
    const { auth, root } = await setup();
    const pipeId = await auth.mutation(api.pipes.addPipe, {
      parentId: root,
      name: "Trip",
      icon: "pipe",
      priority: 2,
      capacity: 30000,
      ruleConfig: { rule: "self_destruct", starting: Date.UTC(2026, 1, 19) },
    });
    const read = async () => (await auth.query(api.pipes.getPipes, {})).find(pipe => pipe._id === pipeId);
    expect(await read()).toMatchObject({ balancePeriodStart: created });

    vi.setSystemTime(Date.UTC(2026, 1, 2, 12));
    await auth.mutation(api.pipes.updatePipeRule, { pipeId, rule: "self_destruct", starting: Date.UTC(2026, 1, 24) });
    expect(await read()).toMatchObject({ balancePeriodStart: created, cronNextDate: Date.UTC(2026, 1, 24, 5) });
    await auth.mutation(api.pipes.updatePipe, {
      pipeId, ruleConfig: { rule: "cron", interval: 1, unit: "months", starting: Date.UTC(2026, 2, 1) },
    });
    expect(await read()).toMatchObject({ balancePeriodStart: created, cronNextDate: Date.UTC(2026, 2, 1, 5) });
  });

  it("shows legacy inner pipes as automatic before migration and leaves roots without a funding mode", async () => {
    const { t, auth, root, source } = await setup();
    const catalog = await auth.query(api.pipes.getPipes, {});
    expect(catalog.find(pipe => pipe._id === root)).not.toHaveProperty("fundingMode");
    expect(catalog.find(pipe => pipe._id === source)?.fundingMode).toBe("automatic");
    expect(await t.run(ctx => ctx.db.get("pipes", source))).not.toHaveProperty("fundingMode");
  });

  it("defaults new inner pipes to manual funding and accepts automatic funding independently of settlement", async () => {
    const { t, auth, root } = await setup();
    const child = { parentId: root, icon: "pipe", priority: 2, capacity: 100 };
    const manual = await auth.mutation(api.pipes.addPipe, {
      ...child, name: "Trip", ruleConfig: { rule: "instant_settlement" },
    });
    expect(await t.run(ctx => ctx.db.get("pipes", manual))).toMatchObject({
      fundingMode: "manual", rule: "instant_settlement",
    });

    const automatic = await auth.mutation(api.pipes.addPipe, {
      ...child, name: "Reserve", fundingMode: "automatic",
    });
    const saved = await t.run(ctx => ctx.db.get("pipes", automatic));
    expect(saved?.fundingMode).toBe("automatic");
    expect(saved?.rule).toBeUndefined();
  });

  it("keeps funding independent of priority, settlement and the transition to a parent", async () => {
    const { t, auth, source } = await setup();
    const read = () => t.run(ctx => ctx.db.get("pipes", source));
    const before = await read();
    await auth.mutation(api.pipes.updatePipe, { pipeId: source, fundingMode: "manual" });
    expect(await read()).toEqual({ ...before, fundingMode: "manual" });

    await auth.mutation(api.pipes.addPipe, {
      parentId: source, name: "Child", icon: "pipe", priority: 1, capacity: 100,
    });
    await auth.mutation(api.pipes.updatePipe, { pipeId: source, priority: 3 });
    const parent = await read();
    expect(parent).toMatchObject({ priority: 3, rule: "cron", fundingMode: "manual" });
    await auth.mutation(api.pipes.updatePipe, { pipeId: source, fundingMode: "automatic" });
    expect(await read()).toMatchObject({
      priority: 3, rule: "cron", cronNextDate: parent?.cronNextDate, fundingMode: "automatic",
    });
  });

  it("rejects a root funding mode without saving other edits", async () => {
    const { t, auth, root } = await setup();
    const before = await t.run(ctx => ctx.db.get("pipes", root));
    await expect(auth.mutation(api.pipes.updatePipe, { pipeId: root, name: "Changed", fundingMode: "manual" }))
      .rejects.toMatchObject({ data: { code: "FUNDING_MODE_REQUIRES_PARENT" } });
    expect(await t.run(ctx => ctx.db.get("pipes", root))).toEqual(before);
  });

  it("reconciles an intermediate pipe immediately on opting in and keeps its funds on opting out", async () => {
    const { t, auth } = await setup();
    const root = await auth.mutation(api.pipes.addFeed, { name: "Main", icon: "wallet", initialFed: 60 });
    const group = await auth.mutation(api.pipes.addPipe, {
      parentId: root, name: "Travel", icon: "map", priority: 1, capacity: 100,
    });
    const child = await auth.mutation(api.pipes.addPipe, {
      parentId: group, name: "Train", icon: "train", priority: 1, capacity: 100, fundingMode: "automatic",
    });
    const balances = () => t.run(ctx => Promise.all([root, group, child].map(async id =>
      (await ctx.db.get("pipes", id))?.fed,
    )));
    expect(await balances()).toEqual([60, 0, 0]);
    await auth.mutation(api.pipes.updatePipe, { pipeId: group, fundingMode: "automatic" });
    expect(await balances()).toEqual([0, 0, 60]);

    await auth.mutation(api.pipes.updatePipe, { pipeId: group, fundingMode: "manual" });
    expect(await balances()).toEqual([0, 0, 60]);
    await auth.mutation(api.financialOperations.create, { to: root, title: "Income", value: 50, date: 1 });
    expect(await balances()).toEqual([50, 0, 60]);
    const catalog = await auth.query(api.pipes.getPipes, {});
    expect(catalog.find(pipe => pipe._id === root)).toMatchObject({ capacity: 100, fed: 110 });
    expect(catalog.find(pipe => pipe._id === group)).toMatchObject({ capacity: 100, fed: 60, fundingMode: "manual" });
  });

  it("uses the saved mode and capacity together when collecting excess or drawing credit", async () => {
    const { t, auth } = await setup();
    const root = await auth.mutation(api.pipes.addFeed, { name: "Main", icon: "wallet", initialFed: 80 });
    const pipeId = await auth.mutation(api.pipes.addPipe, {
      parentId: root, name: "Trip", icon: "map", priority: 1, capacity: 100, fundingMode: "automatic",
    });
    await auth.mutation(api.pipes.updatePipe, { pipeId, fundingMode: "manual", capacity: 20 });
    expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({ capacity: 20, fed: 80 });
    await auth.mutation(api.pipes.updatePipe, { pipeId, fundingMode: "automatic", capacity: -50 });
    expect(await t.run(ctx => ctx.db.get("pipes", pipeId))).toMatchObject({ capacity: -50, fed: -50 });
    expect(await t.run(ctx => ctx.db.get("pipes", root))).toMatchObject({ fed: 130 });
  });

  it.each(["updatePipe", "updatePipeRule"] as const)("enforces instant-only childless feeds through %s", async endpoint => {
    const { t, auth } = await setup();
    const root = await auth.mutation(api.pipes.addFeed, { name: "Wallet", icon: "pipe", initialFed: 1000 });
    const before = await t.run(ctx => ctx.db.get("pipes", root));
    const configurations = [{}, { rule: "spend_overflow" as const }, { rule: "instant_settlement" as const, capUpdateValue: 100 }];
    for (const ruleConfig of configurations) {
      await expect(endpoint === "updatePipe"
        ? auth.mutation(api.pipes.updatePipe, { pipeId: root, name: "Changed", ruleConfig })
        : auth.mutation(api.pipes.updatePipeRule, { pipeId: root, ...ruleConfig }))
        .rejects.toMatchObject({ data: { code: "ROOT_REQUIRES_INSTANT_SETTLEMENT" } });
      expect(await t.run(ctx => ctx.db.get("pipes", root))).toEqual(before);
    }
  });

  it.each(["updatePipe", "updatePipeRule"] as const)("leaves an unchanged overdue rule and funding untouched through %s", async endpoint => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 8, 3, 12));
    const { t, auth, source } = await setup();
    const starting = Date.UTC(2026, 8, 1, 5);
    const ruleConfig = { rule: "cron", interval: 1, unit: "days", starting, capUpdateValue: 100 } as const;
    await t.run(ctx => ctx.db.patch("pipes", source, {
      rule: "cron", cronInterval: { interval: 1, unit: "days" }, cronNextDate: starting, capUpdateValue: 100,
    }));
    const snapshot = () => t.run(ctx => ctx.db.query("pipes").collect());
    const before = await snapshot();

    if (endpoint === "updatePipe") await auth.mutation(api.pipes.updatePipe, { pipeId: source, ruleConfig });
    else await auth.mutation(api.pipes.updatePipeRule, { pipeId: source, ...ruleConfig });

    expect(await snapshot()).toEqual(before);
  });

  it("atomically changes details, capacity, rule and contingency against the intended rule", async () => {
    const { t, auth, source, donor } = await setup();
    await auth.mutation(api.pipes.updatePipe, {
      pipeId: source,
      name: "Updated",
      capacity: -100,
      ruleConfig: { rule: "spend_overflow", capUpdateValue: 200 },
      contingencyPipeId: donor
    });
    expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject({
      name: "Updated",
      capacity: -100,
      rule: "spend_overflow",
      capUpdateValue: 200,
      contingencyPipeId: donor,
      spent: 0
    });
    const pipes = await t.run(ctx => ctx.db.query("pipes").collect());
    expect(pipes.reduce((sum, pipe) => sum + pipe.fed - pipe.spent, 0)).toBe(1000);
  });

  it("rolls back every field when the combined save has an invalid donor", async () => {
    const { t, auth, source, root } = await setup();
    const before = await t.run(ctx => ctx.db.get("pipes", source));
    await expect(auth.mutation(api.pipes.updatePipe, {
      pipeId: source,
      name: "Updated",
      capacity: 400,
      fundingMode: "manual",
      ruleConfig: { rule: "spend_overflow" },
      contingencyPipeId: root
    })).rejects.toMatchObject({ data: { code: "INVALID_CONTINGENCY_TARGET" } });
    expect(await t.run(ctx => ctx.db.get("pipes", source))).toEqual(before);
  });

  it("adds each due credit to the entered capacity, including the selected starting day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 8, 3, 12));
    const { t, auth, source } = await setup();
    await auth.mutation(api.pipes.updatePipe, {
      pipeId: source,
      capacity: 300,
      ruleConfig: { rule: "cron", capUpdateValue: 100, interval: 1, unit: "days", starting: Date.UTC(2026, 8, 1, 12) }
    });
    expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject({ capacity: 600, cronNextDate: Date.UTC(2026, 8, 4, 5) });
  });

  it("creates a child with its contingency atomically", async () => {
    const { t, auth, root, donor } = await setup();
    const child = await auth.mutation(api.pipes.addPipe, {
      parentId: root,
      name: "Child",
      icon: "pipe",
      priority: 0,
      capacity: 100,
      contingencyPipeId: donor
    });
    expect(await t.run(ctx => ctx.db.get("pipes", child))).toMatchObject({ contingencyPipeId: donor });
  });

  it("rolls back child creation and owner resets when the donor is invalid", async () => {
    const { t, auth, source, root } = await setup();
    const before = await t.run(ctx => ctx.db.query("pipes").collect());
    await expect(auth.mutation(api.pipes.addPipe, {
      parentId: source,
      name: "Child",
      icon: "pipe",
      priority: 0,
      capacity: 100,
      contingencyPipeId: root
    })).rejects.toMatchObject({ data: { code: "INVALID_CONTINGENCY_TARGET" } });
    expect(await t.run(ctx => ctx.db.query("pipes").collect())).toEqual(before);
  });

  it("clears incompatible contingency together with the other edits", async () => {
    const { t, auth, source, donor } = await setup();
    await auth.mutation(api.pipes.updatePipe, { pipeId: source, ruleConfig: {}, contingencyPipeId: donor });
    await auth.mutation(api.pipes.updatePipe, { pipeId: source, name: "Updated", ruleConfig: { rule: "instant_settlement" }, contingencyPipeId: null });
    const pipe = await t.run(ctx => ctx.db.get("pipes", source));
    expect(pipe).toMatchObject({ name: "Updated", rule: "instant_settlement" });
    expect(pipe).not.toHaveProperty("contingencyPipeId");
  });

  it("preserves a live cron schedule and capacity on details-only edits", async () => {
    const { t, auth, source } = await setup();
    const schedule = {
      rule: "cron" as const,
      capacity: 700,
      capUpdateValue: 200,
      cronNextDate: Date.UTC(2099, 0, 1, 5),
      cronInterval: { interval: 1, unit: "months" as const }
    };
    await t.run(ctx => ctx.db.patch("pipes", source, schedule));
    await auth.mutation(api.pipes.updatePipe, { pipeId: source, name: "Updated" });
    expect(await t.run(ctx => ctx.db.get("pipes", source))).toMatchObject(schedule);
  });

  it("requires authentication and ownership for a combined save", async () => {
    const { t, source } = await setup();
    const stranger = await t.run(ctx => ctx.db.insert("users", { username: "bob", email: "bob@example.com", password: "hash" }));
    const command = { pipeId: source, name: "Updated", ruleConfig: { rule: "spend_overflow" as const } };
    await expect(t.mutation(api.pipes.updatePipe, command)).rejects.toThrow();
    await expect(t.withIdentity({ subject: stranger }).mutation(api.pipes.updatePipe, command))
      .rejects.toMatchObject({ data: { code: "PIPE_NOT_FOUND" } });
  });

  it.each([100, -100, 0])("rejects a capacity edit of %i on roots and inner pipes with children atomically", async capacity => {
    const { t, auth, root, source } = await setup();
    await auth.mutation(api.pipes.addPipe, {
      parentId: source, name: "Child", icon: "pipe", priority: 1, capacity: 100,
    });
    const snapshot = () => t.run(ctx => ctx.db.query("pipes").collect());
    const before = await snapshot();
    for (const pipeId of [root, source]) {
      await expect(auth.mutation(api.pipes.updatePipe, { pipeId, capacity, name: "Changed" }))
        .rejects.toMatchObject({ data: { code: "CAPACITY_REQUIRES_LEAF" } });
      expect(await snapshot()).toEqual(before);
    }
  });

  it.each([undefined, 100])("rejects rules on parents without saving details, with capacity %s", async capacity => {
    const { t, auth, root } = await setup();
    await expect(auth.mutation(api.pipes.updatePipe, {
      pipeId: root, name: "Updated", capacity, ruleConfig: { rule: "cron", interval: 1, unit: "days", starting: Date.now() },
    }))
      .rejects.toMatchObject({ data: { code: "RULE_REQUIRES_LEAF" } });
    expect(await t.run(ctx => ctx.db.get("pipes", root))).toMatchObject({ name: "Root" });
  });

  it("does not manually settle an intermediate pipe", async () => {
    const { t, auth, root } = await setup();
    const before = await t.run(ctx => ctx.db.get("pipes", root));
    await expect(auth.mutation(api.pipes.executePipeRuleNow, { pipeId: root }))
      .rejects.toMatchObject({ data: { code: "RULE_REQUIRES_LEAF" } });
    expect(await t.run(ctx => ctx.db.get("pipes", root))).toEqual(before);
  });

  it("rejects root Self-destruct and invalid combined schedules atomically", async () => {
    const { t, auth, source, root } = await setup();
    const before = await t.run(ctx => ctx.db.get("pipes", source));
    await expect(auth.mutation(api.pipes.updatePipe, { pipeId: root, name: "Updated", ruleConfig: { rule: "self_destruct", starting: Date.UTC(2099, 0, 1) } }))
      .rejects.toMatchObject({ data: { code: "SELF_DESTRUCT_REQUIRES_CHILD_LEAF" } });
    await expect(auth.mutation(api.pipes.updatePipe, {
      pipeId: source,
      capacity: 500,
      name: "Updated",
      ruleConfig: { rule: "cron", interval: 0, unit: "days", starting: Date.now() }
    })).rejects.toThrow();
    expect(await t.run(ctx => ctx.db.get("pipes", source))).toEqual(before);
  });
});
