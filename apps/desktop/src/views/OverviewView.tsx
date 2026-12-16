import { formatRelativeTime, isDeadlineApproaching, isTaskOverdue } from "@gth/shared";
import type { ActivityEvent, Profile, Task, WorkspaceRepository } from "@gth/types";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderGit2,
  GitBranch,
  ListTodo,
  Star,
} from "lucide-react";
import { Avatar, Badge, Card } from "@/components/ui/primitives";
import { openExternalUrl } from "@/lib/tauri";

interface OverviewViewProps {
  user: Profile;
  workspaceName: string;
  tasks: Task[];
  repositories: WorkspaceRepository[];
  activity: ActivityEvent[];
  onSelectTask: (task: Task) => void;
}

export function OverviewView({
  user,
  workspaceName,
  tasks,
  repositories,
  activity,
  onSelectTask,
}: OverviewViewProps) {
  const assignedToMe = tasks.filter((t) => t.assignee_id === user.id && t.status !== "done");
  const completedCount = tasks.filter((t) => t.status === "done").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const overdueTasks = tasks.filter((t) => isTaskOverdue(t));
  const upcomingDeadlines = tasks
    .filter((t) => t.due_date && t.status !== "done" && (isDeadlineApproaching(t, 168) || isTaskOverdue(t)))
    .sort((a, b) => new Date(a.due_date!).getTime() - new Date(b.due_date!).getTime())
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          Welcome back, {user.display_name ?? user.username}
        </h1>
        <p className="text-sm text-muted-foreground">
          Here is what is happening across <span className="font-medium text-foreground">{workspaceName}</span>.
        </p>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Assigned to Me"
          value={assignedToMe.length}
          icon={<ListTodo className="h-4 w-4 text-primary" />}
        />
        <MetricCard
          label="In Progress"
          value={inProgressCount}
          icon={<Clock className="h-4 w-4 text-amber-400" />}
        />
        <MetricCard
          label="Completed"
          value={completedCount}
          icon={<CheckCircle2 className="h-4 w-4 text-emerald-400" />}
        />
        <MetricCard
          label="Overdue"
          value={overdueTasks.length}
          icon={<AlertTriangle className="h-4 w-4 text-red-400" />}
          highlight={overdueTasks.length > 0}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Upcoming Deadlines */}
        <Card className="p-4 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <CalendarClock className="h-4 w-4 text-primary" />
              Upcoming Deadlines
            </h2>
            <span className="text-xs text-muted-foreground">{upcomingDeadlines.length} tasks</span>
          </div>
          {upcomingDeadlines.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No upcoming deadlines in the next 7 days.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {upcomingDeadlines.map((task) => {
                const overdue = isTaskOverdue(task);
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="flex w-full items-center justify-between py-2.5 text-left transition-colors hover:bg-accent/40 px-2 rounded"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="truncate text-sm font-medium">{task.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {task.repository?.full_name ?? "No repository"}
                      </p>
                    </div>
                    <Badge
                      className={
                        overdue
                          ? "border-red-500/30 bg-red-500/10 text-red-400"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-400"
                      }
                    >
                      {overdue ? "Overdue • " : ""}
                      {new Date(task.due_date!).toLocaleDateString()}
                    </Badge>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {/* Recent Team Activity */}
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Recent Team Activity</h2>
          {activity.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Activity will appear here as your team ships.
            </p>
          ) : (
            <div className="space-y-3">
              {activity.slice(0, 7).map((ev) => (
                <div key={ev.id} className="flex items-start gap-2.5">
                  <Avatar
                    src={ev.actor?.avatar_url}
                    name={ev.actor?.display_name ?? ev.actor?.username ?? "GH"}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs leading-snug">{ev.summary}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {formatRelativeTime(ev.created_at)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recently Updated Repositories */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <FolderGit2 className="h-4 w-4 text-primary" />
            Connected Repositories
          </h2>
          <span className="text-xs text-muted-foreground">{repositories.length} connected</span>
        </div>
        {repositories.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Connect a GitHub repository in the Repositories tab to track issues, PRs, and commits.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {repositories.slice(0, 6).map((wr) => (
              <div
                key={wr.id}
                className="flex flex-col justify-between rounded-md border border-border bg-secondary/20 p-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold">
                      {wr.repository.full_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(wr.repository.html_url)}
                      className="text-muted-foreground hover:text-foreground"
                      title="Open on GitHub"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {wr.repository.description ?? "No description"}
                  </p>
                </div>
                <div className="mt-3 flex items-center gap-3 text-[11px] text-muted-foreground">
                  {wr.repository.language && <span>{wr.repository.language}</span>}
                  <span className="inline-flex items-center gap-1">
                    <Star className="h-3 w-3" /> {wr.repository.stars_count}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <GitBranch className="h-3 w-3" /> {wr.repository.default_branch}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function MetricCard({
  label,
  value,
  icon,
  highlight = false,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <Card className={highlight ? "border-red-500/40 bg-red-500/5 p-4" : "p-4"}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
    </Card>
  );
}
