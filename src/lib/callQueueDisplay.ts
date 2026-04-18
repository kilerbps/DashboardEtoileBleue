import type { DBIncident } from "@/hooks/useSupabaseData";
import type { QueueEntry } from "@/hooks/useCallQueue";

const ACTIVE_QUEUE_STATUSES = new Set(["waiting", "assigned", "answered"]);
const INCIDENT_FALLBACK_STATUSES = new Set(["new", "pending"]);
const INCIDENT_TERMINAL_STATUSES = new Set(["ended", "resolved", "archived", "in_progress"]);

const PRIORITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function isSyntheticQueueEntry(entry: QueueEntry) {
  return entry.id.startsWith("fallback:");
}

function isAssignedToCurrentOperator(
  assignedOperatorId: string | null | undefined,
  operatorId?: string | null,
  operatorAuthUserId?: string | null,
) {
  if (!assignedOperatorId) return false;
  return assignedOperatorId === operatorId || assignedOperatorId === operatorAuthUserId;
}

export function isVisibleQueueEntry(
  entry: QueueEntry,
  operatorId?: string | null,
  operatorAuthUserId?: string | null,
) {
  if (entry.status === "waiting") return true;
  // Show ALL assigned calls to ALL operators — everyone should see the queue
  if (entry.status === "assigned") return true;
  // Show answered calls only to the operator who answered (for their active call state)
  if (entry.status === "answered" && isAssignedToCurrentOperator(entry.assigned_operator_id, operatorId, operatorAuthUserId)) return true;
  return false;
}

export function buildFallbackQueueEntries(
  incidents: DBIncident[],
  queueEntries: QueueEntry[],
  terminatedChannels?: Set<string>,
) {
  const queuedChannels = new Set(
    queueEntries
      .filter((entry) => ACTIVE_QUEUE_STATUSES.has(entry.status))
      .map((entry) => entry.channel_name),
  );

  return incidents
    .filter((incident) =>
      INCIDENT_FALLBACK_STATUSES.has(incident.status) &&
      !INCIDENT_TERMINAL_STATUSES.has(incident.status) &&
      !queuedChannels.has(incident.reference) &&
      !(terminatedChannels?.has(incident.reference)) &&
      !incident.assigned_operator_id // Already claimed by an operator — don't re-surface as fallback
    )
    .map((incident): QueueEntry => ({
      id: `fallback:${incident.id}`,
      call_id: null,
      incident_id: incident.id,
      channel_name: incident.reference,
      caller_name: incident.caller_name,
      caller_phone: incident.caller_phone,
      priority: incident.priority || "medium",
      category: incident.type || "general",
      assigned_operator_id: incident.assigned_operator_id,
      status: "waiting",
      estimated_wait_seconds: Math.max(0, Math.floor((Date.now() - new Date(incident.created_at).getTime()) / 1000)),
      caller_lat: incident.location_lat ?? incident.caller_realtime_lat,
      caller_lng: incident.location_lng ?? incident.caller_realtime_lng,
      notes: incident.description,
      created_at: incident.created_at,
      assigned_at: null,
      answered_at: null,
      completed_at: null,
      abandoned_at: null,
    }));
}

export function buildDisplayQueue(
  queue: QueueEntry[],
  incidents: DBIncident[],
  operatorId?: string | null,
  operatorAuthUserId?: string | null,
  terminatedChannels?: Set<string>,
) {
  const visibleQueue = queue.filter((entry) => isVisibleQueueEntry(entry, operatorId, operatorAuthUserId));
  const fallbackQueue = buildFallbackQueueEntries(incidents, queue, terminatedChannels);

  const deduped = new Map<string, QueueEntry>();
  for (const entry of [...visibleQueue, ...fallbackQueue]) {
    // Skip if channel is known to be terminated
    if (terminatedChannels?.has(entry.channel_name)) continue;

    const existing = deduped.get(entry.channel_name);
    if (!existing) {
      deduped.set(entry.channel_name, entry);
      continue;
    }

    if (isSyntheticQueueEntry(existing) && !isSyntheticQueueEntry(entry)) {
      deduped.set(entry.channel_name, entry);
      continue;
    }

    if (new Date(entry.created_at).getTime() > new Date(existing.created_at).getTime()) {
      deduped.set(entry.channel_name, entry);
    }
  }

  return Array.from(deduped.values()).sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority] ?? 2;
    const pb = PRIORITY_ORDER[b.priority] ?? 2;
    if (pa !== pb) return pa - pb;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });
}
