"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Download, Share, Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface InstallPwaButtonProps {
  appName?: string;
  label?: string;
  className?: string;
}

export function InstallPwaButton({
  appName = "CLS App",
  label = "Add to Phone Screen",
  className = "",
}: InstallPwaButtonProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    if (standalone) {
      setIsInstalled(true);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowGuideModal(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  async function handleClick() {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
        return;
      } catch {
        // fallback to manual instructions modal
      }
    }
    setShowGuideModal(true);
  }

  if (isInstalled) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 ${className}`}
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        Installed
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/95 px-3 py-1.5 text-xs font-extrabold text-slate-900 shadow hover:bg-white active:scale-[0.98] ${className}`}
      >
        {deferredPrompt ? (
          <Download className="h-3.5 w-3.5 text-emerald-700" />
        ) : (
          <Smartphone className="h-3.5 w-3.5 text-indigo-700" />
        )}
        <span>{label}</span>
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Add {appName} to Home Screen
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Quick app launch on Android &amp; iPhone
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="font-extrabold text-emerald-950">
                  Android (Chrome / Edge):
                </p>
                <p className="mt-1 text-emerald-900">
                  Tap browser menu <strong>⋮</strong> (top-right) and choose{" "}
                  <strong>&quot;Add to Home screen&quot;</strong> or{" "}
                  <strong>&quot;Install app&quot;</strong>.
                </p>
              </div>
              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3">
                <p className="flex items-center gap-1 font-extrabold text-sky-950">
                  <Share className="h-3.5 w-3.5" /> iPhone / iPad (Safari):
                </p>
                <p className="mt-1 text-sky-900">
                  Tap the <strong>Share</strong> icon at the bottom of Safari,
                  scroll down, and tap{" "}
                  <strong>&quot;Add to Home Screen&quot;</strong>.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-xs font-extrabold text-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
