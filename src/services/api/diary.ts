import { invoke } from "@tauri-apps/api/core";

export type EventKind = "world" | "server" | "advancement" | "death" | "join" | "leave" | "screenshot" | "chat" | "message";

export interface DiaryEvent {
  /** Hora local, sin zona: `2026-12-24T12:00:01`. */
  at: string;
  kind: EventKind;
  who: string | null;
  text: string;
  /** Es de quien estaba jugando. */
  mine: boolean;
}

export interface DiarySession {
  id: string;
  start: string;
  end: string;
  user: string | null;
  events: DiaryEvent[];
}

export const diaryRead = (instancePath: string) => invoke<{ sessions: DiarySession[]; cut: boolean }>("diary_read", { instancePath });
