import React, { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Laptop, Plane, Plus, Receipt } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatPkr } from '../../lib/i18n';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';

interface TravelRow {
  id: string;
  uid: string;
  destination: string;
  purpose: string;
  startDate: string;
  endDate: string;
  routeType: string;
  advanceAmountPkr: number;
  settlementStatus: string;
  status: string;
}

interface TrainingRow {
  id: string;
  title: string;
  topic: string;
  sessionDate: string;
  venue: string;
  status: string;
}

interface ExpenseRow {
  id: string;
  uid: string;
  category: string;
  title: string;
  amountPkr: number;
  expenseDate: string;
  status: string;
}

interface AssetRow {
  id: string;
  assetTag: string;
  name: string;
  category: string;
  valuePkr: number;
  assignedName: string;
  status: string;
}

export const TravelModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isApprover = session?.role !== 'employee';

  const [requests, setRequests] = useState<TravelRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [settleId, setSettleId] = useState<string | null>(null);
  const [destination, setDestination] = useState('');
  const [purpose, setPurpose] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [routeType, setRouteType] = useState<'route_a_no_cash' | 'route_b_cash_advance'>('route_a_no_cash');
  const [advanceAmountPkr, setAdvanceAmountPkr] = useState('15000');
  const [actualSpentPkr, setActualSpentPkr] = useState('0');
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await apiFetch<{ requests: TravelRow[] }>('/api/v1/ops/travel');
    setRequests(res.requests);
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/ops/travel', {
        method: 'POST',
        body: JSON.stringify({ destination, purpose, startDate, endDate, routeType, advanceAmountPkr: Number(advanceAmountPkr) }),
      });
      setModalOpen(false);
      setDestination('');
      setPurpose('');
      setFeedback({ variant: 'success', title: 'Travel Submitted', message: 'Travel request routed according to Route A/B rules.' });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Submission Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleDecision = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/v1/ops/travel/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback({ variant: 'success', title: 'Updated', message: `Travel request ${decision}.` });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Action Blocked', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleId) return;
    try {
      await apiFetch(`/api/v1/ops/travel/${settleId}/settle`, {
        method: 'POST',
        body: JSON.stringify({ actualSpentPkr: Number(actualSpentPkr) }),
      });
      setSettleId(null);
      setFeedback({ variant: 'success', title: 'Travel Settled', message: 'Travel settlement recorded.' });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Settlement Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const cols: DataTableColumn<TravelRow>[] = [
    { key: 'destination', header: 'Destination', render: (r) => r.destination },
    { key: 'routeType', header: 'Route', render: (r) => (r.routeType === 'route_b_cash_advance' ? 'Route B (Cash Advance)' : 'Route A (No Cash)') },
    { key: 'advanceAmountPkr', header: 'Advance (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.advanceAmountPkr)}</span> },
    { key: 'status', header: 'Status', render: (r) => r.status.replace(/_/g, ' ') },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex gap-1.5">
          {isApprover && (r.status === 'pending' || r.status === 'escalated_to_finance') && r.uid !== session?.uid && (
            <>
              <button type="button" onClick={() => void handleDecision(r.id, 'approved')} className="rounded border border-teal-200 px-2 py-1 text-[11px] text-teal-700">
                Approve
              </button>
              <button type="button" onClick={() => void handleDecision(r.id, 'rejected')} className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700">
                Reject
              </button>
            </>
          )}
          {r.status === 'approved' && r.routeType === 'route_b_cash_advance' && r.settlementStatus === 'pending_settlement' && (
            <button type="button" onClick={() => setSettleId(r.id)} className="rounded border border-blue-200 px-2 py-1 text-[11px] text-blue-700">
              Settle
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Travel & Outdoor Duty</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Route A (no cash) vs Route B (cash advance with Finance escalation & settlement).
          </p>
        </div>
        {isAuthenticated && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white"
          >
            <Plane className="h-3.5 w-3.5" />
            New Travel Request
          </button>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <DataTable title="Travel & Duty Requests" subtitle="/tenants/{tenantId}/travelRequests" columns={cols} rows={requests} rowKey={(r) => r.id} emptyTitle="No Travel Requests" emptyDescription="Submit Route A or Route B travel duty requests." />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title="New Travel / Outdoor Duty Request">
        <form onSubmit={handleSubmit} className="space-y-3">
          <FormField id="tr-dest" label="Destination">
            <input id="tr-dest" required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Lahore Client Office" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          </FormField>
          <FormField id="tr-purp" label="Purpose">
            <input id="tr-purp" required value={purpose} onChange={(e) => setPurpose(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="tr-s" label="Start Date">
              <input id="tr-s" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </FormField>
            <FormField id="tr-e" label="End Date">
              <input id="tr-e" type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </FormField>
          </div>
          <FormField id="tr-route" label="Approval Route">
            <select id="tr-route" value={routeType} onChange={(e) => setRouteType(e.target.value as typeof routeType)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
              <option value="route_a_no_cash">Route A — No Cash Advance</option>
              <option value="route_b_cash_advance">Route B — Cash Advance (Finance Escalation)</option>
            </select>
          </FormField>
          {routeType === 'route_b_cash_advance' && (
            <FormField id="tr-adv" label="Advance Amount (PKR)">
              <input id="tr-adv" type="number" min={1} required value={advanceAmountPkr} onChange={(e) => setAdvanceAmountPkr(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
            </FormField>
          )}
          <button type="submit" className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white">Submit Travel Request</button>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(settleId)} onClose={() => setSettleId(null)} title="Submit Travel Settlement">
        <form onSubmit={handleSettle} className="space-y-3">
          <FormField id="tr-spent" label="Actual Spent (PKR)">
            <input id="tr-spent" type="number" min={0} required value={actualSpentPkr} onChange={(e) => setActualSpentPkr(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
          <button type="submit" className="w-full rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white">Record Settlement</button>
        </form>
      </ModalDialog>
    </div>
  );
};

export const TrainingModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isHrOrSuper = session?.role === 'super_admin' || session?.role === 'hr_admin';

  const [trainings, setTrainings] = useState<TrainingRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [markTraining, setMarkTraining] = useState<TrainingRow | null>(null);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [venue, setVenue] = useState('Karachi HQ Conference Room');
  const [attStatus, setAttStatus] = useState<'attended' | 'absent'>('attended');
  const [absenceReason, setAbsenceReason] = useState('');
  const [learningSummary, setLearningSummary] = useState('');
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await apiFetch<{ trainings: TrainingRow[] }>('/api/v1/ops/trainings');
    setTrainings(res.trainings);
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/ops/trainings', {
        method: 'POST',
        body: JSON.stringify({ title, topic, sessionDate, venue, mandatory: true }),
      });
      setModalOpen(false);
      setTitle('');
      setTopic('');
      setFeedback({ variant: 'success', title: 'Training Scheduled', message: 'Session published to tenant workforce.' });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Creation Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleMarkAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markTraining) return;
    try {
      await apiFetch(`/api/v1/ops/trainings/${markTraining.id}/attendance`, {
        method: 'POST',
        body: JSON.stringify({ attendanceStatus: attStatus, absenceReason, learningSummary }),
      });
      setMarkTraining(null);
      setAbsenceReason('');
      setLearningSummary('');
      setFeedback({ variant: 'success', title: 'Training Record Saved', message: 'Attendance & compliance note recorded.' });
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Validation Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Training & Seminars</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Session scheduling, mandatory absence justifications, and post-training learning summaries.
          </p>
        </div>
        {isHrOrSuper && isAuthenticated && (
          <button type="button" onClick={() => setModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white">
            <GraduationCap className="h-3.5 w-3.5" />
            Schedule Training
          </button>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <DataTable
        title="Training Sessions"
        subtitle="/tenants/{tenantId}/trainings"
        columns={[
          { key: 'title', header: 'Title', render: (r) => r.title },
          { key: 'sessionDate', header: 'Date', render: (r) => <span className="font-mono text-xs">{r.sessionDate}</span> },
          { key: 'venue', header: 'Venue', render: (r) => r.venue },
          {
            key: 'mark',
            header: 'Compliance',
            align: 'right',
            render: (r) =>
              isAuthenticated ? (
                <button type="button" onClick={() => setMarkTraining(r)} className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium">
                  Log Attendance / Summary
                </button>
              ) : (
                '—'
              ),
          },
        ]}
        rows={trainings}
        rowKey={(r) => r.id}
        emptyTitle="No Training Sessions Scheduled"
        emptyDescription="HR Admin can schedule seminars and enforce attendance summaries."
      />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title="Schedule Training / Seminar">
        <form onSubmit={handleCreate} className="space-y-3">
          <FormField id="trn-t" label="Title">
            <input id="trn-t" required value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          </FormField>
          <FormField id="trn-top" label="Topic">
            <input id="trn-top" value={topic} onChange={(e) => setTopic(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="trn-d" label="Date">
              <input id="trn-d" type="date" required value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </FormField>
            <FormField id="trn-v" label="Venue">
              <input id="trn-v" value={venue} onChange={(e) => setVenue(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </FormField>
          </div>
          <button type="submit" className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white">Create Training</button>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(markTraining)} onClose={() => setMarkTraining(null)} title={`Log Training · ${markTraining?.title || ''}`}>
        <form onSubmit={handleMarkAttendance} className="space-y-3">
          <FormField id="trn-st" label="Status">
            <select id="trn-st" value={attStatus} onChange={(e) => setAttStatus(e.target.value as typeof attStatus)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
              <option value="attended">Attended (Learning Summary Required)</option>
              <option value="absent">Absent (Reason Mandatory)</option>
            </select>
          </FormField>
          {attStatus === 'attended' ? (
            <FormField id="trn-sum" label="Post-Training Learning Summary">
              <textarea id="trn-sum" required rows={3} value={learningSummary} onChange={(e) => setLearningSummary(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </FormField>
          ) : (
            <FormField id="trn-abs" label="Mandatory Absence Reason">
              <textarea id="trn-abs" required rows={3} value={absenceReason} onChange={(e) => setAbsenceReason(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
            </FormField>
          )}
          <button type="submit" className="w-full rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white">Save Training Record</button>
        </form>
      </ModalDialog>
    </div>
  );
};

export const ExpensesAssetsModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isFinanceOrSuper = session?.role === 'super_admin' || session?.role === 'finance_approver';
  const isHrOrSuper = session?.role === 'super_admin' || session?.role === 'hr_admin';

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [astModalOpen, setAstModalOpen] = useState(false);

  const [expCat, setExpCat] = useState<'hardware' | 'software' | 'operations' | 'travel_misc'>('operations');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('5000');

  const [assetTag, setAssetTag] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetVal, setAssetVal] = useState('180000');
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    const [eRes, aRes] = await Promise.all([
      apiFetch<{ expenses: ExpenseRow[] }>('/api/v1/ops/expenses'),
      apiFetch<{ assets: AssetRow[] }>('/api/v1/ops/assets'),
    ]);
    setExpenses(eRes.expenses);
    setAssets(aRes.assets);
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/ops/expenses', {
        method: 'POST',
        body: JSON.stringify({ category: expCat, title: expTitle, amountPkr: Number(expAmount) }),
      });
      setExpModalOpen(false);
      setExpTitle('');
      setFeedback({ variant: 'success', title: 'Expense Claim Submitted', message: 'Expense queued for Finance verification.' });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Submission Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleExpenseDecision = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/v1/ops/expenses/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback({ variant: 'success', title: `Expense ${decision}`, message: 'Updated expense ledger.' });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Blocked', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/ops/assets', {
        method: 'POST',
        body: JSON.stringify({ assetTag, name: assetName, valuePkr: Number(assetVal) }),
      });
      setAstModalOpen(false);
      setAssetTag('');
      setAssetName('');
      setFeedback({ variant: 'success', title: 'Asset Registered', message: 'Company asset added to register.' });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Error', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Expenses & Asset Register</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            PKR expense claims with Finance verification and IT/office asset tracking.
          </p>
        </div>
        {isAuthenticated && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setExpModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white">
              <Receipt className="h-3.5 w-3.5" />
              Claim Expense
            </button>
            {isHrOrSuper && (
              <button type="button" onClick={() => setAstModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium">
                <Plus className="h-3.5 w-3.5" />
                Register Asset
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <DataTable
        title="Expense Claims"
        subtitle="/tenants/{tenantId}/expenses"
        columns={[
          { key: 'title', header: 'Item', render: (r) => r.title },
          { key: 'category', header: 'Category', render: (r) => r.category },
          { key: 'amountPkr', header: 'Amount (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.amountPkr)}</span> },
          { key: 'status', header: 'Status', render: (r) => r.status },
          {
            key: 'act',
            header: 'Verify',
            align: 'right',
            render: (r) =>
              isFinanceOrSuper && r.status === 'pending' && r.uid !== session?.uid ? (
                <div className="inline-flex gap-1.5">
                  <button type="button" onClick={() => void handleExpenseDecision(r.id, 'approved')} className="rounded border border-teal-200 px-2 py-1 text-[11px] text-teal-700">Approve</button>
                  <button type="button" onClick={() => void handleExpenseDecision(r.id, 'rejected')} className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700">Reject</button>
                </div>
              ) : (
                '—'
              ),
          },
        ]}
        rows={expenses}
        rowKey={(r) => r.id}
        emptyTitle="No Expense Claims"
        emptyDescription="Submitted operational and travel expenses appear here."
      />

      <DataTable
        title="Company Asset Register"
        subtitle="/tenants/{tenantId}/assets"
        columns={[
          { key: 'assetTag', header: 'Tag', render: (r) => <span className="font-mono text-xs">{r.assetTag}</span> },
          { key: 'name', header: 'Asset', render: (r) => <span className="inline-flex items-center gap-1.5"><Laptop className="h-3.5 w-3.5 text-slate-400" />{r.name}</span> },
          { key: 'valuePkr', header: 'Value (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.valuePkr)}</span> },
          { key: 'assignedName', header: 'Assigned To', render: (r) => r.assignedName || 'Unassigned' },
          { key: 'status', header: 'Status', render: (r) => r.status },
        ]}
        rows={assets}
        rowKey={(r) => r.id}
        emptyTitle="No Assets Registered"
        emptyDescription="HR / Super Admin can log laptops, phones, and returnable hardware."
      />

      <ModalDialog open={expModalOpen} onClose={() => setExpModalOpen(false)} title="Submit Expense Claim">
        <form onSubmit={handleCreateExpense} className="space-y-3">
          <FormField id="ex-cat" label="Category">
            <select id="ex-cat" value={expCat} onChange={(e) => setExpCat(e.target.value as typeof expCat)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
              <option value="operations">Operations</option>
              <option value="hardware">Hardware</option>
              <option value="software">Software</option>
              <option value="travel_misc">Travel Misc</option>
            </select>
          </FormField>
          <FormField id="ex-tit" label="Description">
            <input id="ex-tit" required value={expTitle} onChange={(e) => setExpTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          </FormField>
          <FormField id="ex-amt" label="Amount (PKR)">
            <input id="ex-amt" type="number" min={1} required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
          <button type="submit" className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white">Submit Claim</button>
        </form>
      </ModalDialog>

      <ModalDialog open={astModalOpen} onClose={() => setAstModalOpen(false)} title="Register Company Asset">
        <form onSubmit={handleCreateAsset} className="space-y-3">
          <FormField id="ast-tag" label="Asset Tag">
            <input id="ast-tag" required value={assetTag} onChange={(e) => setAssetTag(e.target.value)} placeholder="WP-LPT-042" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
          <FormField id="ast-name" label="Asset Name / Model">
            <input id="ast-name" required value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="MacBook Pro 14 M3" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          </FormField>
          <FormField id="ast-val" label="Value (PKR)">
            <input id="ast-val" type="number" min={0} value={assetVal} onChange={(e) => setAssetVal(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
          <button type="submit" className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white">Save Asset</button>
        </form>
      </ModalDialog>
    </div>
  );
};
