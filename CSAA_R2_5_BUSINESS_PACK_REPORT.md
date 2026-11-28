# CSAA r2.5 — BUSINESS PACK: PAYROLL EXPORTS AND SUBJECT-ACCESS EXPORTS EVIDENCE REPORT

Refer to the primary evidence report at `/CSAA_R2_5_BUSINESS_REPORT.md` for complete technical details, code snippets, and verification matrices.

**Build Identifier**: `r2.5-2026-10-03`  
**Round Identifier**: `r2.5-2026-10-03`  
**Service Worker Cache**: `csaa-r2.5-v1`  
**Live Production URL**: `https://csaalive.ai.studio`  
**Storage Architecture**: `external-db` (PostgreSQL with fail-loud container persistence boundary)  
**Verification Date**: 2026-10-03  
**Status**: VERIFIED & INTACT (103/103 Test Assertions Passed)

### Owner Decisions Compliance Highlights:
1. **Actual Clocked Hours**: Payroll export totals derive strictly from actual clocked hours.
2. **Approved Leave Separation**: Approved leave is displayed separately, never counted as worked hours, and never counted as absence.
3. **Organisation Overtime Threshold**: Weekly threshold configured by organisation admin. Unconfigured state outputs "Overtime threshold not configured."
4. **No Financial Calculations**: Salaries, pay rates, deductions, tax, bank details, and payments are strictly prohibited and architecturally excluded.
5. **Admin-Only Subject-Access Generation**: Official DSAR exports with mandatory purpose/reference tracking.
6. **No Staff Self-Service**: Out of scope for r2.5.
7. **Biometric Privacy Declaration**: Explicit mandatory statement included in all SAR outputs: *“No face template is held by the server.”*
