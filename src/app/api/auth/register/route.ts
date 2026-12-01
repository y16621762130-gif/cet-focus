import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSessionToken, hashPassword, jsonError, setSessionCookie } from "@/lib/auth";

const schema = z.object({
  email: z.string().email("邮箱格式不正确"),
  password: z.string().min(6, "密码至少 6 位").max(72, "密码过长"),
  name: z.string().trim().max(30).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("请求体不是合法 JSON");
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "参数错误");
  }

  const email = parsed.data.email.toLowerCase();
  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return jsonError("该邮箱已注册，请直接登录", 409);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await hashPassword(parsed.data.password),
        name: parsed.data.name?.trim() || email.split("@")[0] || "学习者",
      },
      select: { id: true, email: true, name: true },
    });

    const token = await createSessionToken(user.id);
    await setSessionCookie(token);
    return NextResponse.json({ user });
  } catch {
    return jsonError("数据库不可用，请先运行 npx prisma db push", 500);
  }
}
