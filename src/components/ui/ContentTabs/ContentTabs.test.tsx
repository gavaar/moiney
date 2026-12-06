// @vitest-environment jsdom
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { PillGroup } from "@ui/PillGroup/PillGroup";
import { ContentTabs } from "./ContentTabs";

vi.mock("@ui/Icon", () => ({ Icon: () => null }));

function Example() {
  const [state, setState] = useState<{ value: "stats" | "latest"; expanded: boolean }>({
    value: "stats",
    expanded: true,
  });
  return (
    <ContentTabs
      options={[
        { value: "stats", label: "Stats", renderContent: () => <button>Explain balance</button> },
        { value: "latest", label: "Latest", renderContent: () => <button>Open transaction</button> },
      ]}
      value={state.value}
      expanded={state.expanded}
      onChange={(value, expanded) => setState({ value, expanded })}
      accessibilityLabel="Pipe details"
    />
  );
}

it("keeps the full tab height available with and without a collapse control", () => {
  render(
    <>
      <Example />
      <PillGroup options={[{ value: "pipe", label: "Pipe" }]} value="pipe" onChange={() => {}} accessibilityLabel="Create" />
    </>,
  );

  for (const tabList of screen.getAllByRole("tablist")) {
    expect(parseFloat(getComputedStyle(tabList).minHeight)).toBeGreaterThanOrEqual(32);
  }
});

it("switches visible panels and opens the tapped tab from a collapsed state", async () => {
  const user = userEvent.setup();
  render(<Example />);

  const stats = screen.getByRole("tab", { name: "Stats", selected: true });
  const latest = screen.getByRole("tab", { name: "Latest", selected: false });
  expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Open transaction" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Collapse Pipe details", expanded: true }));
  expect(screen.queryByRole("tabpanel")).toBeNull();
  expect(screen.queryByRole("button", { name: "Explain balance" })).toBeNull();

  await user.click(latest);
  expect(latest.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel", { name: "Latest" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Explain balance" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Collapse Pipe details", expanded: true }));
  await user.click(screen.getByRole("button", { name: "Expand Pipe details", expanded: false }));
  expect(screen.getByRole("tabpanel", { name: "Latest" })).toBeDefined();

  await user.click(stats);
  expect(screen.getByRole("tabpanel", { name: "Stats" })).toBeDefined();
});
