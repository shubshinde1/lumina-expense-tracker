import { isCapacitorNative, safeJsonParse } from "./entityUtils";

export interface WidgetTemplateConfig {
  emoji: string;
  label: string;
  amount: number;
  categoryKeyword: string;
  paymentMode: string;
}

const STORAGE_KEY = "lumina_widget_templates";

export const DEFAULT_WIDGET_TEMPLATES: WidgetTemplateConfig[] = [
  { emoji: "☕", label: "Coffee", amount: 50, categoryKeyword: "Food", paymentMode: "UPI" },
  { emoji: "🚇", label: "Metro", amount: 30, categoryKeyword: "Transport", paymentMode: "UPI" },
  { emoji: "🛒", label: "Grocery", amount: 500, categoryKeyword: "Groceries", paymentMode: "UPI" },
];

export function loadWidgetTemplates(): WidgetTemplateConfig[] {
  if (typeof window === "undefined") return DEFAULT_WIDGET_TEMPLATES;
  const saved = safeJsonParse<WidgetTemplateConfig[] | null>(localStorage.getItem(STORAGE_KEY), null);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_WIDGET_TEMPLATES;

  const valid = saved
    .map((item) => ({
      emoji: String(item.emoji || "").trim(),
      label: String(item.label || "").trim(),
      amount: Number(item.amount) || 0,
      categoryKeyword: String(item.categoryKeyword || item.label || "Other").trim(),
      paymentMode: String(item.paymentMode || "UPI").trim() || "UPI",
    }))
    .filter((item) => item.label.length > 0 && item.amount > 0);

  if (valid.length >= 3) return valid.slice(0, 3);
  return [...valid, ...DEFAULT_WIDGET_TEMPLATES.slice(valid.length)];
}

export async function syncWidgetTemplatesToNative(templates: WidgetTemplateConfig[]): Promise<void> {
  if (!isCapacitorNative()) return;
  try {
    const { registerPlugin } = await import("@capacitor/core");
    const LuminaBridge = registerPlugin<any>("LuminaBridge");
    await LuminaBridge.setWidgetTemplates({ templates: JSON.stringify(templates) });
  } catch (err) {
    console.warn("Native widget template sync skipped:", err);
  }
}

export async function saveWidgetTemplates(templates: WidgetTemplateConfig[]): Promise<WidgetTemplateConfig[]> {
  const clean = templates.slice(0, 3).map((item, idx) => ({
    emoji: item.emoji.trim(),
    label: item.label.trim() || DEFAULT_WIDGET_TEMPLATES[idx].label,
    amount: Math.max(1, Number(item.amount) || DEFAULT_WIDGET_TEMPLATES[idx].amount),
    categoryKeyword: item.categoryKeyword.trim() || item.label.trim() || "Other",
    paymentMode: item.paymentMode.trim() || "UPI",
  }));

  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  }
  await syncWidgetTemplatesToNative(clean);
  return clean;
}
