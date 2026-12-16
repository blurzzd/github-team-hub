import { formatRelativeTime } from "@gth/shared";
import type { Notification } from "@gth/types";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface InboxViewProps {
  notifications: Notification[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export function InboxView({ notifications, onMarkRead, onMarkAllRead }: InboxViewProps) {
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Inbox</h1>
          <p className="text-xs text-muted-foreground">
            Task assignments, comments, and deadline alerts.
          </p>
        </div>
        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={onMarkAllRead}>
            <CheckCheck className="h-4 w-4" /> Mark all as read
          </Button>
        )}
      </div>

      <Card className="divide-y divide-border overflow-hidden">
        {notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <Bell className="mb-2 h-6 w-6 text-muted-foreground" />
            <p className="text-sm font-medium">All caught up</p>
            <p className="text-xs text-muted-foreground">
              New task assignments and mentions will appear here automatically.
            </p>
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              onClick={() => !n.is_read && onMarkRead(n.id)}
              className={cn(
                "flex cursor-pointer items-start justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-accent/40",
                !n.is_read && "bg-primary/5"
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    n.is_read ? "bg-transparent" : "bg-primary"
                  )}
                />
                <div>
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>
                </div>
              </div>
              <span className="shrink-0 text-[11px] text-muted-foreground">
                {formatRelativeTime(n.created_at)}
              </span>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
