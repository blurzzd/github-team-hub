import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { sendNativeNotification } from "./tauri";

let realtimeClient: SupabaseClient | null = null;

function getSupabaseRealtimeClient(accessToken: string): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) return null;

  if (!realtimeClient) {
    realtimeClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    });
  }
  realtimeClient.realtime.setAuth(accessToken);
  return realtimeClient;
}

/**
 * Subscribes to Supabase Realtime PostgreSQL change streams for the active workspace
 * and the current user's notifications. Keeps the UI synchronized without manual refresh.
 */
export function useWorkspaceRealtime(params: {
  workspaceId: string | null;
  userId: string | null;
  supabaseAccessToken: string | null;
  nativeNotificationsEnabled: boolean;
}) {
  const queryClient = useQueryClient();
  const { workspaceId, userId, supabaseAccessToken, nativeNotificationsEnabled } = params;

  useEffect(() => {
    if (!workspaceId || !userId || !supabaseAccessToken) return;
    const client = getSupabaseRealtimeClient(supabaseAccessToken);
    if (!client) return;

    const channel = client
      .channel(`workspace:${workspaceId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "tasks",
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
          void queryClient.invalidateQueries({ queryKey: ["projects", workspaceId] });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "task_comments",
        },
        (payload) => {
          const taskId = (payload.new as { task_id?: string } | undefined)?.task_id;
          if (taskId) {
            void queryClient.invalidateQueries({ queryKey: ["comments", taskId] });
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "workspace_members",
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["members", workspaceId] });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "activity_events",
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["activity", workspaceId] });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "workspace_repositories",
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["workspace-repos", workspaceId] });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
          if (nativeNotificationsEnabled) {
            const record = payload.new as { title?: string; body?: string } | undefined;
            if (record?.title && record?.body) {
              void sendNativeNotification(record.title, record.body);
            }
          }
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [workspaceId, userId, supabaseAccessToken, nativeNotificationsEnabled, queryClient]);
}
