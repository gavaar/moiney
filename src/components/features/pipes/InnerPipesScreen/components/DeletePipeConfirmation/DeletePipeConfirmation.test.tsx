// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { type Id } from "@convex/_generated/dataModel";
import { DeletePipeConfirmation } from "./DeletePipeConfirmation";
import type { PipeModel } from "@features/pipes/data/pipes";

const pId = (id: string) => id as Id<"pipes">;
const extraChildren: PipeModel[] = [];

const mockStartPipeDeletion = vi.fn();
const mockDeletionStatus = vi.fn();
const mockConvexQuery = vi.fn();
const mockInvalidateHistory = vi.fn().mockResolvedValue(undefined);

vi.mock("convex/react", () => ({
  useMutation: () => mockStartPipeDeletion,
  useQuery: () => mockDeletionStatus(),
  useConvex: () => ({ query: mockConvexQuery }),
}));

vi.mock("@features/transactions/cache/EventHistoryCacheContext", () => ({
  useOptionalEventHistoryCache: () => ({
    invalidateHistory: mockInvalidateHistory,
  }),
}));

const mockShowAlert = { success: vi.fn(), error: vi.fn() };
vi.mock("@ui/Alert", () => ({
  useAlert: () => mockShowAlert,
}));

vi.mock("@features/pipes/context/PipeCatalogContext", () => ({
  usePipeCatalog: () => ({
    pipesById: {
      pipe_root: { id: pId("pipe_root"), name: "Root Pipe", icon: "home-outline", parentId: undefined, priority: 0, capacity: 0, fed: 0, spent: 0 },
      pipe_child_1: { id: pId("pipe_child_1"), name: "Child 1", icon: "cafe", parentId: pId("pipe_root"), priority: 0, capacity: 0, fed: 0, spent: 0 },
      pipe_gc_1: { id: pId("pipe_gc_1"), name: "Grandchild 1", icon: "game-controller-outline", parentId: pId("pipe_child_1"), priority: 0, capacity: 0, fed: 0, spent: 0 },
      ...Object.fromEntries(extraChildren.map(pipe => [pipe.id, pipe])),
    },
    childrenByParent: new Map([
      [
        pId("pipe_root"), [
          { id: pId("pipe_child_1"), name: "Child 1", icon: "cafe", parentId: pId("pipe_root"), priority: 0, capacity: 0, fed: 0, spent: 0 },
           ...extraChildren,
        ]
      ],
      [pId("pipe_child_1"), [{ id: pId("pipe_gc_1"), name: "Grandchild 1", icon: "game-controller-outline", parentId: pId("pipe_child_1"), priority: 0, capacity: 0, fed: 0, spent: 0 },]],
    ]),
  }),
}));

describe("DeletePipeConfirmation", () => {
  beforeEach(() => {
    extraChildren.length = 0;
    extraChildren.push({
      id: pId("pipe_child_2"),
      name: "Child 2",
      icon: "car-sport-outline",
      parentId: pId("pipe_root"),
      priority: 0,
      capacity: 0,
      fed: 0,
      spent: 0,
    });
    mockStartPipeDeletion.mockResolvedValue({ jobId: pId("job-1"), phase: "processingTransactions" });
    mockDeletionStatus.mockReturnValue(undefined);
    mockConvexQuery.mockResolvedValue([]);
    mockInvalidateHistory.mockReset();
    mockInvalidateHistory.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("renders pipe name and descendant list", () => {
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );
    const rootPipeElements = screen.getAllByText("Root Pipe");
    expect(rootPipeElements.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Child 1")).toBeTruthy();
    expect(screen.getByText("Child 2")).toBeTruthy();
    expect(screen.getByText("Grandchild 1")).toBeTruthy();
  });

  it("retains collapse on reopen without changing the exhaustive deletion count or command", async () => {
    const props = { pipeId: pId("pipe_root"), onClose: vi.fn(), onDeleted: vi.fn() };
    const { rerender } = render(<DeletePipeConfirmation {...props} visible />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse Root Pipe" }));
    expect(screen.queryByText("Grandchild 1")).toBeNull();
    expect(screen.getByRole("button", { name: "Delete 4 pipes" })).toBeTruthy();
    expect(screen.getByText(/delete this pipe and all its child pipes/)).toBeTruthy();
    rerender(<DeletePipeConfirmation {...props} visible={false} />);
    rerender(<DeletePipeConfirmation {...props} visible />);
    expect(screen.queryByText("Grandchild 1")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete 4 pipes" })); });
    expect(mockStartPipeDeletion).toHaveBeenCalledWith({ pipeId: props.pipeId, deleteTransactions: false });
  });

  it("scopes an inner-pipe preview to that subtree, without selectable rows or outside ancestors", () => {
    render(<DeletePipeConfirmation visible pipeId={pId("pipe_child_1")} onClose={vi.fn()} onDeleted={vi.fn()} />);
    expect(screen.getByText(/Root Pipe.*funding, spending and pending adjustments/i)).toBeTruthy();
    expect(screen.queryByText("Root Pipe")).toBeNull();
    expect(screen.queryByText("Child 2")).toBeNull();
    expect(screen.getByText("Grandchild 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Collapse Child 1" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Grandchild 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete 2 pipes" })).toBeTruthy();
  });

  it("warns about immediate settlement when deleting the only child of a root", () => {
    extraChildren.length = 0;
    render(<DeletePipeConfirmation visible pipeId={pId("pipe_child_1")} onClose={vi.fn()} onDeleted={vi.fn()} />);
    expect(screen.getByText(/Root Pipe.*settle immediately/i)).toBeTruthy();
    expect(screen.queryByText(/move to other pipes/i)).toBeNull();
  });

  it("keeps a large subtree confirmation bounded without changing the deletion count", () => {
    extraChildren.push(...Array.from({ length: 200 }, (_, index) => ({
      id: pId(`extra-${index}`),
      parentId: pId("pipe_root"),
      name: `Extra child ${index}`,
      icon: "pipe",
      priority: 0,
      fed: 0,
      spent: 0,
      capacity: 0,
    })));
    render(<DeletePipeConfirmation visible pipeId={pId("pipe_root")} onClose={() => {}} onDeleted={() => {}} />);
    expect(screen.getByRole("button", { name: "Delete 204 pipes" })).toBeDefined();
    expect(screen.getAllByText(/^Extra child \d+$/).length).toBeLessThan(200);
  });

  it("renders warning box", () => {
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );
    expect(screen.getByText(/delete this pipe/)).toBeTruthy();
  });

  it("renders transactions checkbox", () => {
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );
    expect(screen.getByText("Delete orphaned transaction history")).toBeTruthy();
  });

  it("enables deletion immediately", () => {
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );
    const button = screen.getByText("Delete 4 pipes");
    expect(button).toBeTruthy();
  });

  it("starts a deletion job on confirm", async () => {
    const onDeleted = vi.fn();
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={onDeleted} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });
    expect(mockStartPipeDeletion).toHaveBeenCalledWith({ pipeId: pId("pipe_root"), deleteTransactions: false });
  });

  it("starts a purge job when checkbox is checked", async () => {
    const onDeleted = vi.fn();
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={onDeleted} />,
    );
    fireEvent.click(screen.getByText("Delete orphaned transaction history"));
    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });
    expect(mockStartPipeDeletion).toHaveBeenCalledWith({ pipeId: pId("pipe_root"), deleteTransactions: true });
  });

  it("allows the modal to be dismissed while the job continues", async () => {
    const onClose = vi.fn();
    render(
      <DeletePipeConfirmation visible={true} onClose={onClose} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });
    fireEvent.click(screen.getByTestId("modal-backdrop"));

    expect(onClose).toHaveBeenCalled();
  });

  it("shows deletion progress while the worker is running", async () => {
    mockDeletionStatus.mockReturnValue({
      jobId: pId("job-1"),
      phase: "processingTransactions",
      deleteTransactions: true,
      totalMembers: 4,
      completedMembers: 1,
    });
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });

    expect(screen.getByText("Deleting 1 of 4 pipes...")).toBeTruthy();
  });

  it("shows all pipes processed while finalization is ready", async () => {
    mockDeletionStatus.mockReturnValue({
      jobId: pId("job-1"),
      phase: "readyToFinalize",
      deleteTransactions: false,
      totalMembers: 4,
      completedMembers: 0,
    });
    render(
      <DeletePipeConfirmation visible={true} onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />,
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });

    expect(screen.getByText("Deleting 4 of 4 pipes...")).toBeTruthy();
  });

  it("closes after the deletion status reaches complete", async () => {
    const onDeleted = vi.fn();
    const onClose = vi.fn();
    mockDeletionStatus.mockReturnValue({
      jobId: pId("job-1"),
      phase: "complete",
      deleteTransactions: false,
      totalMembers: 4,
      completedMembers: 4,
    });
    render(
      <DeletePipeConfirmation visible={true} onClose={onClose} pipeId={pId("pipe_root")} onDeleted={onDeleted} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });
    expect(onDeleted).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it.each([false, true])("invalidates history once without fetching transaction entities after deletion (purge=%s)", async (deleteTransactions) => {
    mockDeletionStatus.mockReturnValue({
      jobId: pId("job-1"),
      phase: "complete",
      deleteTransactions,
      totalMembers: 4,
      completedMembers: 4,
    });
    render(
      <DeletePipeConfirmation
        visible={true}
        onClose={() => {}}
        pipeId={pId("pipe_root")}
        onDeleted={() => {}}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Delete 4 pipes"));
    });

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockConvexQuery.mock.calls.length).toBe(0);
    expect(mockInvalidateHistory).toHaveBeenCalledOnce();
  });

  it("invalidates event usage without a legacy cache dependency", async () => {
    mockDeletionStatus.mockReturnValue({ jobId: pId("job-1"), phase: "complete", deleteTransactions: true, totalMembers: 4, completedMembers: 4 });
    render(<DeletePipeConfirmation visible onClose={() => {}} pipeId={pId("pipe_root")} onDeleted={() => {}} />);
    await act(async () => { fireEvent.click(screen.getByText("Delete 4 pipes")); });
    expect(mockInvalidateHistory).toHaveBeenCalledOnce();
    expect(mockConvexQuery).not.toHaveBeenCalled();
  });
});
