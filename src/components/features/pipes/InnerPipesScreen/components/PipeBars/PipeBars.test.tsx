// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PipeBars } from "./PipeBars";

describe("PipeBars", () => {
  it("splits projected spending into actual spending and possible coverage with one combined amount", () => {
    render(<PipeBars fed={10000} capacity={10000} spent={4000} coverageProvidedCents={4000} />);
    expect(screen.getByTestId("bar-spent-fill").style.width).toBe("40%");
    const coverage = screen.getByTestId("bar-spent-coverage-fill");
    expect(coverage.style.left).toBe("40%");
    expect(coverage.style.width).toBe("40%");
    expect(screen.getByText("80.00")).toBeTruthy();
    expect(screen.queryByText(/spent \+/)).toBeNull();
  });

  it("does not show a warning segment at zero coverage", () => {
    render(<PipeBars fed={10000} capacity={10000} spent={10000} coverageProvidedCents={0} />);
    expect(screen.queryByTestId("bar-spent-coverage-fill")).toBeNull();
    expect(screen.getByTestId("bar-spent-fill").style.width).toBe("100%");
  });

  it("keeps refunds distinct from possible coverage", () => {
    render(<PipeBars fed={10000} capacity={10000} spent={-4000} coverageProvidedCents={4000} />);
    expect(screen.getByTestId("bar-spent-coverage-fill").style.left).toBe("0%");
    expect(screen.getByText("0.00")).toBeTruthy();
  });

  it("shows a coverage-only spent row for an instant-settlement donor", () => {
    render(<PipeBars fed={10000} capacity={10000} spent={0} instantLeaf coverageProvidedCents={4000} />);
    expect(screen.getByTestId("bar-spent-coverage-fill").style.width).toBe("40%");
    expect(screen.getByText("40.00")).toBeTruthy();
  });

  it("uses signed capacity to scale funding and spending", () => {
    const { container } = render(<PipeBars fed={5000} spent={1000} capacity={-10000} />);

    expect(container.textContent).toMatch(/fed.*capacity.*spent/);
    expect(screen.getByText("-100.00")).toBeDefined();
    expect(screen.getByTestId("bar-capacity-fill").style.width).toBe("100%");
    expect(screen.getByTestId("bar-fed-fill").style.width).toBe("50%");
    expect(screen.getByTestId("bar-spent-fill").style.width).toBe("10%");
  });

  it("shows zero capacity alongside funding and spending", () => {
    render(<PipeBars fed={5000} spent={1000} capacity={0} />);
    expect(screen.getByText("capacity")).toBeDefined();
    expect(screen.getByText("0.00")).toBeDefined();
    expect(screen.getByText("50.00")).toBeDefined();
    expect(screen.getByText("10.00")).toBeDefined();
  });

  it("overlays a positive external adjustment at the beginning of the fed bar", () => {
    render(
      <PipeBars
        fed={5000}
        spent={4500}
        capacity={5000}
        pendingFedAdjustment={500}
      />,
    );

    const adjustment = screen.getByTestId("bar-fed-adjustment-fill");
    expect(adjustment.style.left).toBe("0%");
    expect(adjustment.style.width).toBe("10%");
    expect(screen.queryByText("55.00")).toBeNull();
  });

  it("overlays a negative external adjustment at the end of the fed bar", () => {
    render(
      <PipeBars
        fed={15000}
        spent={14415}
        capacity={15000}
        pendingFedAdjustment={-900}
      />,
    );

    const adjustment = screen.getByTestId("bar-fed-adjustment-fill");
    expect(adjustment.style.left).toBe("94%");
    expect(adjustment.style.width).toBe("6%");
  });

  it("hides zero spending on an instant-settlement leaf", () => {
    render(
      <PipeBars
        fed={150000}
        spent={0}
        capacity={200000}
        instantLeaf
      />,
    );
    expect(screen.queryByText("spent")).toBeNull();
    expect(screen.queryByTestId("bar-spent-fill")).toBeNull();
    expect(screen.getByTestId("bar-fed-fill")).toBeDefined();
    expect(screen.getByTestId("bar-capacity-fill")).toBeDefined();
  });

  it("keeps nonzero spending visible on instant-settlement leaves", () => {
    render(
      <PipeBars
        fed={150000}
        spent={120000}
        instantLeaf
        capacity={200000}
      />,
    );
    expect(screen.getByTestId("bar-spent-fill")).toBeDefined();
  });

  it("labels boiler contributions without hiding spending by source type", () => {
    const { container } = render(
      <PipeBars
        fed={10000}
        spent={100000}
        capacity={10000}
        contributedFed={20000}
      />,
    );

    expect(screen.getByText("contributed")).toBeDefined();
    expect(container.textContent).toMatch(/fed.*capacity.*contributed.*spent/);
    expect(screen.getByTestId("bar-capacity-fill").style.width).toBe("10%");
    expect(screen.getByTestId("bar-contributed-fill").style.width).toBe("20%");
    expect(screen.getByTestId("bar-spent-fill")).toBeDefined();
    expect(screen.getByTestId("bar-fed-fill").style.width).toBe("10%");
  });
});
