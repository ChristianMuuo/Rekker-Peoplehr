import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export type ReportExportAudience =
  | 'board_executive'
  | 'regulatory_audit'
  | 'department_operations'
  | 'internal_hr_review';

export type ReportMaskMode = 'odpc_masked' | 'standard_hr';

export interface ExportDepartmentItem {
  code: string;
  name: string;
  location?: string | null;
  headcount: number;
  budgetedPositions: number;
}

export interface ExportEmployeeItem {
  employeeNumber: string;
  firstName: string;
  lastName: string;
  jobTitle: string;
  departmentName: string;
  location: string;
  status: string;
  employmentType?: string;
  startDate: string | Date;
}

export interface ExportMetricItem {
  id: string;
  name: string;
  domain: string;
  owner: string;
  unit: string;
  minimumGroupSize: number;
  authorizedForCaller: boolean;
}

export interface ExportCasualAlertItem {
  employeeNumber: string;
  fullName: string;
  location: string;
  startDate: string;
  continuousDays: number;
  daysTo90Threshold: number;
  severity: 'overdue' | 'approaching';
  statutoryNote: string;
}

export interface ExportSelectedMetricSnapshot {
  id: string;
  name: string;
  unit: string;
  value: number | null;
  suppressedSmallGroup: boolean;
  suppressionReason?: string;
  asOf: string;
  rowCount: number;
  sourceMode: string;
}

export interface WorkforceReportExportPayload {
  organizationName: string;
  audience: ReportExportAudience;
  maskMode: ReportMaskMode;
  includeCensusDirectory: boolean;
  includeSalaryTotals: boolean;
  generatedAtIso: string;
  totalEmployees: number;
  activeEmployees: number;
  latestPayrollPeriod: string;
  latestPayrollGrossKes: number | null;
  departments: ExportDepartmentItem[];
  metricsCatalog: ExportMetricItem[];
  selectedMetric: ExportSelectedMetricSnapshot | null;
  casualAlerts: ExportCasualAlertItem[];
  employees: ExportEmployeeItem[];
}

export interface ExportExecutionSummary {
  filename: string;
  format: 'pdf' | 'xlsx' | 'csv';
  maskMode: ReportMaskMode;
  rowCount: number;
  sections: string[];
}

const AUDIENCE_LABELS: Record<ReportExportAudience, string> = {
  board_executive: 'Board / Executive Summary',
  regulatory_audit: 'Statutory / Regulatory Audit',
  department_operations: 'Department Operations',
  internal_hr_review: 'Internal HR Operations Review',
};

export function formatNairobiTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  const formatted = new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted} EAT (UTC+3)`;
}

export function buildExportFilename(
  extension: 'pdf' | 'xlsx' | 'csv',
  maskMode: ReportMaskMode,
  generatedAtIso: string,
): string {
  const dateStamp = generatedAtIso.slice(0, 10) || new Date().toISOString().slice(0, 10);
  const scopeTag = maskMode === 'odpc_masked' ? 'odpc_masked' : 'standard';
  if (extension === 'csv') {
    return `rekker_workforce_census_${scopeTag}_${dateStamp}.csv`;
  }
  return `rekker_workforce_analytics_${scopeTag}_${dateStamp}.${extension}`;
}

function maskEmployeeName(employeeNumber: string, fullName: string, maskMode: ReportMaskMode): string {
  if (maskMode === 'odpc_masked') {
    return `${employeeNumber} [ODPC Masked]`;
  }
  return fullName;
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const value = String(raw ?? '');
  const sanitized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${sanitized.replace(/"/g, '""')}"`;
}

function formatMetricValue(metric: ExportSelectedMetricSnapshot): string {
  if (metric.value === null) {
    return 'SUPPRESSED (< min group)';
  }
  if (metric.unit === 'kes') {
    return `KES ${metric.value.toLocaleString('en-KE')}`;
  }
  if (metric.unit === 'percent') {
    return `${metric.value}%`;
  }
  return metric.value.toLocaleString('en-KE');
}

export interface NormalizedReportTables {
  summaryRows: Array<[string, string]>;
  departmentRows: Array<{
    code: string;
    name: string;
    location: string;
    activeHeadcount: number;
    budgetedPositions: number;
    variance: number;
    utilizationPct: number;
  }>;
  metricsRows: Array<{
    id: string;
    name: string;
    domain: string;
    owner: string;
    unit: string;
    minimumGroupSize: number;
    access: string;
  }>;
  casualAlertRows: Array<{
    employeeNumber: string;
    personnel: string;
    location: string;
    startDate: string;
    continuousDays: number;
    daysTo90Threshold: number;
    severity: string;
    statutoryNote: string;
  }>;
  censusRows: Array<{
    employeeNumber: string;
    personnel: string;
    jobTitle: string;
    departmentName: string;
    location: string;
    status: string;
    employmentType: string;
    startDate: string;
  }>;
}

export function buildNormalizedReportTables(
  payload: WorkforceReportExportPayload,
): NormalizedReportTables {
  const generatedEat = formatNairobiTimestamp(payload.generatedAtIso);
  const privacyLabel =
    payload.maskMode === 'odpc_masked'
      ? 'ODPC Masked (Individual names & identifiers redacted)'
      : 'Standard Internal HR (Authorized PII scope)';

  const summaryRows: Array<[string, string]> = [
    ['Organization', payload.organizationName],
    ['Target Audience', AUDIENCE_LABELS[payload.audience]],
    ['Generated At', generatedEat],
    ['Privacy & Governance Mode', privacyLabel],
    ['Total Workforce', `${payload.totalEmployees} Personnel`],
    ['Active Employees', `${payload.activeEmployees} Active across ${payload.departments.length} divisions`],
    [
      'Latest Payroll Gross Run',
      payload.includeSalaryTotals && payload.latestPayrollGrossKes !== null
        ? `KES ${payload.latestPayrollGrossKes.toLocaleString('en-KE')} (${payload.latestPayrollPeriod})`
        : 'Redacted by report scope',
    ],
    ['Casual ≥75d Statutory Alerts (s.37)', `${payload.casualAlerts.length} employee(s) flagged`],
  ];

  if (payload.selectedMetric) {
    summaryRows.push([
      `Inspected Governed Metric (${payload.selectedMetric.id})`,
      `${payload.selectedMetric.name}: ${formatMetricValue(payload.selectedMetric)} (rows=${payload.selectedMetric.rowCount}, minGroup=${payload.selectedMetric.suppressedSmallGroup ? 'SUPPRESSED' : 'OK'})`,
    ]);
  }

  const departmentRows = payload.departments.map((dept) => {
    const variance = dept.headcount - dept.budgetedPositions;
    const utilizationPct =
      dept.budgetedPositions > 0
        ? Math.round((dept.headcount / dept.budgetedPositions) * 1000) / 10
        : 0;
    return {
      code: dept.code,
      name: dept.name,
      location: dept.location || '—',
      activeHeadcount: dept.headcount,
      budgetedPositions: dept.budgetedPositions,
      variance,
      utilizationPct,
    };
  });

  const metricsRows = payload.metricsCatalog.map((metric) => ({
    id: metric.id,
    name: metric.name,
    domain: metric.domain,
    owner: metric.owner,
    unit: metric.unit.toUpperCase(),
    minimumGroupSize: metric.minimumGroupSize,
    access: metric.authorizedForCaller ? 'Authorized' : 'Restricted',
  }));

  const casualAlertRows = payload.casualAlerts.map((alert) => ({
    employeeNumber: alert.employeeNumber,
    personnel: maskEmployeeName(alert.employeeNumber, alert.fullName, payload.maskMode),
    location: alert.location,
    startDate: alert.startDate,
    continuousDays: alert.continuousDays,
    daysTo90Threshold: alert.daysTo90Threshold,
    severity: alert.severity === 'overdue' ? 'OVERDUE (>90d)' : 'APPROACHING (≥75d)',
    statutoryNote: alert.statutoryNote,
  }));

  const censusRows = payload.includeCensusDirectory
    ? payload.employees.map((emp) => ({
        employeeNumber: emp.employeeNumber,
        personnel: maskEmployeeName(
          emp.employeeNumber,
          `${emp.firstName} ${emp.lastName}`.trim(),
          payload.maskMode,
        ),
        jobTitle: emp.jobTitle,
        departmentName: emp.departmentName,
        location: emp.location,
        status: emp.status,
        employmentType: emp.employmentType || 'permanent',
        startDate: String(emp.startDate).slice(0, 10),
      }))
    : [];

  return {
    summaryRows,
    departmentRows,
    metricsRows,
    casualAlertRows,
    censusRows,
  };
}

function getLastAutoTableFinalY(doc: jsPDF, fallbackY: number): number {
  const maybeDoc = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return typeof maybeDoc.lastAutoTable?.finalY === 'number'
    ? maybeDoc.lastAutoTable.finalY
    : fallbackY;
}

export function exportWorkforceReportPdf(
  payload: WorkforceReportExportPayload,
): ExportExecutionSummary {
  const tables = buildNormalizedReportTables(payload);
  const filename = buildExportFilename('pdf', payload.maskMode, payload.generatedAtIso);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const sections: string[] = ['Executive Summary', 'Department Capacity', 'Casual s.37 Alerts', 'Governed Metrics'];

  // Crimson corporate banner
  doc.setFillColor(199, 29, 29);
  doc.rect(0, 0, pageWidth, 68, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('REKKER PEOPLEOS · WORKFORCE ANALYTICS REPORT', 36, 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${payload.organizationName} | ${AUDIENCE_LABELS[payload.audience]} | ${formatNairobiTimestamp(payload.generatedAtIso)}`,
    36,
    49,
  );

  let cursorY = 88;
  doc.setTextColor(28, 25, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Executive Summary & Governance Context', 36, cursorY);

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: 36, right: 36 },
    head: [['Dimension', 'Reported Value']],
    body: tables.summaryRows,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [41, 37, 36] },
    headStyles: { fillColor: [247, 244, 239], textColor: [68, 64, 60], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 190, fontStyle: 'bold' } },
  });

  cursorY = getLastAutoTableFinalY(doc, cursorY + 120) + 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Department Headcount vs Budgeted Capacity', 36, cursorY);

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: 36, right: 36 },
    head: [['Code', 'Department', 'Location', 'Headcount', 'Budgeted', 'Variance', 'Util %']],
    body: tables.departmentRows.map((d) => [
      d.code,
      d.name,
      d.location,
      String(d.activeHeadcount),
      String(d.budgetedPositions),
      d.variance > 0 ? `+${d.variance}` : String(d.variance),
      `${d.utilizationPct.toFixed(1)}%`,
    ]),
    theme: 'striped',
    styles: { fontSize: 8.5, cellPadding: 4.5 },
    headStyles: { fillColor: [199, 29, 29], textColor: [255, 255, 255] },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
  });

  cursorY = getLastAutoTableFinalY(doc, cursorY + 100) + 18;
  if (cursorY > 690) {
    doc.addPage();
    cursorY = 42;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Casual-to-Term Service Threshold Alerts (Employment Act s.37)', 36, cursorY);

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: 36, right: 36 },
    head: [['Emp #', 'Personnel', 'Location', 'Days', 'To 90d', 'Severity']],
    body:
      tables.casualAlertRows.length > 0
        ? tables.casualAlertRows.map((a) => [
            a.employeeNumber,
            a.personnel,
            a.location,
            `${a.continuousDays}d`,
            `${a.daysTo90Threshold}d`,
            a.severity,
          ])
        : [['—', 'No casual staff currently >= 75 continuous days', '—', '0d', '—', 'CLEAR']],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 4.5 },
    headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' } },
  });

  cursorY = getLastAutoTableFinalY(doc, cursorY + 80) + 18;
  if (cursorY > 670) {
    doc.addPage();
    cursorY = 42;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('4. Governed Metrics Registry (@workspace/metrics)', 36, cursorY);

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: 36, right: 36 },
    head: [['Metric ID', 'Metric Name', 'Domain', 'Owner', 'Min Group', 'Access']],
    body: tables.metricsRows.map((m) => [
      m.id,
      m.name,
      m.domain,
      m.owner,
      String(m.minimumGroupSize),
      m.access,
    ]),
    theme: 'striped',
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [68, 64, 60], textColor: [255, 255, 255] },
    columnStyles: { 4: { halign: 'right' } },
  });

  if (payload.includeCensusDirectory && tables.censusRows.length > 0) {
    sections.push('Workforce Census');
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      `5. Workforce Census Directory (${tables.censusRows.length} records · ${payload.maskMode === 'odpc_masked' ? 'ODPC Masked' : 'Standard HR'})`,
      36,
      42,
    );

    autoTable(doc, {
      startY: 52,
      margin: { left: 36, right: 36 },
      head: [['Emp #', 'Personnel', 'Job Title', 'Department', 'Location', 'Status', 'Start Date']],
      body: tables.censusRows.map((row) => [
        row.employeeNumber,
        row.personnel,
        row.jobTitle,
        row.departmentName,
        row.location,
        row.status,
        row.startDate,
      ]),
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 3.5 },
      headStyles: { fillColor: [199, 29, 29], textColor: [255, 255, 255] },
    });
  }

  // Page footer across all generated pages
  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 113, 108);
    doc.text(
      `Rekker PeopleOS · ODPC Data Protection Act 2019 · ${payload.maskMode === 'odpc_masked' ? 'Masked Export' : 'Internal HR Export'}`,
      36,
      pageHeight - 20,
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 36, pageHeight - 20, { align: 'right' });
  }

  doc.save(filename);

  return {
    filename,
    format: 'pdf',
    maskMode: payload.maskMode,
    rowCount: tables.censusRows.length,
    sections,
  };
}

export function exportWorkforceReportExcel(
  payload: WorkforceReportExportPayload,
): ExportExecutionSummary {
  const tables = buildNormalizedReportTables(payload);
  const filename = buildExportFilename('xlsx', payload.maskMode, payload.generatedAtIso);
  const wb = XLSX.utils.book_new();
  const sheets: string[] = [];

  // 1. Executive Summary sheet
  const summarySheetData = [
    ['Rekker PeopleOS — Workforce Analytics & Statutory Compliance Workbook'],
    [],
    ['Dimension', 'Reported Value'],
    ...tables.summaryRows,
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetData);
  wsSummary['!cols'] = [{ wch: 38 }, { wch: 62 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');
  sheets.push('Executive Summary');

  // 2. Department Capacity sheet
  const wsDept = XLSX.utils.json_to_sheet(
    tables.departmentRows.map((d) => ({
      Code: d.code,
      Department: d.name,
      Location: d.location,
      'Active Headcount': d.activeHeadcount,
      'Budgeted Positions': d.budgetedPositions,
      Variance: d.variance,
      'Utilization (%)': d.utilizationPct,
    })),
  );
  wsDept['!cols'] = [
    { wch: 10 },
    { wch: 32 },
    { wch: 28 },
    { wch: 18 },
    { wch: 18 },
    { wch: 12 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDept, 'Department Capacity');
  sheets.push('Department Capacity');

  // 3. Governed Metrics sheet
  const wsMetrics = XLSX.utils.json_to_sheet(
    tables.metricsRows.map((m) => ({
      'Metric ID': m.id,
      'Metric Name': m.name,
      Domain: m.domain,
      Owner: m.owner,
      Unit: m.unit,
      'Min Group Size': m.minimumGroupSize,
      Access: m.access,
    })),
  );
  wsMetrics['!cols'] = [
    { wch: 32 },
    { wch: 34 },
    { wch: 16 },
    { wch: 22 },
    { wch: 10 },
    { wch: 16 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMetrics, 'Governed Metrics');
  sheets.push('Governed Metrics');

  // 4. Casual s.37 Alerts sheet
  const wsCasual = XLSX.utils.json_to_sheet(
    tables.casualAlertRows.length > 0
      ? tables.casualAlertRows.map((a) => ({
          'Employee #': a.employeeNumber,
          Personnel: a.personnel,
          Location: a.location,
          'Start Date': a.startDate,
          'Continuous Days': a.continuousDays,
          'Days to 90d Threshold': a.daysTo90Threshold,
          Severity: a.severity,
          'Statutory Note': a.statutoryNote,
        }))
      : [
          {
            'Employee #': '—',
            Personnel: 'No casual staff >= 75 continuous days',
            Location: '—',
            'Start Date': '—',
            'Continuous Days': 0,
            'Days to 90d Threshold': 0,
            Severity: 'CLEAR',
            'Statutory Note': 'All active casual personnel within statutory window.',
          },
        ],
  );
  wsCasual['!cols'] = [
    { wch: 14 },
    { wch: 24 },
    { wch: 26 },
    { wch: 14 },
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsCasual, 'Casual s37 Alerts');
  sheets.push('Casual s37 Alerts');

  // 5. Workforce Census sheet
  if (payload.includeCensusDirectory) {
    const wsCensus = XLSX.utils.json_to_sheet(
      tables.censusRows.map((r) => ({
        'Employee #': r.employeeNumber,
        Personnel: r.personnel,
        'Job Title': r.jobTitle,
        Department: r.departmentName,
        Location: r.location,
        Status: r.status,
        'Employment Type': r.employmentType,
        'Start Date': r.startDate,
      })),
    );
    wsCensus['!cols'] = [
      { wch: 14 },
      { wch: 26 },
      { wch: 28 },
      { wch: 28 },
      { wch: 26 },
      { wch: 12 },
      { wch: 16 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsCensus, 'Workforce Census');
    sheets.push('Workforce Census');
  }

  XLSX.writeFile(wb, filename);

  return {
    filename,
    format: 'xlsx',
    maskMode: payload.maskMode,
    rowCount: tables.censusRows.length,
    sections: sheets,
  };
}

export function exportWorkforceCensusCsv(
  payload: WorkforceReportExportPayload,
): ExportExecutionSummary {
  const tables = buildNormalizedReportTables(payload);
  const filename = buildExportFilename('csv', payload.maskMode, payload.generatedAtIso);
  const header = [
    'Employee Number',
    'Personnel',
    'Job Title',
    'Department',
    'Location',
    'Status',
    'Employment Type',
    'Start Date',
  ].join(',');

  const lines = tables.censusRows.map((row) =>
    [
      escapeCsvCell(row.employeeNumber),
      escapeCsvCell(row.personnel),
      escapeCsvCell(row.jobTitle),
      escapeCsvCell(row.departmentName),
      escapeCsvCell(row.location),
      escapeCsvCell(row.status),
      escapeCsvCell(row.employmentType),
      escapeCsvCell(row.startDate),
    ].join(','),
  );

  const csvContent = `${header}\n${lines.join('\n')}\n`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    filename,
    format: 'csv',
    maskMode: payload.maskMode,
    rowCount: tables.censusRows.length,
    sections: ['Workforce Census CSV'],
  };
}
