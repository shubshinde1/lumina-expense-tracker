import { create } from "zustand";
import { isCapacitorNative } from "@/lib/entityUtils";

const STORAGE_KEY = "lumina_privacy_masked";

interface PrivacyState {
  masked: boolean;
  setMasked: (masked: boolean) => void;
  toggle: () => void;
}

const getInitialMasked = (): boolean => {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(STORAGE_KEY) === "true";
};

async function syncNativePrivacy(masked: boolean) {
  if (!isCapacitorNative()) return;
  try {
    const { registerPlugin } = await import("@capacitor/core");
    const LuminaBridge = registerPlugin<any>("LuminaBridge");
    await LuminaBridge.setWidgetPrivacy({ masked });
  } catch {}
}

export const usePrivacyStore = create<PrivacyState>((set, get) => ({
  masked: getInitialMasked(),
  setMasked: (masked) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(STORAGE_KEY, masked ? "true" : "false");
    }
    syncNativePrivacy(masked);
    set({ masked });
  },
  toggle: () => {
    const next = !get().masked;
    get().setMasked(next);
  },
}));

export function maskAmount(formatted: string, masked: boolean, symbol = "₹"): string {
  if (!masked) return formatted;
  if (formatted.startsWith("+")) return `+${symbol}••••`;
  if (formatted.startsWith("-")) return `-${symbol}••••`;
  return `${symbol}••••`;
}
