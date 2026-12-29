import { create } from "zustand";
import { safeJsonParse } from "@/lib/entityUtils";

interface ThemeState {
  theme: "light" | "dark" | "system";
  accentColor: string;
  radius: number;
  setTheme: (theme: "light" | "dark" | "system") => void;
  setAccentColor: (color: string) => void;
  setRadius: (radius: number) => void;
}

const DEFAULT_THEME: Pick<ThemeState, "theme" | "accentColor" | "radius"> = {
  theme: "system",
  accentColor: "#6bfe9c",
  radius: 1,
};

const getInitialState = () => {
  if (typeof window === "undefined") {
    return DEFAULT_THEME;
  }
  const parsed = safeJsonParse<Partial<typeof DEFAULT_THEME>>(
    localStorage.getItem("lumina_theme"),
    DEFAULT_THEME
  );
  return {
    theme:
      parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system"
        ? parsed.theme
        : DEFAULT_THEME.theme,
    accentColor: typeof parsed.accentColor === "string" ? parsed.accentColor : DEFAULT_THEME.accentColor,
    radius: typeof parsed.radius === "number" ? parsed.radius : DEFAULT_THEME.radius,
  };
};

function persist(state: Pick<ThemeState, "theme" | "accentColor" | "radius">) {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(
        "lumina_theme",
        JSON.stringify({ theme: state.theme, accentColor: state.accentColor, radius: state.radius })
      );
    } catch {}
  }
}

export const useThemeStore = create<ThemeState>((set) => ({
  ...getInitialState(),
  setTheme: (theme) =>
    set((state) => {
      const next = { ...state, theme };
      persist(next);
      return next;
    }),
  setAccentColor: (accentColor) =>
    set((state) => {
      const next = { ...state, accentColor };
      persist(next);
      return next;
    }),
  setRadius: (radius) =>
    set((state) => {
      const next = { ...state, radius };
      persist(next);
      return next;
    }),
}));
