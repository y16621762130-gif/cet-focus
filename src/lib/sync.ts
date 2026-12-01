"use client";

import { localSnapshot, mergeFromServer } from "@/lib/db/repo";
import type { SyncResponse } from "@/lib/sync-types";

export type SyncOutcome = {
  ok: boolean;
  pushed: number;
  pulled: number;
  offline?: boolean;
  message?: string;
};

/** Two-way LWW sync: push the whole local snapshot, merge whatever comes back. */
export async function syncWithServer(): Promise<SyncOutcome> {
  const snapshot = await localSnapshot();
  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        progress: snapshot.progress,
        decks: snapshot.decks,
        logs: snapshot.logs,
        settings: snapshot.settings,
        clientTime: Date.now(),
      }),
    });

    if (res.status === 401) {
      return { ok: false, pushed: 0, pulled: 0, message: "登录已过期" };
    }
    if (!res.ok) {
      return { ok: false, pushed: 0, pulled: 0, message: "服务器同步失败" };
    }

    const data = (await res.json()) as SyncResponse;
    const { applied } = await mergeFromServer({
      progress: data.progress,
      decks: data.decks,
      logs: data.logs,
      settings: data.settings,
    });

    return {
      ok: true,
      pushed: data.stats?.pushed ?? 0,
      pulled: applied,
    };
  } catch {
    return { ok: false, pushed: 0, pulled: 0, offline: true, message: "当前离线，进度已保存在本地" };
  }
}
