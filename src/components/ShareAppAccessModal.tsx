"use client";

import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  QrCode,
  Send,
  Smartphone,
  Building2,
  X,
} from "lucide-react";

export type ShareAppTarget = "TECHNICIAN" | "PARTNER";

export interface ShareAppAccessModalProps {
  open: boolean;
  onClose: () => void;
  initialApp?: ShareAppTarget;
  allowSwitchApp?: boolean;
  realm?: "office" | "partner";
  recipientName?: string;
  recipientPhone?: string;
  recipientEmail?: string;
  companyName?: string;
}

const STORAGE_BASE_URL_KEY = "cls_public_app_base_url";

function formatWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 10) {
    return `94${digits.slice(1)}`;
  }
  if (digits.startsWith("94")) return digits;
  if (digits.length === 9 && digits.startsWith("7")) {
    return `94${digits}`;
  }
  return digits;
}

function buildDefaultInviteMessage(params: {
  appType: ShareAppTarget;
  url: string;
  recipientName: string;
  recipientPhone: string;
  recipientEmail: string;
  companyName: string;
}): string {
  const greeting = params.recipientName.trim()
    ? `Hi ${params.recipientName.trim()},`
    : "Hello,";

  if (params.appType === "PARTNER") {
    const companyLine = params.companyName.trim()
      ? ` (${params.companyName.trim()})`
      : "";
    const emailLine = params.recipientEmail.trim()
      ? `\nLogin Email: ${params.recipientEmail.trim()}`
      : "";
    return `${greeting}\nHere is your Ceylon Spark & Cool Partner Company Admin App link${companyLine}:\n${params.url}${emailLine}\n\nOpen this link on your phone or computer and sign in with your Email & Password. You can also tap "Add to Home Screen" to install it as an app.`;
  }

  const phoneLine = params.recipientPhone.trim()
    ? `\nRegistered Mobile: ${params.recipientPhone.trim()}`
    : "";
  return `${greeting}\nHere is your Ceylon Spark & Cool Technician & Cleaner App link:\n${params.url}${phoneLine}\n\nOpen this link on your mobile phone to view jobs, start work, tick checklists, and sign in with your Mobile/Name & Password or SMS OTP. Tap "Add to Home Screen" to install it as an app.`;
}

export function ShareAppAccessModal({
  open,
  onClose,
  initialApp = "TECHNICIAN",
  allowSwitchApp = true,
  realm = "office",
  recipientName = "",
  recipientPhone = "",
  recipientEmail = "",
  companyName = "",
}: ShareAppAccessModalProps) {
  const [appType, setAppType] = useState<ShareAppTarget>(initialApp);
  const [baseUrl, setBaseUrl] = useState("");
  const [nameInput, setNameInput] = useState(recipientName);
  const [phoneInput, setPhoneInput] = useState(recipientPhone);
  const [emailInput, setEmailInput] = useState(recipientEmail);
  const [companyInput, setCompanyInput] = useState(companyName);
  const [customMessage, setCustomMessage] = useState("");
  const [messageEdited, setMessageEdited] = useState(false);

  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [sendingSms, setSendingSms] = useState(false);
  const [smsStatus, setSmsStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Sync props when modal opens
  useEffect(() => {
    if (!open) return;
    setAppType(initialApp);
    setNameInput(recipientName);
    setPhoneInput(recipientPhone);
    setEmailInput(recipientEmail);
    setCompanyInput(companyName);
    setMessageEdited(false);
    setSmsStatus(null);
    setCopied(false);

    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(STORAGE_BASE_URL_KEY);
      const origin = window.location.origin;
      setBaseUrl((saved && saved.trim()) || origin);
    }
  }, [
    open,
    initialApp,
    recipientName,
    recipientPhone,
    recipientEmail,
    companyName,
  ]);

  const cleanBaseUrl = useMemo(() => {
    const trimmed = baseUrl.trim().replace(/\/+$/, "");
    if (!trimmed) {
      return typeof window !== "undefined" ? window.location.origin : "";
    }
    return trimmed;
  }, [baseUrl]);

  const appPath = appType === "PARTNER" ? "/partner/login" : "/work/login";
  const fullAppUrl = `${cleanBaseUrl}${appPath}`;

  const defaultMessage = useMemo(
    () =>
      buildDefaultInviteMessage({
        appType,
        url: fullAppUrl,
        recipientName: nameInput,
        recipientPhone: phoneInput,
        recipientEmail: emailInput,
        companyName: companyInput,
      }),
    [appType, fullAppUrl, nameInput, phoneInput, emailInput, companyInput]
  );

  const activeMessage = messageEdited ? customMessage : defaultMessage;

  // Generate crisp local QR code whenever fullAppUrl changes
  useEffect(() => {
    if (!open || !fullAppUrl) return;
    let active = true;
    QRCode.toDataURL(fullAppUrl, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [open, fullAppUrl]);

  if (!open) return null;

  const isLocalhost =
    cleanBaseUrl.includes("localhost") || cleanBaseUrl.includes("127.0.0.1");

  function handleBaseUrlChange(val: string) {
    setBaseUrl(val);
    if (typeof window !== "undefined") {
      if (val.trim()) {
        window.localStorage.setItem(STORAGE_BASE_URL_KEY, val.trim());
      } else {
        window.localStorage.removeItem(STORAGE_BASE_URL_KEY);
      }
    }
  }

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(fullAppUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard fallback
    }
  }

  function handleDownloadQr() {
    if (!qrDataUrl) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download =
      appType === "PARTNER"
        ? "partner-company-app-qr.png"
        : "technician-cleaner-app-qr.png";
    link.click();
  }

  function handleSendWhatsApp() {
    const waDigits = formatWhatsAppDigits(phoneInput);
    const encoded = encodeURIComponent(activeMessage);
    const waUrl = waDigits
      ? `https://wa.me/${waDigits}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  }

  async function handleSendSms() {
    setSmsStatus(null);
    if (!phoneInput.trim()) {
      setSmsStatus({
        ok: false,
        text: "Please enter a Sri Lankan mobile number (e.g. 0771234567 or +94771234567) to send SMS.",
      });
      return;
    }
    setSendingSms(true);
    try {
      const res = await fetch("/api/share-app-link/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          realm,
          appType,
          phone: phoneInput.trim(),
          recipientName: nameInput.trim() || undefined,
          message: activeMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSmsStatus({
          ok: false,
          text: data.error || "Could not send SMS invite",
        });
        return;
      }
      setSmsStatus({
        ok: true,
        text:
          data.provider === "textlk"
            ? `SMS sent via Text.lk to ${data.phoneE164}`
            : `SMS sent (${data.provider} mode) to ${data.phoneE164}. Configure Text.lk in Settings for live carrier delivery.`,
      });
    } catch {
      setSmsStatus({
        ok: false,
        text: "Network error while sending SMS. Please try again.",
      });
    } finally {
      setSendingSms(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-800">
              <QrCode className="h-3.5 w-3.5" />
              QR Code · Direct URL · WhatsApp · SMS
            </span>
            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              Share Mobile App Access
            </h2>
            <p className="text-xs text-slate-500">
              Let technicians, cleaners, or freelance company admins scan the QR
              code or receive the login link via WhatsApp or SMS.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* App Switcher */}
        {allowSwitchApp && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setAppType("TECHNICIAN");
                setMessageEdited(false);
                setSmsStatus(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold transition ${
                appType === "TECHNICIAN"
                  ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Smartphone className="h-4 w-4" />
              Technician &amp; Cleaner App
            </button>
            <button
              type="button"
              onClick={() => {
                setAppType("PARTNER");
                setMessageEdited(false);
                setSmsStatus(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold transition ${
                appType === "PARTNER"
                  ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Building2 className="h-4 w-4" />
              Freelance / Partner Admin App
            </button>
          </div>
        )}

        {/* QR Code + Direct URL Panel */}
        <div className="grid gap-4 md:grid-cols-[210px_1fr] items-center rounded-3xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-col items-center justify-center gap-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm">
              {qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrDataUrl}
                  alt="App Login QR Code"
                  className="h-44 w-44 rounded-lg"
                />
              ) : (
                <div className="flex h-44 w-44 items-center justify-center text-xs text-slate-400">
                  Generating QR...
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-extrabold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download QR PNG
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-extrabold text-slate-700">
                App Server URL (for Mobile Phones)
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => handleBaseUrlChange(e.target.value)}
                placeholder="e.g. http://192.168.8.100:3005 or https://app.yourdomain.lk"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold text-slate-800"
              />
              {isLocalhost && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                  <span>
                    Phones cannot open <code>localhost</code>. Use your PC Wi-Fi
                    IP or live domain:
                  </span>
                  <button
                    type="button"
                    onClick={() => handleBaseUrlChange("http://192.168.8.100:3005")}
                    className="rounded-lg bg-amber-600 px-2 py-0.5 font-mono text-[10px] font-extrabold text-white hover:bg-amber-700"
                  >
                    Use http://192.168.8.100:3005
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block font-extrabold text-slate-700">
                {appType === "PARTNER"
                  ? "Partner Company Admin Login URL"
                  : "Technician & Cleaner App Login URL"}
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  readOnly
                  value={fullAppUrl}
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 font-mono text-xs font-bold text-indigo-700"
                />
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <a
                  href={fullAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-100"
                  title="Open URL in new tab"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Manual Send via WhatsApp or SMS */}
        <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Send Manually via WhatsApp or SMS
          </h3>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-bold text-slate-600">
                Recipient Name (Optional)
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Kasun Perera / MetroClean Admin"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600">
                Mobile Number (WhatsApp &amp; SMS)
              </label>
              <input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="e.g. 0771234567 or +94771234567"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-semibold"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-bold text-slate-600">
                Message Text (Editable)
              </label>
              {messageEdited && (
                <button
                  type="button"
                  onClick={() => setMessageEdited(false)}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  Reset to default message
                </button>
              )}
            </div>
            <textarea
              rows={4}
              value={activeMessage}
              onChange={(e) => {
                setCustomMessage(e.target.value);
                setMessageEdited(true);
              }}
              className="mt-1 w-full rounded-2xl border border-slate-300 p-3 text-xs font-medium text-slate-800"
            />
          </div>

          {smsStatus && (
            <div
              className={`rounded-2xl border px-3.5 py-2.5 text-xs font-bold ${
                smsStatus.ok
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-rose-300 bg-rose-50 text-rose-800"
              }`}
            >
              {smsStatus.text}
            </div>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2 pt-1">
            <button
              type="button"
              onClick={handleSendWhatsApp}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-green-600 px-4 py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110"
            >
              <MessageCircle className="h-4 w-4" />
              Send via WhatsApp
            </button>
            <button
              type="button"
              disabled={sendingSms}
              onClick={handleSendSms}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-3 text-xs font-extrabold text-white shadow-md hover:brightness-110 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {sendingSms ? "Sending SMS..." : "Send via SMS (Text.lk)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
