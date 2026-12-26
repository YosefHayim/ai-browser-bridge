// Frames and API messages for tests, built from the shapes recorded on Dot's
// page. They hold no real ids, no text from a real chat, and no personal data.

export const testDotIds = {
  dotId: "dot-test-id",
  roomId: "room-test-id",
  ownerAccountId: "owner-test-id",
  dotAccountId: "dot-test-writer",
} as const;

export interface TestLiveThread {
  turnStatus: string | null;
  isActive: boolean | null;
}

export interface TestLiveFrame {
  roomId?: string;
  threads?: TestLiveThread[];
  revision?: number;
}

// One "calpico-room-live-state" frame, as the page's websocket delivers it.
export function createLiveFrame(frame: TestLiveFrame): string {
  const listedThreads = frame.threads ?? [
    { turnStatus: "in_progress", isActive: true },
  ];
  const threads = listedThreads.map(function createThread(thread, index) {
    // A thread that has no turn is attaching, as Dot's page shows while idle.
    if (thread.turnStatus == null) {
      return {
        thread_id: `thread-test-${index}`,
        stream_state: "attaching",
        turn_id: null,
        turn_status: null,
        is_active: null,
      };
    }

    return {
      thread_id: `thread-test-${index}`,
      stream_state: "attached",
      turn_id: "turn-test",
      turn_status: thread.turnStatus,
      is_active: thread.isActive,
      summary_item_id: "item-1",
      summary: {},
      activity_status: { status_type: "Thinking", status_label: "Working" },
      computer_status: "using_computer",
    };
  });

  return createFrame([
    {
      type: "message",
      topic_id: `calpico-room-live:${frame.roomId ?? testDotIds.roomId}`,
      payload: {
        type: "calpico-room-live",
        payload: {
          type: "calpico-room-live-state",
          version: 1,
          room_id: frame.roomId ?? testDotIds.roomId,
          threads,
          activity_revision: 0,
          subscription_id: "subscription-test",
          revision: frame.revision ?? 1,
        },
      },
      metadata: null,
    },
  ]);
}

// The page's websocket delivers a JSON array of events in each frame.
export function createFrame(events: unknown[]): string {
  return JSON.stringify(events);
}

export function createInProgressFrame(revision = 1): string {
  return createLiveFrame({
    revision,
    threads: [{ turnStatus: "in_progress", isActive: true }],
  });
}

export function createCompletedFrame(revision = 1): string {
  return createLiveFrame({
    revision,
    threads: [{ turnStatus: "completed", isActive: false }],
  });
}

// What Dot's page shows while Dot is idle: a status with no turn yet.
export function createAttachingFrame(revision = 1): string {
  return createLiveFrame({
    revision,
    threads: [{ turnStatus: null, isActive: null }],
  });
}

// The live feed says it is not available. The idle page gets this every cycle.
export function createLiveErrorFrame(revision = 1): string {
  return createFrame([
    {
      type: "message",
      topic_id: `calpico-room-live:${testDotIds.roomId}`,
      payload: {
        type: "calpico-room-live",
        payload: {
          type: "calpico-room-live-error",
          version: 1,
          room_id: testDotIds.roomId,
          code: "temporarily_unavailable",
          subscription_id: "subscription-test",
          revision,
        },
      },
      metadata: null,
    },
  ]);
}

// The page's socket sends this every couple of seconds while Dot works.
export function createHeartbeatFrame(): string {
  return createFrame([createHeartbeatEvent(testDotIds.roomId)]);
}

export function createHeartbeatEvent(roomId: string): unknown {
  return {
    type: "message",
    topic_id: "calpico-chatgpt-messaging",
    payload: {
      type: "calpico-is-responding-heartbeat",
      payload: { room_id: roomId, typing: false, progress: {} },
      metadata: null,
    },
  };
}

// The usage frame carries the account's email. It must never be parsed.
export function createUsageFrame(): string {
  return createFrame([
    {
      type: "message",
      topic_id: "usage-topic",
      payload: {
        type: "usage.snapshot",
        payload: { email: "someone@example.test", limit_reached: false },
      },
    },
  ]);
}

export interface TestApiMessage {
  id: string;
  created_at: string;
  role: string;
  account_user_id: string;
  content: { text: string; attachments: string[] };
  message_metadata: Record<string, unknown>;
  reactions: Record<string, unknown>;
  reply_to: string | null;
  deleted_at: string | null;
  request_id: string | null;
}

export function createApiMessage(
  messageId: string,
  isOurs: boolean,
  words: string,
  createdAtMilliseconds: number,
  metadata: Record<string, unknown> = {},
): TestApiMessage {
  let writerId: string = testDotIds.dotAccountId;

  if (isOurs) {
    writerId = testDotIds.ownerAccountId;
  }

  return {
    id: messageId,
    created_at: new Date(createdAtMilliseconds).toISOString(),
    role: "user",
    account_user_id: writerId,
    content: { text: words, attachments: [] },
    message_metadata: metadata,
    reactions: {},
    reply_to: null,
    deleted_at: null,
    request_id: null,
  };
}
