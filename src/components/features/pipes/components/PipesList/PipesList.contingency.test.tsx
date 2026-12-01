// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Id } from "@convex/_generated/dataModel";
import type { PipeModel } from "@features/pipes/data/pipes";
import { colors } from "@/lib/styles";
import { PipesList } from "./PipesList";

const pipes: PipeModel[] = [
  { id: "root" as Id<"pipes">, name: "Main", icon: "wallet", priority: 0, capacity: 0, fed: 0, spent: 0 },
  {
    id: "source" as Id<"pipes">,
    parentId: "root" as Id<"pipes">,
    contingencyPipeId: "donor" as Id<"pipes">,
    name: "Groceries",
    icon: "cart-outline",
    priority: 0,
    capacity: 4000,
    fed: 4000,
    spent: 7000
  },
  {
    id: "donor" as Id<"pipes">,
    parentId: "root" as Id<"pipes">,
    name: "Reserve",
    icon: "cash-outline",
    priority: 1,
    capacity: 6000,
    fed: 6000,
    spent: 4000
  },
];
let mockAllPipes: PipeModel[];

vi.mock("@features/pipes/context/PipeCatalogContext", () => ({
  usePipeCatalog: () => ({ allPipes: mockAllPipes, childrenByParent: new Map(mockAllPipes.map(pipe => [pipe.id, mockAllPipes.filter(child => child.parentId === pipe.id)])) }),
}));
vi.mock("@features/pipes/components/EditPipeModal", () => ({
  EditPipeModal: ({ pipeId, entry = "settings", onClose }: { pipeId: string; entry?: "settings" | "typeOverview"; onClose: () => void }) => (
    <div role="dialog" aria-label={`Edit ${pipeId} (${entry})`}>
      <button onClick={onClose}>Close editor</button>
    </div>
  ),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ accountKey: "deployment:alice" }) }));

beforeEach(() => {
  localStorage.clear();
  mockAllPipes = pipes.map(pipe => ({ ...pipe }));
});

it("shows the selected donor inside a shield on expanded rows only", async () => {
  const { rerender } = render(<PipesList pipes={mockAllPipes.slice(1)} />);
  const source = await screen.findByRole("button", { name: "Groceries, contingency donor Reserve" });
  expect(within(source).getByTestId("coverage-shield").getAttribute("color")).toBe(colors.warning);
  const donorIcon = within(source).getByTestId("coverage-donor-icon");
  expect(donorIcon.getAttribute("name")).toBe("cash-outline");
  expect(donorIcon.getAttribute("color")).toBe(colors.background);
  expect(within(screen.getByRole("button", { name: "Reserve" })).queryByTestId("coverage-shield")).toBeNull();
  mockAllPipes[1].spent = 4000;
  rerender(<PipesList pipes={mockAllPipes.slice(1)} />);
  expect(within(source).getByTestId("coverage-shield").getAttribute("color")).toBe(colors.secondaryMuted);
  expect(within(source).getByTestId("coverage-donor-icon").getAttribute("color")).toBe(colors.text);
});

it("does not add the coverage badge to minimized tiles", async () => {
  localStorage.setItem("moiney:pipe-views:deployment%3Aalice", '["source"]');
  render(<PipesList pipes={pipes.slice(1)} />);
  const tile = await screen.findByRole("button", { name: "Groceries" });
  expect(within(tile).getByTestId("liquidity")).toBeTruthy();
  expect(within(tile).queryByTestId("coverage-shield")).toBeNull();
});

it("shows the shared donor forecast next to actual spending and clears it when funding is exhausted", async () => {
  mockAllPipes[1].spent = 8000;
  mockAllPipes[2].fed = 10000;
  const { rerender } = render(<PipesList pipes={mockAllPipes.slice(1)} />);
  const donor = await screen.findByRole("button", { name: "Reserve" });
  expect(within(donor).getByTestId("spent-bar").style.width).toBe("40%");
  expect(within(donor).getByTestId("coverage-provided-bar").style.left).toBe("40%");
  expect(within(donor).getByTestId("coverage-provided-bar").style.width).toBe("40%");
  const source = screen.getByRole("button", { name: "Groceries, contingency donor Reserve" });
  expect(within(source).queryByTestId("coverage-provided-bar")).toBeNull();
  mockAllPipes[2].spent = 10000;
  rerender(<PipesList pipes={mockAllPipes.slice(1)} />);
  expect(within(donor).queryByTestId("coverage-provided-bar")).toBeNull();
});

it("does not show the donor forecast on minimized tiles", async () => {
  localStorage.setItem("moiney:pipe-views:deployment%3Aalice", '["donor"]');
  render(<PipesList pipes={mockAllPipes.slice(1)} />);
  const tile = await screen.findByRole("button", { name: "Reserve" });
  expect(within(tile).getByTestId("liquidity")).toBeTruthy();
  expect(within(tile).queryByTestId("coverage-provided-bar")).toBeNull();
});

it("opens the standard editor from a row gear without selecting the pipe", async () => {
  const user = userEvent.setup();
  const onSelectPipe = vi.fn();
  const deleting = { ...mockAllPipes[2], deletionJobId: "job" as Id<"pipeDeletionJobs"> };
  render(<PipesList pipes={[...mockAllPipes.slice(0, 2), deleting]} onSelectPipe={onSelectPipe} />);

  for (const [name, id] of [["Main", "root"], ["Groceries", "source"]]) {
    await user.click(await screen.findByRole("button", { name: `Edit ${name}` }));
    expect(screen.getByRole("dialog", { name: `Edit ${id} (settings)` })).toBeDefined();
    expect(onSelectPipe).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Close editor" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  }

  expect(screen.getByRole("button", { name: "Edit Reserve" }).getAttribute("aria-disabled")).toBe("true");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Groceries, contingency donor Reserve" }));
  expect(onSelectPipe).toHaveBeenCalledWith("source");
});

it("opens the first editor step from the type icon without selecting the pipe", async () => {
  const user = userEvent.setup();
  const onSelectPipe = vi.fn();
  render(<PipesList pipes={mockAllPipes.slice(1)} onSelectPipe={onSelectPipe} />);

  await user.click(await screen.findByRole("button", { name: "Edit type for Groceries" }));
  expect(screen.getByRole("dialog", { name: "Edit source (typeOverview)" })).toBeDefined();
  expect(onSelectPipe).not.toHaveBeenCalled();
});

it("labels a boiler's contributed principal separately from its current balance", async () => {
  const boiler: PipeModel = {
    ...mockAllPipes[0],
    sourceType: "boiler",
    contributedFed: 10000,
    capacity: 20000,
    fed: 15000,
  };
  render(<PipesList pipes={[boiler]} />);

  const row = await screen.findByRole("button", { name: "Main" });
  expect(within(row).getByText("150.00")).toBeDefined();
  expect(within(row).getByText("(contributed: 100.00)")).toBeDefined();
});

it("names the type icon action for the details available on feeds and parents", async () => {
  const user = userEvent.setup();
  const parent = mockAllPipes[1];
  mockAllPipes[2].parentId = parent.id;
  render(<PipesList pipes={mockAllPipes.slice(0, 2)} />);

  for (const pipe of mockAllPipes.slice(0, 2)) {
    await user.click(await screen.findByRole("button", { name: `Edit details for ${pipe.name}` }));
    expect(screen.getByRole("dialog", { name: `Edit ${pipe.id} (settings)` })).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Close editor" }));
  }
});

it("opens rule settings from a minimized leaf and omits the action for parents and deleting pipes", async () => {
  const user = userEvent.setup();
  const [root, leaf, donor] = mockAllPipes;
  const parent = { ...root, id: "parent" as Id<"pipes">, parentId: root.id, name: "Household" };
  const deleting = { ...donor, deletionJobId: "job" as Id<"pipeDeletionJobs"> };
  const child = { ...donor, id: "child" as Id<"pipes">, parentId: parent.id };
  mockAllPipes = [root, leaf, deleting, parent, child];
  localStorage.setItem("moiney:pipe-views:deployment%3Aalice", JSON.stringify([leaf.id, parent.id, deleting.id]));
  const onSelectPipe = vi.fn();
  render(<PipesList pipes={[leaf, parent, deleting]} onSelectPipe={onSelectPipe} />);

  fireEvent.contextMenu(await screen.findByRole("button", { name: leaf.name }));
  await user.click(await screen.findByRole("button", { name: "Rule settings" }));
  expect(screen.getByRole("dialog", { name: "Edit source (typeOverview)" })).toBeDefined();
  await user.click(screen.getByRole("button", { name: "Close editor" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  for (const pipe of [parent, deleting]) {
    fireEvent.contextMenu(await screen.findByRole("button", { name: pipe.name }));
    const maximize = await screen.findByRole("button", { name: "Maximize" });
    expect(screen.queryByRole("button", { name: "Rule settings" })).toBeNull();
    await user.click(maximize);
  }
  expect(onSelectPipe).not.toHaveBeenCalled();
});

it("runs the same funding action from an expanded feed and its minimized menu", async () => {
  const user = userEvent.setup();
  const feed = mockAllPipes[0];
  const onFund = vi.fn();
  const onSelectPipe = vi.fn();
  render(
    <PipesList
      pipes={[feed]}
      onSelectPipe={onSelectPipe}
      action={{
        icon: "add",
        accessibilityLabel: pipe => `Add money to ${pipe.name}`,
        menuLabel: "Add money",
        onPress: onFund,
      }}
    />,
  );

  await user.click(await screen.findByRole("button", { name: "Add money to Main" }));
  expect(onFund).toHaveBeenCalledExactlyOnceWith(feed);
  expect(screen.queryByRole("dialog")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Edit Main" }));
  expect(screen.getByRole("dialog", { name: "Edit root (settings)" })).toBeDefined();
  await user.click(screen.getByRole("button", { name: "Close editor" }));

  fireEvent.contextMenu(screen.getByRole("button", { name: "Main" }));
  await user.click(await screen.findByRole("button", { name: "Minimize" }));
  expect(screen.queryByRole("button", { name: "Add money to Main" })).toBeNull();
  fireEvent.contextMenu(screen.getByRole("button", { name: "Main" }));
  await user.click(await screen.findByRole("button", { name: "Add money" }));
  expect(onFund.mock.calls).toEqual([[feed], [feed]]);
  expect(screen.queryByRole("button", { name: "Maximize" })).toBeNull();
  expect(onSelectPipe).not.toHaveBeenCalled();
});
