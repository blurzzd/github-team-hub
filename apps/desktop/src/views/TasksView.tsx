import {
  isTaskOverdue,
  sortTasksByPriorityAndDueDate,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
} from "@gth/shared";
import { TASK_PRIORITIES, type Task, type TaskPriority, type TaskStatus } from "@gth/types";
import { Columns3, List, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { KanbanBoard } from "@/components/KanbanBoard";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, Input } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type TaskScope = "all" | "assigned_to_me" | "assigned_by_me" | "overdue";

interface TasksViewProps {
  currentUserId: string;
  tasks: Task[];
  canEdit: boolean;
  onMoveTask: (taskId: string, nextStatus: TaskStatus) => void;
  onSelectTask: (task: Task) => void;
  onOpenCreate: (status?: TaskStatus) => void;
}

export function TasksView({
  currentUserId,
  tasks,
  canEdit,
  onMoveTask,
  onSelectTask,
  onOpenCreate,
}: TasksViewProps) {
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [scope, setScope] = useState<TaskScope>("all");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "all">("all");
  const [search, setSearch] = useState("");

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (scope === "assigned_to_me" && t.assignee_id !== currentUserId) return false;
      if (scope === "assigned_by_me" && t.creator_id !== currentUserId) return false;
      if (scope === "overdue" && !isTaskOverdue(t)) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description ?? ""} ${t.repository?.full_name ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortTasksByPriorityAndDueDate(list);
  }, [tasks, scope, priorityFilter, search, currentUserId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Tasks</h1>
          <p className="text-xs text-muted-foreground">
            Drag cards across columns to update status in real time.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-border bg-secondary/40 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("kanban")}
              className={cn(
                "flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium",
                viewMode === "kanban" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
              )}
            >
              <Columns3 className="h-3.5 w-3.5" /> Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium",
                viewMode === "list" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
              )}
            >
              <List className="h-3.5 w-3.5" /> List
            </button>
          </div>
          {canEdit && (
            <Button size="sm" onClick={() => onOpenCreate("todo")}>
              <Plus className="h-4 w-4" /> New Task
            </Button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search tasks or repositories..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {(
            [
              ["all", "All Tasks"],
              ["assigned_to_me", "Assigned to Me"],
              ["assigned_by_me", "Assigned by Me"],
              ["overdue", "Overdue"],
            ] as Array<[TaskScope, string]>
          ).map(([id, label]) => (
            <Button
              key={id}
              variant={scope === id ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setScope(id)}
            >
              {label}
            </Button>
          ))}
        </div>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as TaskPriority | "all")}
          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
        >
          <option value="all">All Priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TASK_PRIORITY_META[p].label}
            </option>
          ))}
        </select>
      </div>

      {viewMode === "kanban" ? (
        <KanbanBoard
          tasks={filteredTasks}
          canEdit={canEdit}
          onMoveTask={onMoveTask}
          onSelectTask={onSelectTask}
          onQuickCreate={(status) => onOpenCreate(status)}
        />
      ) : (
        <Card className="overflow-hidden">
          {filteredTasks.length === 0 ? (
            <p className="py-12 text-center text-xs text-muted-foreground">
              No tasks match your current filters.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {filteredTasks.map((task) => {
                const statusMeta = TASK_STATUS_META[task.status];
                const priorityMeta = TASK_PRIORITY_META[task.priority];
                const overdue = isTaskOverdue(task);
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-accent/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", statusMeta.dotClass)} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{task.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {task.repository?.full_name ?? "Workspace task"}
                          {task.github_issue_number ? ` • #${task.github_issue_number}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <Badge className={priorityMeta.badgeClass}>{priorityMeta.label}</Badge>
                      <Badge>{statusMeta.label}</Badge>
                      {task.due_date && (
                        <span
                          className={cn(
                            "text-xs",
                            overdue ? "font-medium text-red-400" : "text-muted-foreground"
                          )}
                        >
                          {new Date(task.due_date).toLocaleDateString()}
                        </span>
                      )}
                      {task.assignee && (
                        <Avatar
                          src={task.assignee.avatar_url}
                          name={task.assignee.display_name ?? task.assignee.username}
                          size="xs"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
