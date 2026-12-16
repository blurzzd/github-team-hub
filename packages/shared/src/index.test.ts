import { describe, expect, it } from "vitest";
import {
  canAssignRole,
  hasPermission,
  isDeadlineApproaching,
  isTaskOverdue,
  slugifyWorkspaceName,
  sortTasksByPriorityAndDueDate,
} from "./index.js";
import type { Task } from "@gth/types";

describe("RBAC permissions", () => {
  it("grants owners full permissions and restricts viewers", () => {
    expect(hasPermission("owner", "workspace:delete")).toBe(true);
    expect(hasPermission("admin", "workspace:delete")).toBe(false);
    expect(hasPermission("admin", "members:invite")).toBe(true);
    expect(hasPermission("developer", "tasks:create")).toBe(true);
    expect(hasPermission("developer", "tasks:delete")).toBe(false);
    expect(hasPermission("viewer", "tasks:create")).toBe(false);
    expect(hasPermission("viewer", "tasks:comment")).toBe(true);
  });

  it("enforces role assignment hierarchy", () => {
    expect(canAssignRole("owner", "owner")).toBe(true);
    expect(canAssignRole("admin", "owner")).toBe(false);
    expect(canAssignRole("admin", "developer")).toBe(true);
    expect(canAssignRole("developer", "viewer")).toBe(false);
  });
});

describe("Task & date helpers", () => {
  const now = new Date("2026-12-16T12:00:00.000Z");

  it("detects overdue tasks only when not done", () => {
    expect(isTaskOverdue({ due_date: "2026-12-15T12:00:00.000Z", status: "in_progress" }, now)).toBe(true);
    expect(isTaskOverdue({ due_date: "2026-12-15T12:00:00.000Z", status: "done" }, now)).toBe(false);
    expect(isTaskOverdue({ due_date: "2026-12-18T12:00:00.000Z", status: "todo" }, now)).toBe(false);
  });

  it("detects approaching deadlines within window", () => {
    expect(isDeadlineApproaching({ due_date: "2026-12-17T12:00:00.000Z", status: "todo" }, 48, now)).toBe(true);
    expect(isDeadlineApproaching({ due_date: "2026-12-20T12:00:00.000Z", status: "todo" }, 48, now)).toBe(false);
  });

  it("slugifies workspace names cleanly", () => {
    expect(slugifyWorkspaceName("Core Platform Team!")).toBe("core-platform-team");
    expect(slugifyWorkspaceName("   ")).toBe("workspace");
  });

  it("sorts tasks by priority then due date", () => {
    const base = {
      workspace_id: "w1",
      project_id: null,
      repository_id: null,
      description: null,
      status: "todo" as const,
      position: 0,
      assignee_id: null,
      creator_id: "u1",
      github_issue_number: null,
      github_issue_url: null,
      completed_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };
    const tasks: Task[] = [
      { ...base, id: "1", title: "Low", priority: "low", due_date: "2026-12-17T00:00:00Z" },
      { ...base, id: "2", title: "Urgent late", priority: "urgent", due_date: "2026-12-20T00:00:00Z" },
      { ...base, id: "3", title: "Urgent soon", priority: "urgent", due_date: "2026-12-17T00:00:00Z" },
    ];
    const sorted = sortTasksByPriorityAndDueDate(tasks);
    expect(sorted.map((t) => t.id)).toEqual(["3", "2", "1"]);
  });
});
