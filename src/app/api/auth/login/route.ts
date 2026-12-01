import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSessionToken, jsonError, setSessionCookie, verifyPassword } from "@/lib/auth";

const schema = z.object({
  email: z.string().email("邮箱格式不正确"),
  password: z.string().min(1, "请输入密码"),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("请求体不是合法 JSON");
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "参数错误");

  const email = parsed.data.email.toLowerCase();
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return jsonError("邮箱或密码不正确", 401);

    const ok = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!ok) return jsonError("邮箱或密码不正确", 401);

    const token = await createSessionToken(user.id);
    await setSessionCookie(token);
    return NextResponse.json({ user: { id: user.id, email: user.email, name: user.name } });
  } catch {
    return jsonError("数据库不可用，请先运行 npx prisma db push", 500);
  }
}
