import { describe, expect, it } from "vitest";
import { previewChildContingencyOptions } from "./contingencyEligibility";

describe("creation contingency preview", () => {
  const pipes = [
    { id: "root" },
    { id: "owner", parentId: "root", contingencyPipeId: "reserve" },
    { id: "reserve", parentId: "root" },
    { id: "former-source", parentId: "root", contingencyPipeId: "owner" },
    { id: "other-root" },
  ];
  it("uses post-creation topology after owner and incoming contingency resets", () => {
    expect(previewChildContingencyOptions(pipes, "owner")).toEqual(["former-source", "reserve"]);
  });
  it("releases every source of the new parent but keeps unrelated coverage in place", () => {
    const shared = [
      { id: "root" },
      { id: "owner", parentId: "root" },
      { id: "a", parentId: "root", contingencyPipeId: "owner" },
      { id: "b", parentId: "root", contingencyPipeId: "owner" },
      { id: "c", parentId: "root", contingencyPipeId: "reserve" },
      { id: "reserve", parentId: "root" },
    ];
    expect(previewChildContingencyOptions(shared, "owner")).toEqual(["a", "b", "reserve"]);
  });
  it.each(["instant_settlement"] as const)("has no eligible contingency for %s", rule => {
    expect(previewChildContingencyOptions(pipes, "owner", rule)).toEqual([]);
  });
  it("previews self-destruct coverage using the post-creation topology", () => {
    expect(previewChildContingencyOptions(pipes, "owner", "self_destruct")).toEqual(["former-source", "reserve"]);
  });
  it("rejects missing or blocked owners", () => {
    expect(previewChildContingencyOptions(pipes, "missing")).toEqual([]);
    expect(previewChildContingencyOptions(pipes.map(pipe => ({ ...pipe, blocked: pipe.id === "owner" })), "owner")).toEqual([]);
  });
});
