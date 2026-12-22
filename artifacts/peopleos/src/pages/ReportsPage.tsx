import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { useGetPeopleOsOverview, useListDepartments, useListEmployees } from '@workspace/api-client-react';
import { hasPermission, PERMISSIONS } from '@workspace/authz';
import { useUser } from '@/auth';
import { apiGet, apiPost } from '../lib/api';
import type {
  ExportExecutionSummary,
  ReportExportAudience,
  ReportMaskMode,
  WorkforceReportExportPayload,
} from '../lib/reportExports';
import { PeopleAnalyticsAndComplianceSection } from '@/components/phase2/PeopleAnalyticsAndComplianceSection';

interface GovernedMetricCatalogItem {
  id: string;
  name: string;
  domain: string;
  description: string;
  unit: string;
  owner: string;
  requiredPermission: string;
  freshness: string;
  minimumGroupSize: number;
  formulaNote: string;
  authorizedForCaller: boolean;
}

interface ComputedMetricResponse {
  definition: GovernedMetricCatalogItem;
  value: number | null;
  suppressedSmallGroup: boolean;
  suppressionReason?: string;
  breakdown?: Array<{ label: string; value: number; suppressed?: boolean }>;
  provenance: {
    metricIds: string[];
    asOf: string;
    rowCount: number;
    filters: Record<string, string | number | boolean | null>;
    minimumGroupSizeEnforced: number;
    sourceMode: string;
  };
}

interface CasualAlertItem {
  employeeId: string;
  employeeNumber: string;
  fullName: string;
  location: string;
  startDate: string;
  continuousDays: number;
  daysTo90Threshold: number;
  severity: 'overdue' | 'approaching';
  statutoryNote: string;
}

interface ReportReadinessResponse {
  snapshot: {
    audience: ReportExportAudience;
    exportFormat: 'pdf' | 'xlsx' | 'bundle';
    maskIndividualNames: boolean;
    evaluatedAtUtc: string;
  };
  evaluation: {
    model: string;
    totalOutputTokens: number;
    requiresOdpcMasking: {
      probability: number;
      confidence: number;
      flagged: boolean;
    };
    requiresStatutoryEscalation: {
      probability: number;
      confidence: number;
      flagged: boolean;
    };
    recommendedDistributionTier: {
      choice: string;
      confidence: number;
      probabilities: Record<string, number>;
    };
    complianceRiskRubric: {
      score: number;
      normalizedScore: number;
      confidence: number;
      topLevelIndex: number;
      topLevelLabel: string;
      legend: Record<string, string>;
      probabilities: Record<string, number>;
    };
  };
}

const TIER_DISPLAY_LABELS: Record<string, string> = {
  board_executive_summary: 'Board / Executive Summary',
  department_ops_pack: 'Department Ops Pack',
  hr_internal_restricted: 'HR Internal Restricted',
  statutory_compliance_pack: 'Statutory Compliance Pack',
  other: 'Custom Governance Review',
};

export function ReportsPage() {
  const { user } = useUser();
  const callerRole = (user as { role?: string } | null)?.role ?? 'hr_admin';
  const canExportUnmasked = hasPermission(callerRole, PERMISSIONS.EMPLOYEES_READ_SENSITIVE);

  const overview = useGetPeopleOsOverview();
  const employeesQuery = useListEmployees({ page: 1, pageSize: 100 });
  const deptsQuery = useListDepartments();
  const payrollQuery = useQuery({ queryKey: ['payroll-runs'], queryFn: () => apiGet('/api/payroll/runs') });
  const catalogQuery = useQuery({
    queryKey: ['metrics-catalog'],
    queryFn: () => apiGet<{ items: GovernedMetricCatalogItem[]; governanceNote: string }>('/api/metrics/catalog'),
  });
  const casualAlertsQuery = useQuery({
    queryKey: ['casual-tenure-alerts'],
    queryFn: () => apiGet<{ thresholdDays: number; statutoryLimitDays: number; totalAlerts: number; alerts: CasualAlertItem[] }>('/api/employees/casual-alerts'),
  });

  const [selectedMetricId, setSelectedMetricId] = useState<string>('workforce_headcount_total');
  const computeQuery = useQuery({
    queryKey: ['metrics-compute', selectedMetricId],
    queryFn: () => apiGet<ComputedMetricResponse>(`/api/metrics/compute/${selectedMetricId}`),
    enabled: Boolean(selectedMetricId),
  });

  // Direct PDF / Excel export configuration state
  const [audience, setAudience] = useState<ReportExportAudience>('internal_hr_review');
  const [maskMode, setMaskMode] = useState<ReportMaskMode>(canExportUnmasked ? 'standard_hr' : 'odpc_masked');
  const [includeCensusDirectory, setIncludeCensusDirectory] = useState<boolean>(true);
  const [includeSalaryTotals, setIncludeSalaryTotals] = useState<boolean>(true);
  const [exportNotice, setExportNotice] = useState<ExportExecutionSummary | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const effectiveMaskMode: ReportMaskMode = canExportUnmasked ? maskMode : 'odpc_masked';

  const readinessMutation = useMutation({
    mutationFn: (exportFormat: 'pdf' | 'xlsx' | 'bundle') =>
      apiPost<ReportReadinessResponse>('/api/reports/export-readiness', {
        audience,
        exportFormat,
        includeCensusDirectory,
        includeSalaryTotals,
        maskIndividualNames: effectiveMaskMode === 'odpc_masked',
        suppressedSmallGroupsCount: computeQuery.data?.suppressedSmallGroup ? 1 : 0,
      }),
  });

  const auditExportMutation = useMutation({
    mutationFn: (summary: ExportExecutionSummary) =>
      apiPost('/api/reports/export-audit', {
        format: summary.format,
        maskMode: summary.maskMode,
        rowCount: summary.rowCount,
        sections: summary.sections,
      }),
  });

  const employees = employeesQuery.data?.items ?? [];
  const depts = deptsQuery.data ?? [];
  const latestRun = payrollQuery.data?.runs?.[0];
  const catalog = catalogQuery.data?.items ?? [];
  const casualAlerts = casualAlertsQuery.data?.alerts ?? [];

  const buildCurrentPayload = (): WorkforceReportExportPayload => {
    const activeCount =
      overview.data?.stats?.activeEmployees ??
      employees.filter((e) => e.status === 'active').length;

    return {
      organizationName: 'Rekker Limited (Kenya)',
      audience,
      maskMode: effectiveMaskMode,
      includeCensusDirectory,
      includeSalaryTotals,
      generatedAtIso: new Date().toISOString(),
      totalEmployees: overview.data?.stats?.totalEmployees ?? employees.length,
      activeEmployees: activeCount,
      latestPayrollPeriod: latestRun?.period || 'March 2026',
      latestPayrollGrossKes: latestRun?.totalGross ?? 2158000,
      departments: depts.map((d) => ({
        code: d.code,
        name: d.name,
        location: d.location,
        headcount: d.headcount,
        budgetedPositions: d.budgetedPositions,
      })),
      metricsCatalog: catalog.map((m) => ({
        id: m.id,
        name: m.name,
        domain: m.domain,
        owner: m.owner,
        unit: m.unit,
        minimumGroupSize: m.minimumGroupSize,
        authorizedForCaller: m.authorizedForCaller,
      })),
      selectedMetric: computeQuery.data?.definition && computeQuery.data?.provenance
        ? {
            id: computeQuery.data.definition.id,
            name: computeQuery.data.definition.name,
            unit: computeQuery.data.definition.unit,
            value: computeQuery.data.value ?? null,
            suppressedSmallGroup: computeQuery.data.suppressedSmallGroup,
            suppressionReason: computeQuery.data.suppressionReason,
            asOf: computeQuery.data.provenance.asOf,
            rowCount: computeQuery.data.provenance.rowCount,
            sourceMode: computeQuery.data.provenance.sourceMode,
          }
        : null,
      casualAlerts: casualAlerts.map((a) => ({
        employeeNumber: a.employeeNumber,
        fullName: a.fullName,
        location: a.location,
        startDate: a.startDate,
        continuousDays: a.continuousDays,
        daysTo90Threshold: a.daysTo90Threshold,
        severity: a.severity,
        statutoryNote: a.statutoryNote,
      })),
      employees: employees.map((e) => ({
        employeeNumber: e.employeeNumber,
        firstName: e.firstName,
        lastName: e.lastName,
        jobTitle: e.jobTitle,
        departmentName: e.departmentName,
        location: e.location,
        status: e.status,
        employmentType: e.employmentType,
        startDate: e.startDate,
      })),
    };
  };

  const handleRunExport = async (format: 'pdf' | 'xlsx' | 'csv') => {
    setExportError(null);
    try {
      const payload = buildCurrentPayload();
      // Loaded on demand so the PDF/Excel libraries don't slow the first page view.
      const { exportWorkforceReportPdf, exportWorkforceReportExcel, exportWorkforceCensusCsv } =
        await import('../lib/reportExports');
      const summary =
        format === 'pdf'
          ? exportWorkforceReportPdf(payload)
          : format === 'xlsx'
            ? exportWorkforceReportExcel(payload)
            : exportWorkforceCensusCsv(payload);
      setExportNotice(summary);
      auditExportMutation.mutate(summary);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()} report.`);
    }
  };

  const deptChartData = useMemo(
    () =>
      depts.map((d) => ({
        code: d.code,
        active: d.headcount,
        budgeted: d.budgetedPositions,
      })),
    [depts],
  );

  const readinessEval = readinessMutation.data?.evaluation ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[.17em] text-[#bd2725]">Executive Intelligence / Data</p>
          <h1 className="font-display text-3xl font-semibold tracking-[-.035em] text-stone-900">Workforce Reports &amp; Analytics</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500">
            Live headcount utilization charts, governed metric provenance, Kenya Employment Act s.37 casual tenure alerts, and direct PDF, Excel, and CSV exports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="btn btn-secondary text-xs whitespace-nowrap shrink-0"
            data-testid="button-print-report"
          >
            <Printer size={14} /> Print
          </button>
          <button
            type="button"
            onClick={() => handleRunExport('csv')}
            className="btn btn-secondary text-xs whitespace-nowrap shrink-0"
            data-testid="button-export-csv"
          >
            <Download size={14} /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleRunExport('xlsx')}
            className="btn btn-secondary border border-emerald-700/20 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 text-xs whitespace-nowrap shrink-0"
            data-testid="button-export-excel"
          >
            <FileSpreadsheet size={14} /> Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => handleRunExport('pdf')}
            className="btn btn-primary text-xs whitespace-nowrap shrink-0"
            data-testid="button-export-pdf"
          >
            <FileText size={14} /> Export PDF
          </button>
        </div>
      </div>

      {exportNotice && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-900"
          data-testid="banner-export-success"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0 text-emerald-700" />
            <span>
              Generated <strong>{exportNotice.filename}</strong> ({exportNotice.maskMode === 'odpc_masked' ? 'ODPC Masked' : 'Standard HR'} · {exportNotice.sections.join(', ')})
            </span>
          </div>
          <span className="font-mono text-[11px] text-emerald-800 tabular-nums">
            {exportNotice.rowCount} census row(s)
          </span>
        </div>
      )}

      {exportError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900" data-testid="banner-export-error">
          <AlertTriangle size={15} className="shrink-0 text-[#C71D1D]" />
          <span>{exportError}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
        <div className="surface p-5">
          <p className="text-[11px] font-bold uppercase text-stone-400">Total Workforce</p>
          <p className="mt-2 font-display text-2xl font-bold text-stone-900">{overview.data?.stats?.totalEmployees ?? employees.length} Personnel</p>
          <p className="mt-1 text-xs text-emerald-700">Live PeopleOS Census</p>
        </div>
        <div className="surface p-5">
          <p className="text-[11px] font-bold uppercase text-stone-400">Latest Gross Run</p>
          <p className="mt-2 font-display text-2xl font-bold text-stone-900">KES {((latestRun?.totalGross ?? 2158000) / 1_000_000).toFixed(2)}M</p>
          <p className="mt-1 text-xs text-stone-500">{latestRun?.period || 'March 2026'}</p>
        </div>
        <div className="surface p-5">
          <p className="text-[11px] font-bold uppercase text-stone-400">Active Employees</p>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-800">{overview.data?.stats?.activeEmployees ?? employees.filter((e) => e.status === 'active').length}</p>
          <p className="mt-1 text-xs text-stone-500">Across {depts.length} divisions</p>
        </div>
        <div className="surface p-5">
          <p className="text-[11px] font-bold uppercase text-stone-400">Casual ≥75d Alerts</p>
          <p className="mt-2 font-display text-2xl font-bold text-red-700">{casualAlerts.length}</p>
          <p className="mt-1 text-xs text-stone-500">Employment Act s.37 review</p>
        </div>
      </div>

      {/* Export Package Controls & Gemini Decisions Pre-Export Readiness Triage */}
      <section className="surface p-5 md:p-6" data-testid="section-export-workbench">
        <div className="flex flex-col gap-3 border-b border-stone-100 pb-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C71D1D]">
              Export Package &amp; ODPC Governance Controls
            </p>
            <h2 className="mt-1 font-display text-lg font-semibold text-stone-900">
              PDF / Excel Scope &amp; Pre-Export Compliance Triage
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-stone-500">
              Configure audience redaction and included sections before generating PDF or Excel workbooks, or run a calibrated export readiness sort &amp; risk score on anonymized aggregate metrics.
            </p>
          </div>
          <button
            type="button"
            onClick={() => readinessMutation.mutate('bundle')}
            disabled={readinessMutation.isPending}
            className="btn btn-secondary text-xs whitespace-nowrap shrink-0 self-start md:self-auto"
            data-testid="button-evaluate-readiness"
          >
            <ShieldCheck size={14} className="text-[#C71D1D]" />
            {readinessMutation.isPending ? 'Evaluating Readiness…' : 'Evaluate Export Readiness'}
          </button>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <label htmlFor="export-audience" className="label">Target Audience</label>
            <select
              id="export-audience"
              value={audience}
              onChange={(e) => setAudience(e.target.value as ReportExportAudience)}
              className="field text-xs"
              data-testid="select-export-audience"
            >
              <option value="internal_hr_review">Internal HR Operations Review</option>
              <option value="board_executive">Board / Executive Summary</option>
              <option value="regulatory_audit">Statutory / Regulatory Audit</option>
              <option value="department_operations">Department Operations</option>
            </select>
          </div>

          <div>
            <label htmlFor="export-privacy" className="label">ODPC Privacy Mode</label>
            <select
              id="export-privacy"
              value={effectiveMaskMode}
              disabled={!canExportUnmasked}
              onChange={(e) => setMaskMode(e.target.value as ReportMaskMode)}
              className="field text-xs disabled:opacity-70"
              data-testid="select-export-masking"
            >
              <option value="odpc_masked">ODPC Masked (No Employee Names)</option>
              <option value="standard_hr">Standard Internal HR Directory</option>
            </select>
          </div>

          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-stone-700">
              <input
                type="checkbox"
                checked={includeCensusDirectory}
                onChange={(e) => setIncludeCensusDirectory(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 accent-[#C71D1D]"
                data-testid="checkbox-include-census"
              />
              Include Workforce Census Sheet / Table
            </label>
            <label className="flex cursor-pointer items-center gap-2 font-medium text-stone-700">
              <input
                type="checkbox"
                checked={includeSalaryTotals}
                onChange={(e) => setIncludeSalaryTotals(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 accent-[#C71D1D]"
                data-testid="checkbox-include-payroll"
              />
              Include Latest Gross Payroll Run
            </label>
          </div>

          <div className="flex flex-col justify-end gap-1.5 rounded-xl border border-stone-200 bg-[#faf8f5] p-3">
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Package Preview</span>
            <span className="font-mono text-[11px] font-semibold text-stone-800 tabular-nums">
              {includeCensusDirectory ? '5 Sections / Sheets' : '4 Aggregate Sections'}
            </span>
            <span className="text-[11px] text-stone-500">
              {effectiveMaskMode === 'odpc_masked'
                ? 'Individual names masked as EMP-XXX'
                : 'Authorized HR full name directory'}
            </span>
          </div>
        </div>

        {readinessMutation.isError && (
          <div
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950"
            data-testid="banner-readiness-error"
          >
            <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Pre-export Gemini readiness check unavailable</p>
              <p className="mt-0.5 text-amber-900">
                {readinessMutation.error instanceof Error
                  ? readinessMutation.error.message
                  : 'Unable to run compliance scoring right now. Direct PDF and Excel exports remain available.'}
              </p>
            </div>
          </div>
        )}

        {readinessEval && (
          <div
            className="mt-4 grid gap-3 border-t border-stone-100 pt-4 md:grid-cols-2 lg:grid-cols-4 text-xs tabular-nums"
            data-testid="panel-readiness-results"
          >
            <div className="rounded-xl border border-stone-200 bg-[#faf8f5] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">ODPC Masking Gate</p>
              <p className="mt-1.5 font-display text-lg font-bold text-stone-900">
                {readinessEval.requiresOdpcMasking.flagged ? 'Masking Recommended' : 'Scope Clear'}
              </p>
              <p className="mt-1 font-mono text-[11px] text-stone-600">
                P(mask)={(readinessEval.requiresOdpcMasking.probability * 100).toFixed(1)}% · conf={(readinessEval.requiresOdpcMasking.confidence * 100).toFixed(0)}%
              </p>
              {readinessEval.requiresOdpcMasking.flagged && effectiveMaskMode !== 'odpc_masked' && (
                <button
                  type="button"
                  onClick={() => setMaskMode('odpc_masked')}
                  className="mt-2 font-semibold text-[#C71D1D] underline underline-offset-2 hover:text-red-800"
                  data-testid="button-apply-odpc-mask"
                >
                  Switch to ODPC Masked
                </button>
              )}
            </div>

            <div className="rounded-xl border border-stone-200 bg-[#faf8f5] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Statutory §37 Gate</p>
              <p className="mt-1.5 font-display text-lg font-bold text-stone-900">
                {readinessEval.requiresStatutoryEscalation.flagged ? 'Escalation Flagged' : 'Within Threshold'}
              </p>
              <p className="mt-1 font-mono text-[11px] text-stone-600">
                P(escalate)={(readinessEval.requiresStatutoryEscalation.probability * 100).toFixed(1)}% · conf={(readinessEval.requiresStatutoryEscalation.confidence * 100).toFixed(0)}%
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 bg-[#faf8f5] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Distribution Tier</p>
              <p className="mt-1.5 font-display text-lg font-bold text-stone-900">
                {TIER_DISPLAY_LABELS[readinessEval.recommendedDistributionTier.choice] ??
                  readinessEval.recommendedDistributionTier.choice}
              </p>
              <p className="mt-1 font-mono text-[11px] text-stone-600">
                conf={(readinessEval.recommendedDistributionTier.confidence * 100).toFixed(0)}% · 0 output tokens
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 bg-[#faf8f5] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Compliance Risk Rubric</p>
              <p className="mt-1.5 font-display text-lg font-bold text-stone-900">
                {readinessEval.complianceRiskRubric.score.toFixed(2)} / 3.00
              </p>
              <p className="mt-1 text-[11px] leading-snug text-stone-600">
                {readinessEval.complianceRiskRubric.topLevelLabel}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Governed Metrics Catalogue & Provenance Explorer */}
      <section className="surface p-5 md:p-6" data-testid="section-governed-metrics">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#C71D1D]">
              Governed Metrics Registry (@workspace/metrics)
            </p>
            <h2 className="mt-1 font-display text-lg font-semibold text-stone-900">
              Single-Formula Metric Definitions &amp; Live Provenance
            </h2>
            <p className="mt-1 text-xs text-stone-500">
              {catalogQuery.data?.governanceNote ?? 'Every metric carries owner, formula, permission scope, and small-group suppression.'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <BarChart3 size={16} className="text-[#C71D1D]" />
            <span className="font-semibold text-stone-700 tabular-nums">{catalog.length} catalogued metrics</span>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="overflow-x-auto rounded-xl border border-stone-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 bg-[#f7f4ef] text-[10px] font-bold uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="px-3 py-2.5">Metric</th>
                  <th className="px-3 py-2.5">Domain / Owner</th>
                  <th className="px-3 py-2.5 text-right">Min Group</th>
                  <th className="px-3 py-2.5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {catalog.map((m) => (
                  <tr
                    key={m.id}
                    className={`hover:bg-stone-50/80 ${selectedMetricId === m.id ? 'bg-[#fdf5f3]' : ''}`}
                    data-testid={`row-metric-${m.id}`}
                  >
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-stone-900">{m.name}</p>
                      <p className="font-mono text-[10px] text-stone-500">{m.id}</p>
                    </td>
                    <td className="px-3 py-2.5 text-stone-600">
                      <span className="capitalize">{m.domain}</span> · {m.owner}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{m.minimumGroupSize}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={!m.authorizedForCaller}
                        onClick={() => setSelectedMetricId(m.id)}
                        className="btn btn-secondary min-h-7 px-2.5 text-[11px]"
                        data-testid={`button-compute-metric-${m.id}`}
                      >
                        {m.authorizedForCaller ? 'Compute' : 'Restricted'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-stone-200 bg-[#faf8f5] p-4 text-xs" data-testid="panel-metric-provenance">
            {computeQuery.isLoading ? (
              <p className="text-stone-500">Computing live metric &amp; provenance…</p>
            ) : computeQuery.isError ? (
              <p className="text-[#9b1c1c]">
                {computeQuery.error instanceof Error ? computeQuery.error.message : 'Unable to compute selected metric.'}
              </p>
            ) : computeQuery.data?.definition && computeQuery.data?.provenance ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-stone-900">{computeQuery.data.definition.name}</p>
                    <p className="mt-0.5 text-[11px] text-stone-500">{computeQuery.data.definition.formulaNote}</p>
                  </div>
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-stone-700 ring-1 ring-stone-200">
                    {(computeQuery.data.definition.unit ?? 'count').toUpperCase()}
                  </span>
                </div>

                <div className="rounded-xl border border-stone-200 bg-white p-3.5 tabular-nums">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Computed Value</p>
                  <p className="mt-1 font-display text-3xl font-bold text-stone-900" data-testid="text-metric-computed-value">
                    {computeQuery.data.value === null || computeQuery.data.value === undefined
                      ? 'SUPPRESSED (< min group)'
                      : computeQuery.data.definition.unit === 'kes'
                        ? `KES ${computeQuery.data.value.toLocaleString()}`
                        : computeQuery.data.definition.unit === 'percent'
                          ? `${computeQuery.data.value}%`
                          : computeQuery.data.value.toLocaleString()}
                  </p>
                </div>

                {computeQuery.data.suppressedSmallGroup && computeQuery.data.suppressionReason && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    <ShieldCheck size={14} className="mt-0.5 shrink-0" />
                    <span>{computeQuery.data.suppressionReason}</span>
                  </div>
                )}

                {(computeQuery.data.breakdown?.length ?? 0) > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Breakdown</p>
                    {computeQuery.data.breakdown!.map((b, i) => (
                      <div key={i} className="flex justify-between rounded bg-white px-2.5 py-1.5 tabular-nums">
                        <span className={b.suppressed ? 'text-stone-400 italic' : 'text-stone-700'}>{b.label}</span>
                        <span className="font-mono font-semibold text-stone-900">
                          {b.suppressed ? 'Masked' : b.value.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border-t border-stone-200 pt-2.5 font-mono text-[10px] text-stone-600 space-y-1 tabular-nums">
                  <p>provenance.metricIds: {(computeQuery.data.provenance.metricIds ?? []).join(', ')}</p>
                  <p>provenance.rowCount: {computeQuery.data.provenance.rowCount} · minGroup: {computeQuery.data.provenance.minimumGroupSizeEnforced}</p>
                  <p>provenance.sourceMode: {computeQuery.data.provenance.sourceMode}</p>
                  <p>provenance.asOf: {(computeQuery.data.provenance.asOf ?? '').slice(0, 19).replace('T', ' ')} UTC</p>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Casual Employment Act s.37 Tenure Threshold Alerts */}
      <section className="surface p-5 md:p-6" data-testid="section-casual-tenure-alerts">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-stone-900">
              Casual-to-Term Service Threshold Alerts (Kenya Employment Act §37)
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Highlights casual personnel reaching ≥75 continuous days of engagement ahead of the 90-day statutory review threshold.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-stone-600 tabular-nums">
            {casualAlerts.length} employee(s) flagged
          </span>
        </div>

        {casualAlerts.length === 0 ? (
          <p className="mt-3 text-xs text-stone-500">
            No active casual personnel currently exceed the {casualAlertsQuery.data?.thresholdDays ?? 75}-day threshold.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs tabular-nums">
            {casualAlerts.map((alert) => (
              <div key={alert.employeeId} className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-900">{alert.fullName}</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#C71D1D]">
                    <AlertTriangle size={12} /> {alert.continuousDays}d
                  </span>
                </div>
                <p className="mt-1 text-stone-600">{alert.employeeNumber} · {alert.location}</p>
                <p className="mt-1 text-[11px] text-amber-900">
                  {alert.severity === 'overdue'
                    ? 'Exceeds 90-day Employment Act §37 conversion threshold.'
                    : `${alert.daysTo90Threshold} days remaining before 90-day conversion review.`}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="surface p-6">
        <h3 className="font-display text-base font-bold text-stone-900">Department Headcount vs Budgeted Capacity</h3>
        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={deptChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
              <XAxis dataKey="code" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="active" name="Current Headcount" fill="#C71D1D" radius={[6, 6, 0, 0]} />
              <Bar dataKey="budgeted" name="Budgeted Positions" fill="#e7c8c0" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <PeopleAnalyticsAndComplianceSection />
    </div>
  );
}
