import React, { useCallback, useEffect, useState } from 'react';
import { ref as storageRef, uploadBytes } from 'firebase/storage';
import { Building, FileCheck2, Plus, Upload, UserPlus } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch, storage } from '../../lib/firebase';
import { formatPkr } from '../../lib/i18n';
import type { CompanyRole } from '../../types/workpulse';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';

interface DepartmentItem {
  id: string;
  name: string;
  code: string;
  status: string;
}

interface DesignationItem {
  id: string;
  title: string;
  grade?: string;
  status: string;
}

interface EmployeeItem {
  id: string;
  employeeCode: string;
  uid: string;
  fullName: string;
  phoneMasked: string;
  cnicMasked?: string;
  departmentId?: string;
  designationId?: string;
  role: CompanyRole;
  shiftType: 'fixed' | 'flexi';
  basicSalaryPkr?: number;
  status: string;
}

interface FileItem {
  id: string;
  ownerUid: string;
  category: string;
  fileName: string;
  storagePath: string;
}

export const EmployeesModule: React.FC = () => {
  const { isAuthenticated, session, activeTenantId } = useTenantContext();
  const isHrOrSuper = session?.role === 'super_admin' || session?.role === 'hr_admin';
  const isSuperAdmin = session?.role === 'super_admin';

  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [designations, setDesignations] = useState<DesignationItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error' | 'info'; title: string; message: string } | null>(null);

  // Modals
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [desigModalOpen, setDesigModalOpen] = useState(false);
  const [uploadModalEmp, setUploadModalEmp] = useState<EmployeeItem | null>(null);

  // Employee Form
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('+923');
  const [cnicNumber, setCnicNumber] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [role, setRole] = useState<CompanyRole>('employee');
  const [shiftType, setShiftType] = useState<'fixed' | 'flexi'>('fixed');
  const [basicSalaryPkr, setBasicSalaryPkr] = useState('85000');
  const [houseAllowancePkr, setHouseAllowancePkr] = useState('15000');
  const [medicalAllowancePkr, setMedicalAllowancePkr] = useState('8000');

  // Dept/Desig Form
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [desigTitle, setDesigTitle] = useState('');
  const [desigGrade, setDesigGrade] = useState('');

  // File Upload Form
  const [docCategory, setDocCategory] = useState<'cnic_front' | 'cnic_back' | 'resume' | 'contract'>('cnic_front');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isAuthenticated || !activeTenantId) return;
    setLoading(true);
    try {
      const [empRes, deptRes, desigRes, fileRes] = await Promise.all([
        apiFetch<{ employees: EmployeeItem[] }>('/api/v1/org/employees'),
        apiFetch<{ departments: DepartmentItem[] }>('/api/v1/org/departments'),
        apiFetch<{ designations: DesignationItem[] }>('/api/v1/org/designations'),
        apiFetch<{ files: FileItem[] }>('/api/v1/org/files'),
      ]);
      setEmployees(empRes.employees);
      setDepartments(deptRes.departments);
      setDesignations(desigRes.designations);
      setFiles(fileRes.files);
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Unable to Load Workforce Records',
        message: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, activeTenantId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/org/departments', {
        method: 'POST',
        body: JSON.stringify({ name: deptName, code: deptCode }),
      });
      setDeptModalOpen(false);
      setDeptName('');
      setDeptCode('');
      setFeedback({ variant: 'success', title: 'Department Added', message: 'Department created in tenant directory.' });
      await loadAll();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Department Error', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateDesignation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/org/designations', {
        method: 'POST',
        body: JSON.stringify({ title: desigTitle, grade: desigGrade }),
      });
      setDesigModalOpen(false);
      setDesigTitle('');
      setDesigGrade('');
      setFeedback({ variant: 'success', title: 'Designation Added', message: 'Designation created.' });
      await loadAll();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Designation Error', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/org/employees', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          mobileNumber,
          cnicNumber,
          departmentId,
          designationId,
          role,
          shiftType,
          basicSalaryPkr: Number(basicSalaryPkr) || 0,
          houseAllowancePkr: Number(houseAllowancePkr) || 0,
          medicalAllowancePkr: Number(medicalAllowancePkr) || 0,
        }),
      });
      setEmpModalOpen(false);
      setFullName('');
      setMobileNumber('+923');
      setCnicNumber('');
      setFeedback({ variant: 'success', title: 'Employee Onboarded', message: 'Employee account, WhatsApp identity, and PF account created.' });
      await loadAll();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Onboarding Failed', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleEmployeeStatus = async (emp: EmployeeItem) => {
    const nextStatus = emp.status === 'active' ? 'inactive' : 'active';
    try {
      await apiFetch(`/api/v1/org/employees/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback({
        variant: 'success',
        title: 'Status Updated',
        message: `${emp.fullName} marked as ${nextStatus} (soft deactivation preserves audit trail).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Update Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadModalEmp || !selectedFile || !activeTenantId) return;
    setSubmitting(true);
    try {
      const safeName = `${Date.now()}_${selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const path = `tenants/${activeTenantId}/employees/${uploadModalEmp.uid}/${safeName}`;
      await uploadBytes(storageRef(storage, path), selectedFile, {
        contentType: selectedFile.type || 'application/pdf',
      });
      await apiFetch('/api/v1/org/files', {
        method: 'POST',
        body: JSON.stringify({
          ownerUid: uploadModalEmp.uid,
          category: docCategory,
          fileName: selectedFile.name,
          storagePath: path,
          contentType: selectedFile.type || 'application/pdf',
          sizeBytes: selectedFile.size,
        }),
      });
      setUploadModalEmp(null);
      setSelectedFile(null);
      setFeedback({ variant: 'success', title: 'Document Uploaded', message: 'File encrypted in tenant Cloud Storage vault.' });
      await loadAll();
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Document Upload Failed',
        message: err instanceof Error ? err.message : 'Ensure file is JPEG/PNG/PDF <= 10MB.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const deptNameById = new Map(departments.map((d) => [d.id, d.name]));

  const empColumns: DataTableColumn<EmployeeItem>[] = [
    { key: 'employeeCode', header: 'ID', render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    {
      key: 'fullName',
      header: 'Employee',
      sortValue: (r) => r.fullName,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-white">{r.fullName}</div>
          <div className="text-[11px] font-mono text-slate-500">{r.phoneMasked} · CNIC {r.cnicMasked || '—'}</div>
        </div>
      ),
    },
    {
      key: 'departmentId',
      header: 'Department',
      render: (r) => deptNameById.get(r.departmentId || '') || 'Unassigned',
    },
    { key: 'role', header: 'Role', render: (r) => <span className="font-mono text-xs">{r.role}</span> },
    { key: 'shiftType', header: 'Shift', render: (r) => (r.shiftType === 'flexi' ? 'Flexi (9h)' : 'Fixed (09:00)') },
    ...(session?.role !== 'department_manager'
      ? [
          {
            key: 'basicSalaryPkr',
            header: 'Basic (PKR)',
            align: 'right' as const,
            render: (r: EmployeeItem) => (
              <span className="font-mono tabular-nums">{formatPkr(r.basicSalaryPkr || 0)}</span>
            ),
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span className={r.status === 'active' ? 'text-teal-700 dark:text-teal-400 font-medium' : 'text-rose-600 font-medium'}>
          {r.status}
        </span>
      ),
    },
    ...(isHrOrSuper
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (r: EmployeeItem) => (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setUploadModalEmp(r)}
                  className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Docs
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleEmployeeStatus(r)}
                  className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {r.status === 'active' ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Workforce, Departments & Document Vault
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tenant-isolated employee onboarding, CNIC/contract vault, departments, and designations.
          </p>
        </div>

        {isHrOrSuper && isAuthenticated && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDeptModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
            >
              <Building className="h-3.5 w-3.5" />
              Add Department
            </button>
            <button
              type="button"
              onClick={() => setDesigModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Designation
            </button>
            <button
              type="button"
              onClick={() => setEmpModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Onboard Employee
            </button>
          </div>
        )}
      </div>

      {!isAuthenticated && (
        <StatusBanner
          variant="info"
          title="Authentication Required"
          message="Sign in with your company WhatsApp number to view or manage tenant employees."
        />
      )}
      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <DataTable
        title="Employee Directory"
        subtitle="/tenants/{tenantId}/employees"
        columns={empColumns}
        rows={employees}
        rowKey={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search name or code..."
        searchFilter={(r, q) => r.fullName.toLowerCase().includes(q) || r.employeeCode.toLowerCase().includes(q)}
        emptyTitle="No Employees Onboarded Yet"
        emptyDescription="HR Admin or Company Super Admin can onboard employees with WhatsApp numbers, shifts, and PKR salary."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <DataTable
          title="Departments"
          subtitle={`${departments.length} configured`}
          columns={[
            { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'name', header: 'Name', render: (r) => r.name },
            { key: 'status', header: 'Status', render: (r) => r.status },
          ]}
          rows={departments}
          rowKey={(r) => r.id}
          emptyTitle="No Departments"
          emptyDescription="Add departments to organize teams and manager approvals."
        />

        <DataTable
          title="HR Document Vault"
          subtitle={`${files.length} files tracked (/tenants/{tenantId}/files)`}
          columns={[
            { key: 'category', header: 'Type', render: (r) => <span className="font-mono text-xs">{r.category}</span> },
            { key: 'fileName', header: 'File', render: (r) => r.fileName },
            {
              key: 'storagePath',
              header: 'Vault',
              render: () => (
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 text-xs">
                  <FileCheck2 className="h-3.5 w-3.5" /> Secured
                </span>
              ),
            },
          ]}
          rows={files}
          rowKey={(r) => r.id}
          emptyTitle="No Documents Uploaded"
          emptyDescription="Upload CNIC front/back, resumes, and contracts per employee."
        />
      </div>

      {/* Modals */}
      <ModalDialog open={deptModalOpen} onClose={() => setDeptModalOpen(false)} title="Create Department">
        <form onSubmit={handleCreateDepartment} className="space-y-3">
          <FormField id="dept-name" label="Department Name">
            <input
              id="dept-name"
              required
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="Engineering"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </FormField>
          <FormField id="dept-code" label="Department Code">
            <input
              id="dept-code"
              required
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder="ENG"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white"
          >
            {submitting ? 'Saving...' : 'Create Department'}
          </button>
        </form>
      </ModalDialog>

      <ModalDialog open={desigModalOpen} onClose={() => setDesigModalOpen(false)} title="Create Designation">
        <form onSubmit={handleCreateDesignation} className="space-y-3">
          <FormField id="desig-title" label="Designation Title">
            <input
              id="desig-title"
              required
              value={desigTitle}
              onChange={(e) => setDesigTitle(e.target.value)}
              placeholder="Senior Software Engineer"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </FormField>
          <FormField id="desig-grade" label="Grade (Optional)">
            <input
              id="desig-grade"
              value={desigGrade}
              onChange={(e) => setDesigGrade(e.target.value)}
              placeholder="G-17"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white"
          >
            {submitting ? 'Saving...' : 'Create Designation'}
          </button>
        </form>
      </ModalDialog>

      <ModalDialog open={empModalOpen} onClose={() => setEmpModalOpen(false)} title="Onboard Employee">
        <form onSubmit={handleCreateEmployee} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField id="emp-name" label="Full Name">
              <input
                id="emp-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </FormField>
            <FormField id="emp-phone" label="WhatsApp Mobile">
              <input
                id="emp-phone"
                required
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="+923001234567"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField id="emp-cnic" label="CNIC (Masked on Store)">
              <input
                id="emp-cnic"
                value={cnicNumber}
                onChange={(e) => setCnicNumber(e.target.value)}
                placeholder="42101-1234567-1"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="emp-dept" label="Department">
              <select
                id="emp-dept"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </FormField>
            <FormField id="emp-desig" label="Designation">
              <select
                id="emp-desig"
                value={designationId}
                onChange={(e) => setDesignationId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="">Select designation</option>
                {designations.map((d) => (
                  <option key={d.id} value={d.id}>{d.title}</option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField id="emp-role" label="RBAC Role">
              <select
                id="emp-role"
                value={role}
                onChange={(e) => setRole(e.target.value as CompanyRole)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="employee">Employee</option>
                <option value="department_manager">Department Manager</option>
                {isSuperAdmin && <option value="hr_admin">HR Admin</option>}
                {isSuperAdmin && <option value="finance_approver">Finance Approver</option>}
              </select>
            </FormField>
            <FormField id="emp-shift" label="Assigned Shift">
              <select
                id="emp-shift"
                value={shiftType}
                onChange={(e) => setShiftType(e.target.value as 'fixed' | 'flexi')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="fixed">Fixed (09:00 – 17:45)</option>
                <option value="flexi">Flexi (09:00 – 10:30 window, 9h)</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <FormField id="emp-basic" label="Basic (PKR)">
              <input
                id="emp-basic"
                type="number"
                min={0}
                value={basicSalaryPkr}
                onChange={(e) => setBasicSalaryPkr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="emp-house" label="House (PKR)">
              <input
                id="emp-house"
                type="number"
                min={0}
                value={houseAllowancePkr}
                onChange={(e) => setHouseAllowancePkr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="emp-med" label="Medical (PKR)">
              <input
                id="emp-med"
                type="number"
                min={0}
                value={medicalAllowancePkr}
                onChange={(e) => setMedicalAllowancePkr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Onboarding...' : 'Onboard Employee'}
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(uploadModalEmp)}
        onClose={() => setUploadModalEmp(null)}
        title={`Upload HR Document · ${uploadModalEmp?.fullName || ''}`}
      >
        <form onSubmit={handleUploadDocument} className="space-y-3">
          <FormField id="doc-cat" label="Document Category">
            <select
              id="doc-cat"
              value={docCategory}
              onChange={(e) => setDocCategory(e.target.value as typeof docCategory)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            >
              <option value="cnic_front">CNIC Front</option>
              <option value="cnic_back">CNIC Back</option>
              <option value="resume">Resume / CV</option>
              <option value="contract">Employment Contract</option>
            </select>
          </FormField>
          <FormField id="doc-file" label="Select File (JPEG, PNG, PDF <= 10MB)">
            <input
              id="doc-file"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              required
              className="w-full text-xs"
            />
          </FormField>
          <button
            type="submit"
            disabled={submitting || !selectedFile}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{submitting ? 'Uploading...' : 'Upload to Vault'}</span>
          </button>
        </form>
      </ModalDialog>
    </div>
  );
};
