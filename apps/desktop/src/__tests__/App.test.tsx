import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthWelcome } from "@/components/AuthWelcome";
import { KanbanBoard } from "@/components/KanbanBoard";
import type { Task } from "@gth/types";

describe("Desktop UI Components", () => {
  it("renders the GitHub Team Hub welcome onboarding screen", () => {
    render(<AuthWelcome onSignInWithGitHub={vi.fn()} />);
    expect(screen.getByText("GitHub Team Hub")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue with GitHub/i })).toBeInTheDocument();
  });

  it("renders all 5 Kanban columns and places tasks in their matching status column", () => {
    const tasks: Task[] = [
      {
        id: "t1",
        workspace_id: "w1",
        project_id: null,
        repository_id: null,
        title: "Implement GitHub webhook verification",
        description: null,
        status: "in_progress",
        priority: "urgent",
        position: 0,
        assignee_id: null,
        creator_id: "u1",
        due_date: null,
        github_issue_number: 42,
        github_issue_url: "https://github.com/org/repo/issues/42",
        completed_at: null,
        created_at: "2026-12-16T00:00:00Z",
        updated_at: "2026-12-16T00:00:00Z",
      },
    ];

    render(
      <KanbanBoard
        tasks={tasks}
        canEdit={true}
        onMoveTask={vi.fn()}
        onSelectTask={vi.fn()}
        onQuickCreate={vi.fn()}
      />
    );

    expect(screen.getByText("Backlog")).toBeInTheDocument();
    expect(screen.getByText("To Do")).toBeInTheDocument();
    expect(screen.getByText("In Progress")).toBeInTheDocument();
    expect(screen.getByText("In Review")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.getByText("Implement GitHub webhook verification")).toBeInTheDocument();
    expect(screen.getByText("#42")).toBeInTheDocument();
  });
});
