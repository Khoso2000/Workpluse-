import { jsPDF } from 'jspdf';
import { formatPkr } from './i18n';

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface PayslipPdfData {
  payslipId: string;
  month: string;
  companyName: string;
  employeeCode: string;
  employeeName: string;
  basicSalaryPkr: number;
  houseAllowancePkr: number;
  medicalAllowancePkr: number;
  overtimePkr: number;
  grossSalaryPkr: number;
  pfEmployeeDeductionPkr: number;
  pfEmployerContributionPkr: number;
  taxDeductionPkr: number;
  pfLoanDeductionPkr: number;
  totalDeductionsPkr: number;
  netPayablePkr: number;
}

export function downloadPayslipPdf(slip: PayslipPdfData): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFillColor(11, 25, 44);
  doc.rect(0, 0, 595, 84, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('WORKPULSE — MONTHLY PAYSLIP', 40, 38);
  doc.setFontSize(10);
  doc.text(`${slip.companyName || 'WorkPulse Tenant'} · Pay Period: ${slip.month} · Currency: PKR`, 40, 60);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text(`Employee: ${slip.employeeName} (${slip.employeeCode || '—'})`, 40, 118);
  doc.text(`Payslip Ref: ${slip.payslipId}`, 360, 118);

  let y = 160;
  const line = (label: string, amount: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(label, 48, y);
    doc.text(amount, 540, y, { align: 'right' });
    y += 22;
  };

  doc.setDrawColor(203, 213, 225);
  doc.line(40, 138, 555, 138);

  doc.setFont('helvetica', 'bold');
  doc.text('EARNINGS', 48, y);
  y += 22;
  line('Basic Salary', formatPkr(slip.basicSalaryPkr));
  line('House Allowance', formatPkr(slip.houseAllowancePkr));
  line('Medical Allowance', formatPkr(slip.medicalAllowancePkr));
  line('Overtime Pay', formatPkr(slip.overtimePkr));
  line('Gross Salary', formatPkr(slip.grossSalaryPkr), true);

  y += 10;
  doc.line(40, y, 555, y);
  y += 24;

  doc.setFont('helvetica', 'bold');
  doc.text('DEDUCTIONS', 48, y);
  y += 22;
  line('Provident Fund (Employee)', formatPkr(slip.pfEmployeeDeductionPkr));
  line('Income Tax', formatPkr(slip.taxDeductionPkr));
  line('PF Loan Installment', formatPkr(slip.pfLoanDeductionPkr));
  line('Total Deductions', formatPkr(slip.totalDeductionsPkr), true);

  y += 12;
  doc.setFillColor(241, 245, 249);
  doc.rect(40, y - 14, 515, 34, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('NET PAYABLE (PKR)', 48, y + 8);
  doc.text(formatPkr(slip.netPayablePkr), 540, y + 8, { align: 'right' });

  y += 46;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Employer PF Match Contributed: ${formatPkr(slip.pfEmployerContributionPkr)} · Generated in Asia/Karachi timezone`,
    40,
    y
  );

  doc.save(`WorkPulse_Payslip_${slip.month}_${slip.employeeCode || slip.payslipId}.pdf`);
}

export function downloadSummaryReportPdf(title: string, lines: Array<{ label: string; value: string }>): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFillColor(11, 25, 44);
  doc.rect(0, 0, 595, 76, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(`WORKPULSE — ${title.toUpperCase()}`, 40, 44);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  let y = 120;
  for (const item of lines) {
    doc.setFont('helvetica', 'normal');
    doc.text(item.label, 44, y);
    doc.setFont('helvetica', 'bold');
    doc.text(item.value, 540, y, { align: 'right' });
    y += 24;
  }

  doc.save(`WorkPulse_${title.replace(/[^a-zA-Z0-9]+/g, '_')}.pdf`);
}
