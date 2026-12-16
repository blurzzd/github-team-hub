import type { CreateProjectInput, Project, WorkspaceRepository } from "@gth/types";
import { FolderKanban, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Card, Input, Modal, Textarea } from "@/components/ui/primitives";

interface ProjectsViewProps {
  workspaceId: string;
  projects: Project[];
  repositories: WorkspaceRepository[];
  canCreate: boolean;
  onCreateProject: (input: CreateProjectInput) => Promise<void>;
}

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#3b82f6", "#8b5cf6"];

export function ProjectsView({
  workspaceId,
  projects,
  repositories,
  canCreate,
  onCreateProject,
}: ProjectsViewProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLORS[0]!);
  const [selectedRepos, setSelectedRepos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await onCreateProject({
        workspace_id: workspaceId,
        name: name.trim(),
        description: description.trim() || null,
        color,
        repository_ids: selectedRepos,
        member_ids: [],
      });
      setName("");
      setDescription("");
      setSelectedRepos([]);
      setOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Projects</h1>
          <p className="text-xs text-muted-foreground">
            Group related tasks and connect them to one or more GitHub repositories.
          </p>
        </div>
        {canCreate && (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> New Project
          </Button>
        )}
      </div>

      {projects.length === 0 ? (
        <Card className="flex flex-col items-center justify-center py-14 text-center">
          <FolderKanban className="mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium">No projects yet</p>
          <p className="text-xs text-muted-foreground">
            Create your first project to organize milestones and track completion.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const total = p.total_tasks ?? 0;
            const done = p.completed_tasks ?? 0;
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            return (
              <Card key={p.id} className="flex flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: p.color }}
                      />
                      <h3 className="text-sm font-semibold">{p.name}</h3>
                    </div>
                    <Badge className="capitalize">{p.status}</Badge>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {p.description ?? "No description"}
                  </p>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      {done} / {total} tasks completed
                    </span>
                    <span className="font-medium text-foreground">{pct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: p.color }}
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
                    <span>{p.repository_ids?.length ?? 0} repositories</span>
                    <span>{p.member_ids?.length ?? 0} members</span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Create Project"
        description="Group workspace tasks and repositories under a shared initiative."
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium">Project Name</label>
            <Input
              placeholder="e.g. API v2 Migration"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <Textarea
              placeholder="Goals, deliverables, timeline..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium">Accent Color</label>
            <div className="flex gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className="h-6 w-6 rounded-full ring-offset-2 ring-offset-card transition-transform"
                  style={{
                    backgroundColor: c,
                    boxShadow: color === c ? `0 0 0 2px ${c}` : undefined,
                  }}
                />
              ))}
            </div>
          </div>
          {repositories.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium">Linked Repositories</label>
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                {repositories.map((wr) => (
                  <label key={wr.repository_id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedRepos.includes(wr.repository_id)}
                      onChange={(e) =>
                        setSelectedRepos((prev) =>
                          e.target.checked
                            ? [...prev, wr.repository_id]
                            : prev.filter((id) => id !== wr.repository_id)
                        )
                      }
                    />
                    <span className="font-mono">{wr.repository.full_name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creating..." : "Create Project"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
