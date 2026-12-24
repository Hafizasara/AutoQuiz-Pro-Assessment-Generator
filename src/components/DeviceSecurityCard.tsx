import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Laptop,
  Loader2,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { DeviceSessionRecord, EmailDeliveryLog } from '../types';
import { getDeviceClientInfo } from '../utils/deviceFingerprint';
import { getAuthHeaders } from '../utils/authHeader';
import { formatUtcToLocal } from '../utils/localTime';

interface DeviceSecurityCardProps {
  userEmail: string;
  displayName?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
}

export function DeviceSecurityCard({
  userEmail,
  displayName,
  onRecordEmailLog,
  onShowToast,
}: DeviceSecurityCardProps) {
  const [devices, setDevices] = useState<DeviceSessionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const currentDevice = getDeviceClientInfo();

  const fetchDevices = useCallback(async () => {
    if (!userEmail || !userEmail.includes('@')) return;
    setLoading(true);
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        setStatusNotice({
          type: 'warn',
          text: 'Sign in with your account credentials to manage active browsers and trusted devices.',
        });
        return;
      }
      const res = await fetch(`/api/auth/devices?email=${encodeURIComponent(userEmail.trim().toLowerCase())}`, {
        headers,
      });
      const data = await res.json();
      if (res.status === 401 || res.status === 403) {
        setStatusNotice({
          type: 'warn',
          text: data.error || 'Sign in as the account owner to inspect active devices.',
        });
        return;
      }
      if (res.ok && Array.isArray(data.devices)) {
        setDevices(data.devices);
      }
    } catch {
      // Keep current list on transient network error
    } finally {
      setLoading(false);
    }
  }, [userEmail]);

  useEffect(() => {
    void fetchDevices();
  }, [fetchDevices]);

  const handleConfirm = async (deviceId: string) => {
    setBusyId(deviceId);
    setStatusNotice(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers.Authorization) {
        setStatusNotice({ type: 'warn', text: 'Sign in with your account credentials to confirm this device.' });
        return;
      }
      const res = await fetch('/api/auth/devices/confirm', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: userEmail, deviceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice({ type: 'err', text: data.error || 'Could not confirm device.' });
        return;
      }
      if (Array.isArray(data.devices)) setDevices(data.devices);
      setStatusNotice({ type: 'ok', text: 'Device marked as trusted for future sign-ins.' });
      onShowToast?.('Device confirmed as trusted.', 'success', 'Device Verified');
    } catch {
      setStatusNotice({ type: 'err', text: 'Network error while confirming device.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (deviceId: string) => {
    setBusyId(deviceId);
    setStatusNotice(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers.Authorization) {
        setStatusNotice({ type: 'warn', text: 'Sign in with your account credentials to revoke device access.' });
        return;
      }
      const res = await fetch('/api/auth/devices/revoke', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: userEmail, deviceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice({ type: 'err', text: data.error || 'Could not revoke device.' });
        return;
      }
      if (Array.isArray(data.devices)) setDevices(data.devices);
      setStatusNotice({
        type: 'warn',
        text: 'Device session revoked. Any new login from this browser or ID will trigger a confirmation email.',
      });
      onShowToast?.('Device access revoked.', 'warning', 'Session Revoked');
    } catch {
      setStatusNotice({ type: 'err', text: 'Network error while revoking device.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendAlertEmail = async () => {
    if (!userEmail || !userEmail.includes('@')) return;
    setSendingAlert(true);
    setStatusNotice(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers.Authorization) {
        setStatusNotice({
          type: 'warn',
          text: 'Sign in with your account credentials to send a device confirmation alert.',
        });
        return;
      }
      const res = await fetch('/api/auth/device-check', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: userEmail,
          displayName: displayName || userEmail,
          forceSendAlert: true,
          device: currentDevice,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice({ type: 'err', text: data.error || 'Failed to send login confirmation email.' });
        return;
      }
      if (Array.isArray(data.devices)) setDevices(data.devices);
      if (data.emailDispatch && onRecordEmailLog) {
        onRecordEmailLog({
          id: `em_${Date.now().toString(36)}`,
          sender: data.emailDispatch.sender,
          recipient: data.emailDispatch.recipient,
          subject: data.emailDispatch.subject,
          status: data.emailDispatch.status,
          detail: data.emailDispatch.detail,
          createdAt: data.emailDispatch.createdAt,
        });
      }
      const dispatchStatus = data.emailDispatch?.status;
      const deliveryLabel =
        dispatchStatus === 'sent'
          ? `Confirmation email sent immediately to ${userEmail}.`
          : dispatchStatus === 'failed'
          ? `Failed to deliver confirmation email to ${userEmail}: ${data.emailDispatch?.detail || 'SMTP delivery error'}`
          : `Confirmation email queued for ${userEmail} (${data.emailDispatch?.detail || 'Configure SMTP secrets for live inbox delivery'}).`;
      setStatusNotice({
        type: dispatchStatus === 'sent' ? 'ok' : dispatchStatus === 'failed' ? 'err' : 'warn',
        text: deliveryLabel,
      });
      onShowToast?.(
        deliveryLabel,
        dispatchStatus === 'sent' ? 'success' : dispatchStatus === 'failed' ? 'error' : 'warning',
        dispatchStatus === 'sent' ? 'Login Alert Sent' : 'Login Alert Notice'
      );
    } catch {
      setStatusNotice({ type: 'err', text: 'Network error while sending login confirmation email.' });
    } finally {
      setSendingAlert(false);
    }
  };

  const activeDevices = devices.filter((d) => !d.revoked);
  const revokedDevices = devices.filter((d) => d.revoked);

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Multi-Browser &amp; Device Login Alerts</span>
          </div>
          <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
            Recognized Browsers &amp; Active Devices
          </h3>
          <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
            Whenever this account signs in from another browser, device ID, or device, a confirmation email with verify/revoke links is automatically sent to{' '}
            <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-200">{userEmail}</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchDevices()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSendAlertEmail()}
            disabled={sendingAlert}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer disabled:opacity-60"
          >
            {sendingAlert ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MailCheck className="w-3.5 h-3.5" />}
            <span>Send Confirmation Email</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            statusNotice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
              : statusNotice.type === 'warn'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300'
          }`}
        >
          {statusNotice.text}
        </div>
      )}

      <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-lg overflow-hidden text-xs">
        {devices.length === 0 ? (
          <div className="p-4 text-center text-[#64748B] dark:text-slate-400">
            No devices registered yet. Current browser ID:{' '}
            <span className="font-mono font-semibold">{currentDevice.deviceId}</span> ({currentDevice.deviceLabel}).
          </div>
        ) : (
          [...activeDevices, ...revokedDevices].map((d) => {
            const isCurrent = d.deviceId === currentDevice.deviceId;
            return (
              <div
                key={d.deviceId}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      d.revoked
                        ? 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400'
                        : d.confirmed
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {d.revoked ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : d.confirmed ? (
                      <Laptop className="w-4 h-4" />
                    ) : (
                      <ShieldAlert className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#0F172A] dark:text-slate-100">{d.deviceLabel}</span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-[10px] font-semibold text-[#4F46E5] dark:text-indigo-300">
                          This Browser
                        </span>
                      )}
                      {d.revoked ? (
                        <span className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950/50 text-[10px] font-semibold text-red-700 dark:text-red-300">
                          Revoked
                        </span>
                      ) : d.confirmed ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" />
                          Confirmed
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          Confirmation Sent
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono mt-0.5">
                      ID: {d.deviceId} · IP: {d.ip} · Last active: {formatUtcToLocal(d.lastSeenAt)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!d.revoked && !d.confirmed && (
                    <button
                      type="button"
                      disabled={busyId === d.deviceId}
                      onClick={() => void handleConfirm(d.deviceId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 rounded-md cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Confirm</span>
                    </button>
                  )}
                  {!d.revoked && (
                    <button
                      type="button"
                      disabled={busyId === d.deviceId}
                      onClick={() => void handleRevoke(d.deviceId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Revoke</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
