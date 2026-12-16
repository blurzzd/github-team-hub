import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "../env.js";

/**
 * Creates a server-side Supabase client using the service-role key.
 * NEVER expose this client or key to frontend/desktop code.
 */
export function getSupabaseAdmin(env: Env): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function recordAuditLog(
  supabase: SupabaseClient,
  entry: {
    workspaceId?: string | null;
    actorId?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await supabase.from("audit_logs").insert({
    workspace_id: entry.workspaceId ?? null,
    actor_id: entry.actorId ?? null,
    action: entry.action,
    target_type: entry.targetType,
    target_id: entry.targetId ?? null,
    ip_address: entry.ipAddress ?? null,
    user_agent: entry.userAgent ?? null,
    metadata: entry.metadata ?? {},
  });
}

export async function recordActivity(
  supabase: SupabaseClient,
  entry: {
    workspaceId: string;
    actorId?: string | null;
    eventType: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await supabase.from("activity_events").insert({
    workspace_id: entry.workspaceId,
    actor_id: entry.actorId ?? null,
    event_type: entry.eventType,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    summary: entry.summary,
    metadata: entry.metadata ?? {},
  });
}

export async function createNotification(
  supabase: SupabaseClient,
  entry: {
    userId: string;
    workspaceId?: string | null;
    type: string;
    title: string;
    body: string;
    linkEntityType?: string | null;
    linkEntityId?: string | null;
  }
): Promise<void> {
  await supabase.from("notifications").insert({
    user_id: entry.userId,
    workspace_id: entry.workspaceId ?? null,
    type: entry.type,
    title: entry.title,
    body: entry.body,
    link_entity_type: entry.linkEntityType ?? null,
    link_entity_id: entry.linkEntityId ?? null,
  });
}
