/** 本地持久化：上次参数、最近连接、主题 */
import type { ArgValues } from "./App";

const K_VALUES = "sm.values";
const K_RECENT = "sm.recent";
const K_THEME = "sm.theme";

export function loadValues(): ArgValues {
  try {
    const s = localStorage.getItem(K_VALUES);
    return s ? JSON.parse(s) : {};
  } catch {
    return {};
  }
}

export function saveValues(v: ArgValues) {
  try {
    localStorage.setItem(K_VALUES, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

export function loadRecent(): string[] {
  try {
    const s = localStorage.getItem(K_RECENT);
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
}

export function pushRecent(addr: string) {
  const list = loadRecent().filter((x) => x !== addr);
  list.unshift(addr);
  try {
    localStorage.setItem(K_RECENT, JSON.stringify(list.slice(0, 8)));
  } catch {
    /* ignore */
  }
  return list.slice(0, 8);
}

export function removeRecent(addr: string) {
  const list = loadRecent().filter((x) => x !== addr);
  try {
    localStorage.setItem(K_RECENT, JSON.stringify(list));
  } catch {
    /* ignore */
  }
  return list;
}

export function loadTheme(): boolean {
  return localStorage.getItem(K_THEME) === "dark";
}

export function saveTheme(dark: boolean) {
  try {
    localStorage.setItem(K_THEME, dark ? "dark" : "light");
  } catch {
    /* ignore */
  }
}
