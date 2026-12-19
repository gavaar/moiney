import { expect, it } from "vitest";
import { scheduledRules } from "./scheduledRules";

const now = Date.UTC(2027, 0, 15, 5);
const due = { rule: "cron", cronNextDate: now, cronInterval: { interval: 1, unit: "days" }, priority: 1 } as const;

it("orders by occurrence, depth, priority and ID, excluding frozen trees and trees awaiting deletion", () => {
  const schedule = scheduledRules([
    { ...due, _id: "root" },
    { ...due, _id: "b", parentId: "root" },
    { ...due, _id: "a", parentId: "root" },
    { ...due, _id: "deep", parentId: "b", priority: 2 },
    { ...due, _id: "earlier", cronNextDate: now - 86400000 },
    { ...due, _id: "waiting" },
    { ...due, _id: "expiring", rule: "self_destruct", parentId: "waiting" },
    { ...due, _id: "blocked" },
    { ...due, _id: "frozen", parentId: "blocked", deletionJobId: "job" },
  ], now);
  expect(schedule.groups.map(group => group.entries.map(entry => entry.pipe._id))).toEqual([
    ["earlier"], ["deep"], ["a", "b"], ["root"],
  ]);
  expect(schedule.nextSelfDestruct?._id).toBe("expiring");
});

it("reserves eligible claims together at their deepest group, keeping other priorities separate", () => {
  const { groups } = scheduledRules([
    { _id: "root", priority: 0 },
    { _id: "branch", priority: 0, parentId: "root" },
    { _id: "donor", priority: 0, parentId: "root" },
    { ...due, _id: "a", parentId: "root", contingencyPipeId: "donor" },
    { ...due, _id: "b", parentId: "branch", contingencyPipeId: "donor" },
    { ...due, _id: "c", parentId: "root", priority: 2, contingencyPipeId: "donor" },
    { ...due, _id: "d", parentId: "root", contingencyPipeId: "branch" },
  ], now);
  expect(groups.map(group => [...group.claimsByDonor].map(([id, claims]) =>
    [id, claims.map(pipe => pipe._id)]))).toEqual([
    [["donor", ["b", "a"]]], [], [["donor", ["c"]]],
  ]);
});
