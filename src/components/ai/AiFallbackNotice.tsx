"use client";

import { Clock, KeyRound, Loader2, ServerCrash, Sparkles, TimerOff, Zap } from "lucide-react";
import type { AiMeta } from "@/lib/types";

/**
 * One honesty panel for every AI surface: tells the learner whether they are
 * reading model output, a cached answer, or the built-in offline engine — and
 * why, in plain words, without ever looking like an error.
 */
export function AiFallbackNotice({ meta, className = "" }: { meta: AiMeta; className?: string }) {
  if (!meta.fallbackReason) return null;

  const copy = describe(meta.fallbackReason);
  const Icon = copy.icon;

  return (
    <div
      className={`rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-[11px] leading-relaxed text-zinc-400 ${className}`}
    >
      <p className="flex items-center gap-1.5 text-zinc-300">
        <Icon className="h-3 w-3 shrink-0" />
        {copy.title}
      </p>
      <p className="mt-1">{copy.body}</p>
    </div>
  );
}

/** Small inline marker for "this answer was reused from the shared cache". */
export function AiCacheBadge({ meta }: { meta: AiMeta }) {
  if (!meta.cached) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
      <Zap className="h-2.5 w-2.5" />
      缓存复用
    </span>
  );
}

/** True when the payload came from the model (not the offline engine). */
export function isLive(meta: AiMeta): boolean {
  return !meta.mock;
}

function describe(reason: NonNullable<AiMeta["fallbackReason"]>): {
  title: string;
  body: string;
  icon: typeof Sparkles;
} {
  switch (reason) {
    case "unconfigured":
      return {
        title: "当前为内置示例内容",
        body: "配置 AI_API_KEY、AI_BASE_URL、AI_MODEL 后即可获得大模型实时生成的内容（兼容 OpenAI / DeepSeek 等接口）。",
        icon: Sparkles,
      };
    case "auth_error":
      return {
        title: "AI Key 校验失败，已切换到内置内容",
        body: "服务端拒绝了当前的密钥（401/403）。请检查 AI_API_KEY 是否有效、是否已过期，或网关地址是否正确。",
        icon: KeyRound,
      };
    case "quota_or_rate_limit":
      return {
        title: "模型额度或频率受限，已切换到内置内容",
        body: "上游返回了额度不足或限流（402/429）。系统已暂停调用 60 秒，期间全部走本地题库，稍后会自动恢复。",
        icon: TimerOff,
      };
    case "timeout":
      return {
        title: "模型响应超时，已切换到内置内容",
        body: "本次请求超过了等待上限。可以稍后重试，或降低 AI_REASONING_EFFORT（例如设为 low）以缩短生成时间。",
        icon: Clock,
      };
    case "upstream_error":
      return {
        title: "模型返回异常，已切换到内置内容",
        body: "上游返回的内容无法解析或不完整。本次已自动改用本地引擎，内容依然可用。",
        icon: ServerCrash,
      };
    case "client_rate_limit":
      return {
        title: "请求过于频繁，本次使用内置内容",
        body: "每分钟的 AI 调用次数已达上限。稍等片刻即可继续，期间所有功能仍可正常使用。",
        icon: Loader2,
      };
    default:
      return {
        title: "已切换到内置内容",
        body: "当前无法获取模型内容。",
        icon: Sparkles,
      };
  }
}
