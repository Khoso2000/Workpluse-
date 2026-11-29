import React, { useCallback, useEffect, useState } from 'react';
import { Clock, LogIn, LogOut, MapPin, Wrench } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';

interface AttendanceRow {
  id: string;
  date: string;
  employeeName?: string;
  uid: string;
  shiftType: string;
  checkInTimeKarachi?: string;
  checkOutTimeKarachi?: string;
  lateMinutes?: number;
  workedMinutes?: number;
  overtimeMinutes?: number;
  directDuty?: boolean;
  status: string;
  correctionStatus?: string;
}

export const AttendanceModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isApprover =
    session?.role === 'super_admin' ||
    session?.role === 'hr_admin' ||
    session?.role === 'department_manager';

  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error' | 'info'; title: string; message: string } | null>(null);
  const [directDuty, setDirectDuty] = useState(false);
  const [directDutyNote, setDirectDutyNote] = useState('');
  const [corrModalOpen, setCorrModalOpen] = useState(false);
  const [corrDate, setCorrDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [corrIn, setCorrIn] = useState('09:00');
  const [corrOut, setCorrOut] = useState('17:45');
  const [corrReason, setCorrReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadRecords = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ records: AttendanceRow[] }>('/api/v1/attendance/records');
      setRecords(res.records);
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Load Attendance',
        message: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleCheckIn = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      let coords: { lat?: number; lng?: number } = {};
      if (!directDuty && typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 4000 })
          );
          coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        } catch {
          // Proceed without GPS if geofence disabled; backend enforces if required
        }
      }

      const res = await apiFetch<{ record: AttendanceRow }>('/api/v1/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ ...coords, directDuty, directDutyNote }),
      });
      setFeedback({
        variant: 'success',
        title: 'Checked In (Asia/Karachi)',
        message: `Server recorded check-in at ${res.record.checkInTimeKarachi} PKT (${res.record.status}).`,
      });
      setDirectDutyNote('');
      await loadRecords();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Check-In Rejected', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ checkOutTimeKarachi: string; workedMinutes: number; overtimeMinutes: number }>(
        '/api/v1/attendance/check-out',
        { method: 'POST' }
      );
      setFeedback({
        variant: 'success',
        title: 'Checked Out (Asia/Karachi)',
        message: `Checked out at ${res.checkOutTimeKarachi} PKT · Worked ${res.workedMinutes} mins (Overtime: ${res.overtimeMinutes} mins).`,
      });
      await loadRecords();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Check-Out Rejected', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/attendance/corrections', {
        method: 'POST',
        body: JSON.stringify({
          date: corrDate,
          requestedCheckInTime: corrIn,
          requestedCheckOutTime: corrOut,
          reason: corrReason,
        }),
      });
      setCorrModalOpen(false);
      setCorrReason('');
      setFeedback({
        variant: 'success',
        title: 'Correction Submitted',
        message: 'Attendance correction routed to your reporting supervisor.',
      });
      await loadRecords();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Correction Failed', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (attendanceId: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/v1/attendance/corrections/${attendanceId}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback({
        variant: 'success',
        title: `Request ${decision}`,
        message: `Attendance record ${attendanceId} marked ${decision}.`,
      });
      await loadRecords();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Decision Blocked', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const columns: DataTableColumn<AttendanceRow>[] = [
    { key: 'date', header: 'Date', render: (r) => <span className="font-mono text-xs">{r.date}</span> },
    { key: 'employeeName', header: 'Employee', render: (r) => r.employeeName || r.uid },
    { key: 'shiftType', header: 'Shift', render: (r) => (r.shiftType === 'flexi' ? 'Flexi 9h' : 'Fixed') },
    {
      key: 'checkInTimeKarachi',
      header: 'Check-In (PKT)',
      render: (r) => <span className="font-mono tabular-nums">{r.checkInTimeKarachi || '—'}</span>,
    },
    {
      key: 'checkOutTimeKarachi',
      header: 'Check-Out (PKT)',
      render: (r) => <span className="font-mono tabular-nums">{r.checkOutTimeKarachi || '—'}</span>,
    },
    {
      key: 'workedMinutes',
      header: 'Worked / OT',
      align: 'right',
      render: (r) => <span className="font-mono text-xs tabular-nums">{r.workedMinutes || 0}m / +{r.overtimeMinutes || 0}m</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <span className="capitalize font-medium">{r.status.replace(/_/g, ' ')}</span>,
    },
    {
      key: 'actions',
      header: 'Review',
      align: 'right',
      render: (r) =>
        isApprover && (r.correctionStatus === 'pending' || r.status === 'direct_duty_pending') && r.uid !== session?.uid ? (
          <div className="inline-flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleDecision(r.id, 'approved')}
              className="rounded border border-teal-200 px-2 py-1 text-[11px] font-medium text-teal-700"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() => void handleDecision(r.id, 'rejected')}
              className="rounded border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700"
            >
              Reject
            </button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Attendance & Shift Engine
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Fixed (09:00–17:45) and Flexi (09:00–10:30 window, 9h) server-timestamped attendance in PKT.
          </p>
        </div>
        {isAuthenticated && (
          <button
            type="button"
            onClick={() => setCorrModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium"
          >
            <Wrench className="h-3.5 w-3.5" />
            Request Correction
          </button>
        )}
      </div>

      {!isAuthenticated && (
        <StatusBanner
          variant="info"
          title="Authentication Required"
          message="Sign in with WhatsApp OTP to clock in, clock out, or review team attendance."
        />
      )}
      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      {isAuthenticated && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="space-y-3 flex-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Clock className="h-4 w-4 text-teal-600" />
              <span>Daily Clock Control</span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={directDuty}
                onChange={(e) => setDirectDuty(e.target.checked)}
                className="rounded border-slate-300"
              />
              <MapPin className="h-3.5 w-3.5 text-blue-600" />
              <span>Direct Duty / Client Site Check-In (routes to supervisor approval)</span>
            </label>
            {directDuty && (
              <input
                value={directDutyNote}
                onChange={(e) => setDirectDutyNote(e.target.value)}
                placeholder="Client name / site location note..."
                className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCheckIn()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <LogIn className="h-3.5 w-3.5" />
              Check In Now
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCheckOut()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Check Out Now
            </button>
          </div>
        </div>
      )}

      <DataTable
        title="Attendance Logs"
        subtitle="/tenants/{tenantId}/attendance"
        columns={columns}
        rows={records}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No Attendance Records"
        emptyDescription="Server-timestamped check-ins and supervisor-approved corrections appear here."
      />

      <ModalDialog open={corrModalOpen} onClose={() => setCorrModalOpen(false)} title="Submit Attendance Correction">
        <form onSubmit={handleSubmitCorrection} className="space-y-3">
          <FormField id="corr-date" label="Date">
            <input
              id="corr-date"
              type="date"
              required
              value={corrDate}
              onChange={(e) => setCorrDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="corr-in" label="Requested In (PKT)">
              <input
                id="corr-in"
                type="time"
                value={corrIn}
                onChange={(e) => setCorrIn(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="corr-out" label="Requested Out (PKT)">
              <input
                id="corr-out"
                type="time"
                value={corrOut}
                onChange={(e) => setCorrOut(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>
          <FormField id="corr-reason" label="Reason">
            <textarea
              id="corr-reason"
              required
              rows={3}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Biometric/network issue or forgotten check-out..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </FormField>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white"
          >
            {submitting ? 'Submitting...' : 'Submit Correction'}
          </button>
        </form>
      </ModalDialog>
    </div>
  );
};
