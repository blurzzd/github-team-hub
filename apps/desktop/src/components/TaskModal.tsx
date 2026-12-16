import { formatRelativeTime, TASK_PRIORITY_META, TASK_STATUS_META } from "@gth/shared";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type CreateTaskInput,
  type Project,
  type Task,
  type TaskLabel,
  type TaskPriority,
  type TaskStatus,
  type UpdateTaskInput,
  type WorkspaceMember,
  type WorkspaceRepository,
} from "@gth/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, MessageSquare, Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Input, Modal, Textarea } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { openExternalUrl } from "@/lib/tauri";

interface TaskModalProps {
  open: boolean;
  workspaceId: string;
  task: Task | null;
  defaultStatus?: TaskStatus;
  members: WorkspaceMember[];
  repositories: WorkspaceRepository[];
  projects: Project[];
  labels: TaskLabel[];
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onCreate: (input: CreateTaskInput) => Promise<void>;
  onUpdate: (taskId: string, input: UpdateTaskInput) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
}

export function TaskModal({
  open,
  workspaceId,
  task,
  defaultStatus = "todo",
  members,
  repositories,
  projects,
  labels,
  canEdit,
  canDelete,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: TaskModalProps) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [assigneeId, setAssigneeId] = useState<string>("");
  const [repositoryId, setRepositoryId] = useState<string>("");
  const [projectId, setProjectId] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>("");
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setDescription(task.description ?? "");
      setStatus(task.status);
      setPriority(task.priority);
      setAssigneeId(task.assignee_id ?? "");
      setRepositoryId(task.repository_id ?? "");
      setProjectId(task.project_id ?? "");
      setDueDate(task.due_date ? task.due_date.slice(0, 10) : "");
      setSelectedLabels((task.labels ?? []).map((l) => l.id));
    } else {
      setTitle("");
      setDescription("");
      setStatus(defaultStatus);
      setPriority("medium");
      setAssigneeId("");
      setRepositoryId("");
      setProjectId("");
      setDueDate("");
      setSelectedLabels([]);
    }
  }, [task, defaultStatus, open]);

  const commentsQuery = useQuery({
    queryKey: ["comments", task?.id],
    queryFn: () => api.listComments(task!.id),
    enabled: Boolean(open && task?.id),
  });

  const addCommentMutation = useMutation({
    mutationFn: (body: string) => api.createComment(task!.id, { body }),
    onSuccess: () => {
      setCommentBody("");
      void queryClient.invalidateQueries({ queryKey: ["comments", task?.id] });
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const isoDue = dueDate ? new Date(`${dueDate}T17:00:00.000Z`).toISOString() : null;
      if (task) {
        await onUpdate(task.id, {
          title: title.trim(),
          description: description.trim() || null,
          status,
          priority,
          assignee_id: assigneeId || null,
          repository_id: repositoryId || null,
          project_id: projectId || null,
          due_date: isoDue,
          label_ids: selectedLabels,
        });
      } else {
        await onCreate({
          workspace_id: workspaceId,
          title: title.trim(),
          description: description.trim() || null,
          status,
          priority,
          assignee_id: assigneeId || null,
          repository_id: repositoryId || null,
          project_id: projectId || null,
          due_date: isoDue,
          label_ids: selectedLabels,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const toggleLabel = (id: string) => {
    setSelectedLabels((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? "Task Details" : "Create Task"}
      description={
        task?.github_issue_number
          ? `Linked to GitHub Issue #${task.github_issue_number}`
          : "Assign work to teammates and connect it to a repository."
      }
      maxWidthClass="max-w-2xl"
    >
      <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium">Title</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Implement webhook signature verification"
              disabled={!canEdit}
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Acceptance criteria, technical notes, links..."
              disabled={!canEdit}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                disabled={!canEdit}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {TASK_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TASK_STATUS_META[s].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                disabled={!canEdit}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {TASK_PRIORITY_META[p].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Assignee</label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                disabled={!canEdit}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.profile?.display_name ?? m.profile?.username ?? m.user_id}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Repository</label>
              <select
                value={repositoryId}
                onChange={(e) => setRepositoryId(e.target.value)}
                disabled={!canEdit}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">None</option>
                {repositories.map((wr) => (
                  <option key={wr.repository_id} value={wr.repository_id}>
                    {wr.repository.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Project</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                disabled={!canEdit}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Due Date</label>
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                disabled={!canEdit}
              />
            </div>
          </div>

          {labels.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium">Labels</label>
              <div className="flex flex-wrap gap-1.5">
                {labels.map((label) => {
                  const active = selectedLabels.includes(label.id);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => toggleLabel(label.id)}
                      className="rounded-full px-2.5 py-0.5 text-xs font-medium transition-opacity"
                      style={{
                        backgroundColor: active ? label.color : `${label.color}20`,
                        color: active ? "#ffffff" : label.color,
                      }}
                    >
                      {label.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {task?.github_issue_url && (
            <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs">
              <span>Linked GitHub Issue #{task.github_issue_number}</span>
              <button
                type="button"
                onClick={() => void openExternalUrl(task.github_issue_url!)}
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                Open on GitHub <ExternalLink className="h-3 w-3" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <div>
              {task && canDelete && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={async () => {
                    await onDelete(task.id);
                    onClose();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Task
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
              {canEdit && (
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : task ? "Save Changes" : "Create Task"}
                </Button>
              )}
            </div>
          </div>
        </form>

        {/* Comments section for existing tasks */}
        {task && (
          <div className="border-t border-border pt-4">
            <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold">
              <MessageSquare className="h-3.5 w-3.5 text-primary" />
              Comments ({commentsQuery.data?.comments.length ?? 0})
            </div>

            <div className="mb-3 space-y-2.5">
              {(commentsQuery.data?.comments ?? []).map((c) => (
                <div key={c.id} className="rounded-md border border-border bg-secondary/30 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Avatar
                        src={c.author?.avatar_url}
                        name={c.author?.display_name ?? c.author?.username ?? "User"}
                        size="xs"
                      />
                      <span className="text-xs font-medium">
                        {c.author?.display_name ?? c.author?.username}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground">
                      {formatRelativeTime(c.created_at)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-xs text-foreground/90">{c.body}</p>
                </div>
              ))}
              {commentsQuery.data?.comments.length === 0 && (
                <p className="text-xs text-muted-foreground">No comments yet.</p>
              )}
            </div>

            <div className="flex gap-2">
              <Input
                placeholder="Write a comment..."
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && commentBody.trim()) {
                    e.preventDefault();
                    addCommentMutation.mutate(commentBody.trim());
                  }
                }}
              />
              <Button
                type="button"
                size="sm"
                disabled={!commentBody.trim() || addCommentMutation.isPending}
                onClick={() => addCommentMutation.mutate(commentBody.trim())}
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
