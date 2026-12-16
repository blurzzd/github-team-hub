import { formatRelativeTime } from "@gth/shared";
import type { ActivityEvent } from "@gth/types";
import { Activity } from "lucide-react";
import { Avatar, Badge, Card } from "@/components/ui/primitives";

export function ActivityView({ events }: { events: ActivityEvent[] }) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Activity</h1>
        <p className="text-xs text-muted-foreground">
          Live stream of task updates, assignments, repository connections, and GitHub webhook
          events.
        </p>
      </div>

      <Card className="divide-y divide-border overflow-hidden">
        {events.length === 0 ? (
          <div className="flex flex-col items-center py-14 text-center">
            <Activity className="mb-2 h-6 w-6 text-muted-foreground" />
            <p className="text-sm font-medium">No activity recorded yet</p>
          </div>
        ) : (
          events.map((ev) => (
            <div key={ev.id} className="flex items-start justify-between gap-4 px-4 py-3.5">
              <div className="flex items-start gap-3">
                <Avatar
                  src={ev.actor?.avatar_url}
                  name={ev.actor?.display_name ?? ev.actor?.username ?? "GitHub"}
                  size="sm"
                />
                <div>
                  <p className="text-sm">{ev.summary}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <Badge className="text-[10px]">{ev.event_type.replace(/_/g, " ")}</Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {formatRelativeTime(ev.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
