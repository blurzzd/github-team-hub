import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { isTaskOverdue, TASK_PRIORITY_META, TASK_STATUS_META } from "@gth/shared";
import { TASK_STATUSES, type Task, type TaskStatus } from "@gth/types";
import { AlertCircle, Calendar, GitPullRequest, Plus } from "lucide-react";
import { Avatar, Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface KanbanBoardProps {
  tasks: Task[];
  canEdit: boolean;
  onMoveTask: (taskId: string, nextStatus: TaskStatus) => void;
  onSelectTask: (task: Task) => void;
  onQuickCreate: (status: TaskStatus) => void;
}

export function KanbanBoard({
  tasks,
  canEdit,
  onMoveTask,
  onSelectTask,
  onQuickCreate,
}: KanbanBoardProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    if (!canEdit) return;
    const { active, over } = event;
    if (!over) return;
    const taskId = String(active.id);
    const nextStatus = String(over.id) as TaskStatus;
    const task = tasks.find((t) => t.id === taskId);
    if (task && task.status !== nextStatus && TASK_STATUSES.includes(nextStatus)) {
      onMoveTask(taskId, nextStatus);
    }
  };

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {TASK_STATUSES.map((status) => {
          const columnTasks = tasks.filter((t) => t.status === status);
          return (
            <KanbanColumn
              key={status}
              status={status}
              tasks={columnTasks}
              canEdit={canEdit}
              onSelectTask={onSelectTask}
              onQuickCreate={onQuickCreate}
            />
          );
        })}
      </div>
    </DndContext>
  );
}

function KanbanColumn({
  status,
  tasks,
  canEdit,
  onSelectTask,
  onQuickCreate,
}: {
  status: TaskStatus;
  tasks: Task[];
  canEdit: boolean;
  onSelectTask: (task: Task) => void;
  onQuickCreate: (status: TaskStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const meta = TASK_STATUS_META[status];

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-h-[420px] flex-col rounded-lg border border-border bg-card/40 p-2.5 transition-colors",
        isOver && "border-primary/60 bg-primary/5"
      )}
    >
      <div className="mb-2.5 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className={cn("h-2 w-2 rounded-full", meta.dotClass)} />
          <h3 className="text-xs font-semibold tracking-tight">{meta.label}</h3>
          <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {tasks.length}
          </span>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => onQuickCreate(status)}
            title={`Add task to ${meta.label}`}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2">
        {tasks.map((task) => (
          <DraggableTaskCard
            key={task.id}
            task={task}
            canEdit={canEdit}
            onClick={() => onSelectTask(task)}
          />
        ))}
        {tasks.length === 0 && (
          <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-border/60 p-4 text-center text-[11px] text-muted-foreground">
            Drop tasks here
          </div>
        )}
      </div>
    </div>
  );
}

function DraggableTaskCard({
  task,
  canEdit,
  onClick,
}: {
  task: Task;
  canEdit: boolean;
  onClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    disabled: !canEdit,
  });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  const priorityMeta = TASK_PRIORITY_META[task.priority];
  const overdue = isTaskOverdue(task);

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={onClick}
      className={cn(
        "cursor-pointer rounded-md border border-border bg-card p-3 shadow-sm transition-all hover:border-primary/40",
        isDragging && "z-50 opacity-80 shadow-xl ring-1 ring-primary"
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <Badge className={priorityMeta.badgeClass}>{priorityMeta.label}</Badge>
        {task.github_issue_number && (
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
            <GitPullRequest className="h-3 w-3" />#{task.github_issue_number}
          </span>
        )}
      </div>

      <p className="text-sm font-medium leading-snug">{task.title}</p>

      {task.labels && task.labels.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {task.labels.map((label) => (
            <span
              key={label.id}
              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: `${label.color}20`,
                color: label.color,
              }}
            >
              {label.name}
            </span>
          ))}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
        <div className="flex items-center gap-2">
          {task.repository && (
            <span className="max-w-[110px] truncate font-mono text-[10px]">
              {task.repository.name}
            </span>
          )}
          {task.due_date && (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[10px]",
                overdue && "font-medium text-red-400"
              )}
            >
              {overdue ? <AlertCircle className="h-3 w-3" /> : <Calendar className="h-3 w-3" />}
              {new Date(task.due_date).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })}
            </span>
          )}
        </div>
        {task.assignee && (
          <Avatar
            src={task.assignee.avatar_url}
            name={task.assignee.display_name ?? task.assignee.username}
            size="xs"
          />
        )}
      </div>
    </div>
  );
}
