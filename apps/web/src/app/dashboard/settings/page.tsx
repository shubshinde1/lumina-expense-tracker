'use client';

import { useThemeStore } from "@/stores/useThemeStore";
import {
  Moon,
  Sun,
  Check,
  Circle,
  Square,
  Settings as SettingsIcon,
  LogOut,
  ChevronRight,
  Keyboard,
  MessageSquare,
  User,
  Sliders,
  Landmark,
  Cpu,
  Laptop,
  Smartphone,
  Tablet,
  Trash2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  AlertTriangle
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import api from "@/lib/api";
import { useLiveTable, createLocalEntity, updateLocalEntity } from "@/hooks/useLocalDB";
import { luminaDB } from "@/lib/db";
import { useQueryClient } from "@tanstack/react-query";
import { isCapacitorNative } from "@/lib/entityUtils";
import { loadWidgetTemplates, saveWidgetTemplates, DEFAULT_WIDGET_TEMPLATES, type WidgetTemplateConfig } from "@/lib/widgetTemplates";
import { toast } from "sonner";

const COLORS = [
  { name: 'Neon Green', hex: '#6bfe9c' },
  { name: 'Purple', hex: '#d784ff' },
  { name: 'Blue', hex: '#60a5fa' },
  { name: 'Orange', hex: '#fb923c' },
  { name: 'Red', hex: '#ff716c' },
];

const RADIUS = [
  { name: 'Sharp', val: 0, icon: <Square className="w-4 h-4" /> },
  { name: 'Soft', val: 0.5, icon: <Square className="w-4 h-4 rounded-md" /> },
  { name: 'Round', val: 1.5, icon: <Circle className="w-4 h-4" /> },
];

export default function SettingsPage() {
  const { theme, setTheme, accentColor, setAccentColor, radius, setRadius } = useThemeStore();
  const { user, setUser, logout } = useAuthStore();
  const queryClient = useQueryClient();
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [autoOpenKeyboard, setAutoOpenKeyboard] = useState(user?.settings?.autoOpenKeyboard ?? true);
  const [smsParserActive, setSmsParserActive] = useState(user?.settings?.smsParserActive ?? true);
  const [updatingSettings, setUpdatingSettings] = useState(false);
  const [sessions, setSessions] = useState<any[]>([]);
  const [fetchingSessions, setFetchingSessions] = useState(false);
  const [customApiUrl, setCustomApiUrl] = useState("");
  const [devModeClicks, setDevModeClicks] = useState(0);
  const [isDevMode, setIsDevMode] = useState(false);

  // Delete all transactions modal states
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  const fetchSessions = async () => {
    setFetchingSessions(true);
    try {
      const res = await api.get('/auth/sessions');
      setSessions(res.data || []);
    } catch (err) {
      console.error("Failed to load device sessions:", err);
    } finally {
      setFetchingSessions(false);
    }
  };

  useEffect(() => {
    if (mounted) {
      fetchSessions();
    }
  }, [mounted]);

  const handleTerminateSession = async (sessionId: string) => {
    try {
      await api.delete(`/auth/sessions/${sessionId}`);
      setSessions(prev => prev.filter(s => s._id !== sessionId));
    } catch (err) {
      console.error("Failed to terminate session:", err);
    }
  };

  const handleTerminateAllOthers = async () => {
    try {
      await api.delete('/auth/sessions');
      setSessions(prev => prev.filter(s => s.isCurrent));
    } catch (err) {
      console.error("Failed to terminate other sessions:", err);
    }
  };

  const getCardRadiusClass = () => {
    if (radius === 0) return "rounded-none";
    if (radius === 0.5) return "rounded-2xl";
    return "rounded-[28px]";
  };

  const getToggleContainerRadiusClass = () => {
    if (radius === 0) return "rounded-none";
    if (radius === 0.5) return "rounded-xl";
    return "rounded-full";
  };

  const getToggleButtonRadiusClass = () => {
    if (radius === 0) return "rounded-none";
    if (radius === 0.5) return "rounded-lg";
    return "rounded-full";
  };

  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined') {
      setCustomApiUrl(localStorage.getItem('custom_api_url') || "");
      setIsDevMode(localStorage.getItem('dev_mode_enabled') === 'true');
    }
  }, []);

  const { items: settingsList } = useLiveTable('settings');

  // Sync state with local DB settings
  useEffect(() => {
    if (settingsList && settingsList.length > 0) {
      setAutoOpenKeyboard(settingsList[0].autoOpenKeyboard ?? true);
      setSmsParserActive(settingsList[0].smsParserActive ?? true);
    }
  }, [settingsList]);

  const persistSettings = async (next: { autoOpenKeyboard: boolean; smsParserActive: boolean }) => {
    const existing = await luminaDB.getItemById('settings', 'user_settings');
    if (existing) {
      await updateLocalEntity('setting', 'user_settings', next);
    } else {
      await createLocalEntity('setting', next, null, 'user_settings');
    }

    if (user) {
      setUser({ ...user, settings: { ...user.settings, ...next } });
    }
    if (isCapacitorNative()) {
      try {
        const { registerPlugin } = await import("@capacitor/core");
        const LuminaBridge = registerPlugin<any>("LuminaBridge");
        await LuminaBridge.setSmsParserActive({ active: next.smsParserActive });
      } catch {}
    }
  };

  const handleToggleKeyboard = async (checked: boolean) => {
    setAutoOpenKeyboard(checked);
    setUpdatingSettings(true);
    try {
      await persistSettings({ autoOpenKeyboard: checked, smsParserActive });
    } catch (err) {
      console.error("Failed to update user settings:", err);
      setAutoOpenKeyboard(!checked);
    } finally {
      setUpdatingSettings(false);
    }
  };

  const handleToggleSmsParser = async (checked: boolean) => {
    setSmsParserActive(checked);
    setUpdatingSettings(true);
    try {
      await persistSettings({ autoOpenKeyboard, smsParserActive: checked });
    } catch (err) {
      console.error("Failed to update user settings:", err);
      setSmsParserActive(!checked);
    } finally {
      setUpdatingSettings(false);
    }
  };

  const handleSaveCustomApiUrl = async () => {
    setUpdatingSettings(true);
    try {
      const cleanUrl = customApiUrl.trim();
      if (cleanUrl) {
        new URL(cleanUrl); 
        localStorage.setItem('custom_api_url', cleanUrl);
      } else {
        localStorage.removeItem('custom_api_url');
      }

      const { Capacitor, registerPlugin } = await import("@capacitor/core");
      if (Capacitor.isNativePlatform() && user) {
        const LuminaBridge = registerPlugin<any>('LuminaBridge');
        
        const { getApiBaseUrl } = await import('@/lib/apiBase');
        const { getAccessToken } = await import('@/lib/authToken');
        const token = getAccessToken();

        if (token) {
          await LuminaBridge.saveUserSession({
            token,
            email: user.email,
            apiUrl: cleanUrl || getApiBaseUrl(),
            smsParserActive: smsParserActive
          });
        }
      }

      window.location.reload();
    } catch (err) {
      alert("Please enter a valid absolute URL (e.g., http://192.168.1.5:5001/api)");
    } finally {
      setUpdatingSettings(false);
    }
  };

  const handleDevModeClick = () => {
    if (isDevMode) return;
    const nextClicks = devModeClicks + 1;
    setDevModeClicks(nextClicks);
    if (nextClicks >= 7) {
      setIsDevMode(true);
      localStorage.setItem('dev_mode_enabled', 'true');
      alert("Developer mode unlocked! Custom API configuration is now visible.");
    }
  };

  const handleLogout = async () => {
    queryClient.clear();
    await logout();
    router.replace('/');
  };

  const openDeleteAllModal = () => {
    setDeletePassword("");
    setDeleteError("");
    setShowDeletePassword(false);
    setShowDeleteAllModal(true);
  };

  const closeDeleteAllModal = () => {
    if (isDeletingAll) return;
    setShowDeleteAllModal(false);
    setDeletePassword("");
    setDeleteError("");
  };

  const handleDeleteAllTransactions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      setDeleteError("Please enter your login password.");
      return;
    }

    setDeleteError("");
    setIsDeletingAll(true);
    try {
      const res = await api.post("/transactions/delete-all", { password: deletePassword });
      await luminaDB.clearTransactions();
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setShowDeleteAllModal(false);
      setDeletePassword("");
      toast.success(res.data?.message || "All transactions deleted successfully.");
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        (typeof navigator !== "undefined" && !navigator.onLine
          ? "You must be online to verify your password and delete all transactions."
          : "Failed to delete transactions. Please try again.");
      setDeleteError(msg);
    } finally {
      setIsDeletingAll(false);
    }
  };

  if (!mounted) return null;

  const getFallbackSession = () => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const isCapacitor = isCapacitorNative();
    let osName = "Unknown OS";
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent;
      if (ua.includes("Mac")) osName = "macOS";
      else if (ua.includes("Win")) osName = "Windows";
      else if (ua.includes("Android")) osName = "Android";
      else if (ua.includes("iPhone") || ua.includes("iPad")) osName = "iOS";
      else if (ua.includes("Linux")) osName = "Linux";
    }
    return {
      _id: "current_fallback",
      deviceType: isMobile ? "Mobile" as const : "Desktop" as const,
      browserName: isCapacitor ? "Mobile App" : "Web Browser",
      os: osName,
      ip: "Local Session",
      createdAt: new Date().toISOString(),
      isCurrent: true
    };
  };

  const displaySessions = [...sessions];
  if (!displaySessions.some(s => s.isCurrent)) {
    displaySessions.unshift(getFallbackSession());
  }

  return (
    <div className="space-y-3 animate-in fade-in duration-500 select-none">

      <section className={`bg-card p-[15px] flex items-center gap-4 shadow-sm border border-border ${getCardRadiusClass()}`}>
        <div
          className="w-14 h-14 rounded-full bg-accent flex items-center justify-center border-2 shadow-inner shrink-0"
          style={{ borderColor: accentColor }}
        >
          <span className="font-heading font-black text-xl" style={{ color: accentColor }}>
            {user?.name?.[0]?.toUpperCase() || 'U'}
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-black text-zinc-900 dark:text-white text-base tracking-tight truncate">{user?.name || 'User'}</h3>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{user?.email}</p>
          <div className="mt-2.5">
            <span
              onClick={handleDevModeClick}
              className="inline-flex items-center gap-1.5 px-3 py-0.5 text-[9px] uppercase tracking-wider rounded-full font-black border cursor-pointer select-none"
              style={{
                color: accentColor,
                borderColor: `${accentColor}30`,
                backgroundColor: `${accentColor}10`
              }}
            >
              <User className="w-3 h-3" />
              {user?.plan || 'Free'} Plan
            </span>
          </div>
        </div>

        {/* Log Out Button */}
        <button
          onClick={handleLogout}
          className={`w-9 h-9 flex items-center justify-center bg-red-500/10 hover:bg-red-500/20 text-red-500 dark:text-red-400 border border-red-500/15 shrink-0 transition-all active:scale-95 cursor-pointer ${getToggleButtonRadiusClass()}`}
          title="End Session"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </section>

      {/* Section 1: Appearance */}
      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">Appearance</span>
        <div className={`bg-card overflow-hidden shadow-sm border border-border/40 divide-y divide-border/30 text-zinc-900 dark:text-white ${getCardRadiusClass()}`}>

          {/* Row 1: Theme Base */}
          <div className="px-[15px] py-[11px] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                {theme === 'dark' ? <Moon className="w-4.5 h-4.5" /> : theme === 'light' ? <Sun className="w-4.5 h-4.5" /> : <Laptop className="w-4.5 h-4.5" />}
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">Theme Base</p>
            </div>
            <div className={`flex bg-accent p-0.5 border border-border shrink-0 ${getToggleContainerRadiusClass()}`}>
              <button
                onClick={() => setTheme('light')}
                className={`px-3 py-1.5 transition-all active:scale-95 cursor-pointer ${getToggleButtonRadiusClass()} ${theme === 'light'
                    ? 'bg-card text-yellow-500 shadow-sm font-bold'
                    : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-400'
                  }`}
                title="Light Mode"
              >
                <Sun className="w-4 h-4" style={{ fill: theme === 'light' ? 'rgba(234, 179, 8, 0.15)' : 'none' }} />
              </button>
              <button
                onClick={() => setTheme('dark')}
                className={`px-3 py-1.5 transition-all active:scale-95 cursor-pointer ${getToggleButtonRadiusClass()} ${theme === 'dark'
                    ? 'bg-card text-green-500 shadow-sm font-bold'
                    : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-400'
                  }`}
                title="Dark Mode"
              >
                <Moon className="w-4 h-4" style={{ fill: theme === 'dark' ? 'rgba(34, 197, 94, 0.15)' : 'none' }} />
              </button>
              <button
                onClick={() => setTheme('system')}
                className={`px-3 py-1.5 transition-all active:scale-95 cursor-pointer ${getToggleButtonRadiusClass()} ${theme === 'system'
                    ? 'bg-card text-blue-500 shadow-sm font-bold'
                    : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-400'
                  }`}
                title="System Mode"
              >
                <Laptop className="w-4 h-4" style={{ fill: theme === 'system' ? 'rgba(59, 130, 246, 0.15)' : 'none' }} />
              </button>
            </div>
          </div>

          {/* Row 2: Accent Color */}
          <div className="px-[15px] py-[11px] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <Sliders className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">Accent Color</p>
            </div>
            <div className="flex gap-2 items-center shrink-0">
              {COLORS.map(c => (
                <button
                  key={c.name}
                  onClick={() => setAccentColor(c.hex)}
                  className="w-6 h-6 rounded-full flex items-center justify-center transition-all hover:scale-110 active:scale-90 relative border border-black/40 cursor-pointer shadow-sm"
                  style={{
                    backgroundColor: c.hex,
                    boxShadow: accentColor === c.hex ? `0 0 10px ${c.hex}40` : 'none'
                  }}
                >
                  {accentColor === c.hex && <Check className="text-black w-3.5 h-3.5" strokeWidth={4} />}
                </button>
              ))}
            </div>
          </div>

          {/* Row 3: Roundness */}
          <div className="px-[15px] py-[11px] flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <Circle className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">Roundness</p>
            </div>
            <div className={`flex bg-accent p-0.5 border border-border shrink-0 ${getToggleContainerRadiusClass()}`}>
              {RADIUS.map(r => (
                <button
                  key={r.name}
                  onClick={() => setRadius(r.val)}
                  className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-wider transition-all active:scale-95 cursor-pointer ${getToggleButtonRadiusClass()} ${radius === r.val
                      ? 'bg-card text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-300'
                    }`}
                >
                  {r.name}
                </button>
              ))}
            </div>
          </div>

        </div>
      </div>

      {/* Section 2: Ledger Preferences */}
      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">Ledger Preferences</span>
        <div className={`bg-card overflow-hidden shadow-sm border border-border/40 divide-y divide-border/30 text-zinc-900 dark:text-white ${getCardRadiusClass()}`}>

          {/* Row 1: Auto-Open Keyboard */}
          <div className="px-[15px] py-[11px] flex items-center justify-between gap-4 hover:bg-zinc-100/30 dark:hover:bg-zinc-800/5 transition-colors duration-200">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <Keyboard className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">Auto-Open Keyboard</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={autoOpenKeyboard}
                disabled={updatingSettings}
                onChange={(e) => handleToggleKeyboard(e.target.checked)}
                className="sr-only peer"
              />
              <div
                className={`w-9 h-5 bg-zinc-200 dark:bg-zinc-800 peer peer-focus:ring-0 peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:h-4 after:w-4 after:transition-all after:shadow-sm ${
                  radius === 0
                    ? 'rounded-none after:rounded-none'
                    : radius === 0.5
                      ? 'rounded-md after:rounded-sm'
                      : 'rounded-full after:rounded-full'
                }`}
                style={{
                  backgroundColor: autoOpenKeyboard ? accentColor : undefined,
                }}
              ></div>
            </label>
          </div>

          {/* Row 2: SMS Transaction Parser */}
          <div className="px-[15px] py-[11px] flex items-center justify-between gap-4 hover:bg-zinc-100/30 dark:hover:bg-zinc-800/5 transition-colors duration-200">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <MessageSquare className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">SMS Transaction Parser</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={smsParserActive}
                disabled={updatingSettings}
                onChange={(e) => handleToggleSmsParser(e.target.checked)}
                className="sr-only peer"
              />
              <div
                className={`w-9 h-5 bg-zinc-200 dark:bg-zinc-800 peer peer-focus:ring-0 peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:h-4 after:w-4 after:transition-all after:shadow-sm ${
                  radius === 0
                    ? 'rounded-none after:rounded-none'
                    : radius === 0.5
                      ? 'rounded-md after:rounded-sm'
                      : 'rounded-full after:rounded-full'
                }`}
                style={{
                  backgroundColor: smsParserActive ? accentColor : undefined,
                }}
              ></div>
            </label>
          </div>

        </div>
      </div>

      {/* Section 2b: Home-Screen Widget Shortcuts */}
      <WidgetTemplatesEditor radiusClass={getCardRadiusClass()} btnRadiusClass={getToggleButtonRadiusClass()} />

      {/* Section: Developer Settings */}
      {isDevMode && (
        <div className="space-y-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">Developer Settings</span>
          <div className={`bg-card overflow-hidden shadow-sm border border-border/40 p-[15px] space-y-3.5 ${getCardRadiusClass()}`}>
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <Cpu className="w-4.5 h-4.5" />
              </div>
              <div className="text-left min-w-0 flex-1">
                <p className="font-bold text-sm text-zinc-900 dark:text-white">Custom API Base URL</p>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-normal">
                  Point this APK to your local machine (e.g. <code className="text-primary font-bold">http://192.168.1.5:5001/api</code>) to sync with your local database. Leave empty to use default production endpoints.
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                placeholder="http://192.168.X.X:5001/api"
                value={customApiUrl}
                onChange={(e) => setCustomApiUrl(e.target.value)}
                className="flex-1 bg-accent/30 dark:bg-zinc-900 border border-border rounded-xl px-3 text-xs focus:outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground/30 text-foreground"
              />
              <button
                onClick={handleSaveCustomApiUrl}
                disabled={updatingSettings}
                className={`px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all bg-primary hover:bg-primary-hover text-primary-foreground cursor-pointer shadow-md ${getToggleButtonRadiusClass()}`}
              >
                Save & Sync
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Application Data */}
      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">Application Data</span>
        <div className={`bg-card overflow-hidden shadow-sm border border-border/40 divide-y divide-border/30 text-zinc-900 dark:text-white ${getCardRadiusClass()}`}>

          {/* Row 1: Manage Configs */}
          <button
            onClick={() => router.push('/dashboard/categories')}
            className="w-full px-[15px] py-[11px] flex items-center justify-between gap-4 hover:bg-zinc-100/30 dark:hover:bg-zinc-800/5 transition-colors duration-200 cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <SettingsIcon className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">Manage Configs</p>
            </div>
            <ChevronRight 
              className="w-4 h-4 text-zinc-400 dark:text-zinc-600"
            />
          </button>

          {/* Row 2: Manage Payment Modes */}
          <button
            onClick={() => router.push('/dashboard/payment-modes')}
            className="w-full px-[15px] py-[11px] flex items-center justify-between gap-4 hover:bg-zinc-100/30 dark:hover:bg-zinc-800/5 transition-colors duration-200 cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <Landmark className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-zinc-900 dark:text-white">Payment Modes</p>
            </div>
            <ChevronRight 
              className="w-4 h-4 text-zinc-400 dark:text-zinc-600"
            />
          </button>

        </div>
      </div>

      {/* Section 4: Active Devices & Sessions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1 block">Active Devices & Sessions</span>
          {displaySessions.filter(s => !s.isCurrent).length > 0 && (
            <button 
              onClick={handleTerminateAllOthers}
              className="text-[10px] uppercase font-bold text-red-500 hover:underline cursor-pointer"
            >
              Sign out all other devices
            </button>
          )}
        </div>
        <div className={`bg-card overflow-hidden shadow-sm border border-border/40 divide-y divide-border/30 text-zinc-900 dark:text-white ${getCardRadiusClass()}`}>
          {displaySessions.map((s) => (
            <div key={s._id} className="px-[15px] py-[12px] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className={`w-9 h-9 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/70 text-zinc-700 dark:text-zinc-300 shrink-0 ${getToggleButtonRadiusClass()}`}>
                  {s.deviceType === 'Mobile' ? (
                    <Smartphone className="w-4.5 h-4.5" />
                  ) : s.deviceType === 'Tablet' ? (
                    <Tablet className="w-4.5 h-4.5" />
                  ) : (
                    <Laptop className="w-4.5 h-4.5" />
                  )}
                </div>
                <div className="text-left min-w-0">
                  <p className="font-bold text-sm text-zinc-900 dark:text-white truncate">
                    {s.browserName} on {s.os}
                  </p>
                  <p className="text-[10px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5">
                    IP: {s.ip} • Logged in: {new Date(s.createdAt || s.lastUsed).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                </div>
              </div>
              {s.isCurrent ? (
                <span 
                  className="px-2 py-0.5 text-[9px] uppercase tracking-wider rounded font-bold border border-emerald-500/20 bg-emerald-500/10 text-emerald-500 shrink-0"
                >
                  Active
                </span>
              ) : (
                <button
                  onClick={() => handleTerminateSession(s._id)}
                  className="text-[10px] uppercase font-bold text-red-500 hover:text-red-400 shrink-0 transition-colors cursor-pointer"
                >
                  Log out
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Section 5: Session Control */}
      <div className="space-y-2">
        <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">Account</span>
        <div className={`bg-card overflow-hidden shadow-sm border border-border/40 divide-y divide-border/30 text-foreground ${getCardRadiusClass()}`}>

          {/* Row 1: Delete All Transaction Data */}
          <button
            type="button"
            onClick={openDeleteAllModal}
            className="w-full px-[15px] py-[11px] flex items-center justify-between gap-4 hover:bg-red-500/5 transition-colors duration-200 cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-red-500/10 text-red-500 dark:text-red-400 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <Trash2 className="w-4.5 h-4.5" />
              </div>
              <div className="text-left min-w-0">
                <p className="font-bold text-sm text-red-500 dark:text-red-400">Delete All Data</p>
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                  Permanently remove all transaction records
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-red-400/40 shrink-0" />
          </button>

          {/* Row 2: End Session */}
          <button
            onClick={handleLogout}
            className="w-full px-[15px] py-[11px] flex items-center justify-between gap-4 hover:bg-red-500/5 transition-colors duration-200 cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className={`w-9 h-9 flex items-center justify-center bg-red-500/10 text-red-500 dark:text-red-400 shrink-0 ${getToggleButtonRadiusClass()}`}>
                <LogOut className="w-4.5 h-4.5" />
              </div>
              <p className="font-bold text-sm text-red-500 dark:text-red-400">End Session</p>
            </div>
            <ChevronRight className="w-4 h-4 text-red-400/40" />
          </button>

        </div>
      </div>

      {/* Password-Protected Delete All Transactions Modal */}
      {showDeleteAllModal && (
        <div
          className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-6 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={closeDeleteAllModal}
        >
          <div
            className="bg-card w-full max-w-sm rounded-3xl p-6 border border-destructive/30 shadow-2xl animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-14 h-14 bg-destructive/10 rounded-full flex items-center justify-center mx-auto mb-4 border border-destructive/20">
              <AlertTriangle className="w-7 h-7 text-destructive" />
            </div>
            <h3 className="font-heading font-bold text-center text-xl text-foreground mb-2">
              Delete All Transactions?
            </h3>
            <p className="text-center text-xs text-muted-foreground leading-relaxed mb-5">
              This will permanently erase <span className="font-bold text-foreground">all of your transaction records</span> and reset your balance and analytics across all devices. Your account, categories, and payment modes will be kept.
            </p>

            <form onSubmit={handleDeleteAllTransactions} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Confirm with login password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60" />
                  <input
                    type={showDeletePassword ? "text" : "password"}
                    value={deletePassword}
                    onChange={(e) => {
                      setDeletePassword(e.target.value);
                      if (deleteError) setDeleteError("");
                    }}
                    placeholder="Enter your password"
                    autoFocus
                    disabled={isDeletingAll}
                    className="w-full h-12 bg-accent/50 border border-border rounded-xl pl-10 pr-10 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-destructive transition-colors disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeletePassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground/60 hover:text-foreground p-1 cursor-pointer"
                    tabIndex={-1}
                    aria-label={showDeletePassword ? "Hide password" : "Show password"}
                  >
                    {showDeletePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {deleteError && (
                  <p className="text-[11px] font-medium text-destructive mt-2">{deleteError}</p>
                )}
              </div>

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={closeDeleteAllModal}
                  disabled={isDeletingAll}
                  className="flex-1 py-3 rounded-xl font-bold text-sm bg-accent text-foreground hover:bg-accent/80 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeletingAll || !deletePassword}
                  className="flex-1 py-3 rounded-xl font-bold text-sm bg-destructive text-white hover:bg-destructive/90 transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:active:scale-100"
                >
                  {isDeletingAll && <Loader2 className="w-4 h-4 animate-spin" />}
                  Delete All
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}


function WidgetTemplatesEditor({ radiusClass, btnRadiusClass }: { radiusClass: string; btnRadiusClass: string }) {
  const [templates, setTemplates] = useState<WidgetTemplateConfig[]>(DEFAULT_WIDGET_TEMPLATES);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTemplates(loadWidgetTemplates());
  }, []);

  const updateField = (index: number, field: keyof WidgetTemplateConfig, value: string | number) => {
    setTemplates((prev) => prev.map((t, i) => (i === index ? { ...t, [field]: value } : t)));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const saved = await saveWidgetTemplates(templates);
      setTemplates(saved);
      toast.success("Widget shortcuts updated & synced");
    } catch {
      toast.error("Failed to save widget shortcuts");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-0.5 mb-1 block">
        Widget 1-Tap Quick Log Shortcuts
      </span>
      <div className={`bg-card overflow-hidden shadow-sm border border-border/40 p-[15px] space-y-3 ${radiusClass}`}>
        <p className="text-[11px] text-muted-foreground">
          Customize the 3 silent 1-tap shortcut buttons shown on your Dashboard and Android home-screen widgets alongside the Voice button.
        </p>
        <div className="space-y-2.5">
          {templates.map((tpl, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={tpl.emoji}
                maxLength={4}
                onChange={(e) => updateField(idx, "emoji", e.target.value)}
                placeholder="☕"
                className="col-span-2 h-9 px-2 text-center rounded-lg bg-accent/40 border border-border/60 text-sm focus:outline-none focus:border-primary"
              />
              <input
                type="text"
                value={tpl.label}
                onChange={(e) => updateField(idx, "label", e.target.value)}
                placeholder="Label"
                className="col-span-4 h-9 px-2.5 rounded-lg bg-accent/40 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
              />
              <input
                type="number"
                value={tpl.amount}
                min={1}
                onChange={(e) => updateField(idx, "amount", Number(e.target.value))}
                placeholder="₹"
                className="col-span-3 h-9 px-2.5 rounded-lg bg-accent/40 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
              />
              <input
                type="text"
                value={tpl.categoryKeyword}
                onChange={(e) => updateField(idx, "categoryKeyword", e.target.value)}
                placeholder="Category"
                className="col-span-3 h-9 px-2.5 rounded-lg bg-accent/40 border border-border/60 text-xs text-foreground focus:outline-none focus:border-primary"
              />
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className={`w-full h-10 bg-primary text-primary-foreground text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer ${btnRadiusClass}`}
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          Save Shortcuts to Widget
        </button>
      </div>
    </div>
  );
}
