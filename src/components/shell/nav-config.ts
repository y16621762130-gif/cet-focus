import {
  LayoutDashboard,
  Layers,
  Keyboard,
  ListChecks,
  NotebookPen,
  LibraryBig,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
  description: string;
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "今日概览",
    short: "首页",
    icon: LayoutDashboard,
    description: "今日待学、打卡与掌握进度",
  },
  {
    href: "/learn/cards",
    label: "卡片记忆",
    short: "卡片",
    icon: Layers,
    description: "先看单词与音标，展开释义后三档评分",
  },
  {
    href: "/learn/spelling",
    label: "拼写听写",
    short: "拼写",
    icon: Keyboard,
    description: "听发音逐字母拼写，实时高亮对错",
  },
  {
    href: "/learn/quiz",
    label: "刷题巩固",
    short: "刷题",
    icon: ListChecks,
    description: "词义速测与真题语境填空",
  },
  {
    href: "/notebook",
    label: "生词错题本",
    short: "错题",
    icon: NotebookPen,
    description: "自动收录薄弱词，一键专项复习",
  },
  {
    href: "/decks",
    label: "词书与设置",
    short: "词书",
    icon: LibraryBig,
    description: "切换词书、每日计划、导入自定义词表",
  },
  {
    href: "/lab",
    label: "AI 助记实验室",
    short: "AI",
    icon: Sparkles,
    description: "AI 造句与生词串联故事",
  },
];

export const MOBILE_NAV: NavItem[] = [
  NAV_ITEMS[0]!,
  NAV_ITEMS[1]!,
  NAV_ITEMS[2]!,
  NAV_ITEMS[3]!,
  NAV_ITEMS[6]!,
];

export function findNav(pathname: string): NavItem | undefined {
  if (pathname === "/") return NAV_ITEMS[0];
  return NAV_ITEMS.find((item) => item.href !== "/" && pathname.startsWith(item.href));
}
