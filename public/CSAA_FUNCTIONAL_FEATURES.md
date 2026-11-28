# Staff Attendance App (SAA) — Current Features & Future Roadmap Specification

**Application Name**: Staff Attendance App (SAA)  
**Default Flagship Tenant**: The Fort Church, Abuja, Nigeria (`FORT`)  
**Current Production Build**: `r2.8-2026-10-05`  
**Timezone Standard**: West Africa Time (WAT / `Africa/Lagos`, UTC+1)  
**Compliance Standard**: Nigeria Data Protection Act (NDPA 2023)  
**Primary Database**: Managed External Relational PostgreSQL  
**Offline Architecture**: Progressive Web App (PWA) with Versioned Service Worker (`saa-r2.8-v1`)  

---

## Table of Contents

### Part I — Current Production Features (Built as of `r2.8`)
1. [Multi-Tenant Platform Architecture & Superadmin Console](#1-multi-tenant-platform-architecture--superadmin-console)
2. [Organisation Display Branding & Custom URL / Subdomain Foundation](#2-organisation-display-branding--custom-url--subdomain-foundation)
3. [Authentication, Role-Based Access Control & Rate Limiting](#3-authentication-role-based-access-control--rate-limiting)
4. [NDPA 2023 Privacy, Consent & Subject Access Request (SAR) Compliance](#4-ndpa-2023-privacy-consent--subject-access-request-sar-compliance)
5. [Staff Self-Service Attendance Portal & Geofenced Clocking](#5-staff-self-service-attendance-portal--geofenced-clocking)
6. [Anti-Buddy-Clocking: Cryptographic Device Signature Binding](#6-anti-buddy-clocking-cryptographic-device-signature-binding)
7. [Optional Face Verification Gate (Privacy-Preserving Liveness & Audit)](#7-optional-face-verification-gate-privacy-preserving-liveness--audit)
8. [Tamper-Evident Cryptographic Hash Chain & Integrity Dashboard](#8-tamper-evident-cryptographic-hash-chain--integrity-dashboard)
9. [Controlled Offline Provisional Attendance Capture & Admin Review](#9-controlled-offline-provisional-attendance-capture--admin-review)
10. [Leave Management Foundation (Staff Requests & Admin Approvals)](#10-leave-management-foundation-staff-requests--admin-approvals)
11. [Payroll Summary Exports & NDPA Data Portability](#11-payroll-summary-exports--ndpa-data-portability)
12. [Daily, Weekly & Monthly Analytics (Excel `.xlsx` & PDF Exports)](#12-daily-weekly--monthly-analytics-excel-xlsx--pdf-exports)
13. [Staff Account Lifecycle, QR Badges & Bulk Staff Deletion](#13-staff-account-lifecycle-qr-badges--bulk-staff-deletion)
14. [Disaster Recovery Backups, Health Telemetry & PWA Installability](#14-disaster-recovery-backups-health-telemetry--pwa-installability)

### Part II — Future Roadmap: Features That Will Make SAA Irresistibly Indispensable (Yet to Be Added)
1. [Instant WhatsApp, Push & Email Alerts (Zero-Effort Monitoring)](#roadmap-1-instant-whatsapp-push--email-alerts-zero-effort-monitoring)
2. [Late-Arrival & Missed Clock-Out Regularisation ("Exception Appeals")](#roadmap-2-late-arrival--missed-clock-out-regularisation-exception-appeals)
3. [Multi-Campus / Multi-Site & "Official Errand" Check-Ins](#roadmap-3-multi-campus--multi-site--official-errand-check-ins)
4. [Dynamic Shift Rostering, Per-Day Timings & Public Holiday Calendar](#roadmap-4-dynamic-shift-rostering-per-day-timings--public-holiday-calendar)
5. [Shared Front-Desk Kiosk Mode (Fallback for Dead Batteries / Non-Smartphone Staff)](#roadmap-5-shared-front-desk-kiosk-mode-fallback-for-dead-batteries--non-smartphone-staff)
6. [Clock-Out Daily Work Log / Handover Note](#roadmap-6-clock-out-daily-work-log--handover-note)
7. [Automated Net Payroll & Payslip Generator (Financial Integration)](#roadmap-7-automated-net-payroll--payslip-generator-financial-integration)
8. [Departments, Line Managers & Delegated Approvals](#roadmap-8-departments-line-managers--delegated-approvals)
9. [Punctuality Streaks, Reliability Score & Staff Recognition](#roadmap-9-punctuality-streaks-reliability-score--staff-recognition)
10. [Recommended Top 3 Priorities to Build Next](#recommended-top-3-priorities-to-build-next)

---

# PART I — CURRENT PRODUCTION FEATURES (BUILT AS OF `r2.8`)

## 1. Multi-Tenant Platform Architecture & Superadmin Console
- **Strict Tenant Isolation**: Every user, site, attendance record, leave request, device binding, and audit hash chain entry is scoped to an `org_id`.
- **Platform Superadmin Console (`SuperadminConsole.tsx`)**:
  - Create and manage multiple organisations with 3–8 character uppercase short codes (e.g., `FORT`, `ROCK`, `GRACE`).
  - Activate or deactivate entire tenant organisations.
  - Provision initial Organisation Administrator accounts.
  - Perform Superadmin-level **Bulk Staff Deletion** across any tenant organisation with automatic cryptographic integrity chain re-anchoring.

## 2. Organisation Display Branding & Custom URL / Subdomain Foundation
- **Dynamic Display Branding (`AdminBrandingSettings.tsx`)**:
  - Custom organisation display name, tagline/subtitle, and uploaded PNG/JPEG logo (validated for magic bytes, dimensions, and size).
  - Five curated WCAG-compliant colour presets (*Fort Green & Gold*, *Royal Navy & Gold*, *Slate & Teal*, *Burgundy & Cream*, *Charcoal & Emerald*).
- **Host & Subdomain Resolution Order**:
  1. **Configured Custom Host or Subdomain**: Resolves active tenant automatically from custom hostnames (e.g. `attendance.yourorg.com`) or tenant subdomains (`fort.yourdomain.com` via `SAA_BASE_DOMAIN`).
  2. **Query Parameter Fallback**: Supports `?org=FORT` or `?org=fort` (by `short_code` or `public_slug`).
  3. **Neutral SAA Fallback**: Unrecognised hosts or generic root visits display neutral **SAA — Staff Attendance App** branding without leaking any tenant's identity.

## 3. Authentication, Role-Based Access Control & Rate Limiting
- **Three Role Tiers**:
  - `superadmin`: Platform-level tenant directory, admin provisioning, and cross-tenant bulk staff cleanup.
  - `admin`: Organisation-wide attendance dashboard, staff management, geofence location setup, leave management, face settings, integrity verification, payroll/SAR exports, offline review, and branding.
  - `staff`: Mobile-first clocking portal, GPS self-test, personal attendance history, leave applications, and personal QR code card.
- **Security Hardening**:
  - `bcrypt` password hashing, 256-bit bearer tokens with 30-day rolling expiration, and mandatory first-login password change (`must_change_password`).
  - Sliding-window IP rate limiting on login and API endpoints, plus automatic account lockout after consecutive failed login attempts.

## 4. NDPA 2023 Privacy, Consent & Subject Access Request (SAR) Compliance
- **Mandatory Onboarding Consent Gate (`NdpaConsentModal.tsx`)**: Staff must review and accept the Nigeria Data Protection Act (NDPA 2023) privacy notice before clocking in; records an immutable `consent_at` timestamp.
- **Ephemeral Location Verification**: GPS coordinates are evaluated only at the moment of clock-in/clock-out and heartbeat checks; continuous background tracking outside shifts is never performed.
- **Subject Access Request (SAR) Export**: Admins can generate a complete NDPA-compliant JSON or CSV personal data package for any staff member on request.

## 5. Staff Self-Service Attendance Portal & Geofenced Clocking
- **One-Shift-Per-Day Enforcement**: Enforces one shift per calendar day in Nigeria time (`Africa/Lagos`, UTC+1).
- **High-Precision Geofence Verification**:
  - Validates Haversine distance against the organisation's configured GPS coordinates and radius.
  - Rejects poor-accuracy GPS readings (`> 150m`) to prevent cell-tower drift.
  - Automatically classifies arrivals as **PRESENT** (on time) or **LATE** based on the staff member's scheduled start time and grace period.
- **Live Geofence Heartbeat & Auto Clock-Out**:
  - Periodically checks geofence presence during an open shift and automatically clocks out a staff member after consecutive out-of-geofence readings (`auto_geofence`), or at 23:59 WAT (`auto_midnight`).
- **Interactive GPS Self-Test (`LocationSelfTest.tsx`)**: Lets staff test their live GPS accuracy, distance from premises in metres, and browser permissions before clocking in.

## 6. Anti-Buddy-Clocking: Cryptographic Device Signature Binding
- **Web Crypto ECDSA P-256 Hardware Key Pair**: Generates a non-exportable cryptographic key pair in the staff member's browser IndexedDB on first clock-in.
- **Signed Clock-In Challenges**: Every clock-in/out request is cryptographically signed by the bound device, preventing one staff member from logging into a colleague's account on their own phone to clock in for them.
- **Admin Device Reset**: Administrators can reset a staff member's bound device when they change or upgrade phones.

## 7. Optional Face Verification Gate (Privacy-Preserving Liveness & Audit)
- **Per-Organisation Policy (`AdminFaceSettings.tsx`)**: Disabled by default; admins can enable optional or required live camera capture during clock-in.
- **Staff Enrolment & Verification (`StaffFaceVerificationCard.tsx`, `StaffFaceModal.tsx`)**: Captures a live selfie with liveness prompts and stores compact verification metadata for admin audit without sending biometric data to external third-party clouds.

## 8. Tamper-Evident Cryptographic Hash Chain & Integrity Dashboard
- **SHA-256 Attendance Hash Chain (`AdminIntegrityDashboard.tsx`)**: Every completed attendance record is cryptographically linked to the previous record in the organisation (`prev_hash` -> `record_hash`).
- **One-Click Chain Verification**: Admins can verify that zero historical records have been secretly altered or tampered with.
- **Flag-Only Anomaly Policy**: Admins can flag or resolve suspicious attendance anomalies with mandatory audit notes while preserving record immutability.

## 9. Controlled Offline Provisional Attendance Capture & Admin Review
- **Provisional Offline Queue (`AdminOfflineReview.tsx`)**: When enabled by an organisation admin, staff can capture a cryptographically signed provisional clock-in/out when internet connectivity drops.
- **Admin Approval Workflow**: Synced offline events are held as **Provisional** until an administrator reviews the GPS distance, device signature, and time drift to either **Approve** or **Reject** them.

## 10. Leave Management Foundation (Staff Requests & Admin Approvals)
- **Leave Types & Entitlements (`AdminLeaveManagement.tsx`)**: Supports Annual, Sick, Compassionate, Maternity/Paternity, Study, and Unpaid leave with configurable annual allowances.
- **Staff Self-Service Leave Portal (`StaffLeave.tsx`)**: Staff can view their remaining leave balances, submit leave requests with dates and reasons, and track approval status.
- **Automatic Dashboard & Report Integration**: Approved leave automatically marks the staff member as **ON LEAVE** (instead of **ABSENT**) on the daily dashboard and in attendance reports.

## 11. Payroll Summary Exports & NDPA Data Portability
- **Payroll Export Engine (`AdminPayrollExports.tsx`)**:
  - Configurable standard shift hours, overtime multipliers, and lateness deduction rules.
  - Exports date-range payroll summaries in CSV or JSON showing scheduled days, days worked, present/late/absent/leave counts, regular hours, and overtime hours.

## 12. Daily, Weekly & Monthly Analytics (Excel `.xlsx` & PDF Exports)
- **Multi-Period Reporting (`AdminReports.tsx`)**:
  - Switch seamlessly between **Daily**, **Weekly (Mon–Sun)**, and **Monthly** attendance reports.
  - Per-staff breakdown of Present, Late, Absent, On Leave, Punctuality Rate (%), and Total Hours.
- **Formatted Document Downloads**:
  - **Excel (`.xlsx`)**: Multi-column formatted spreadsheet for HR and finance.
  - **PDF (`.pdf`)**: Board-ready printable executive attendance report.

## 13. Staff Account Lifecycle, QR Badges & Bulk Staff Deletion
- **Full Staff Directory (`StaffManagement.tsx`)**: Create, edit, search, deactivate/reactivate, or delete staff accounts with custom working days, shift start times, and grace periods.
- **Per-Staff & Bulk Printable QR Cards (`StaffQRModal.tsx`, `PrintAllStaffQRsModal.tsx`, `MyQRCodeCard.tsx`)**:
  - Generates high-resolution QR badges that pre-fill the staff member's organisation and email on scan (never exposing passwords or tokens).
- **Bulk Staff Deletion (Superadmin & Org Admin)**:
  - Quick-select buttons (*Select All Staff*, *Select Deactivated*, *Zero Attendance*, *Select All*, *Clear*) and multi-select checkboxes.
  - **Force Delete Mode**: Permanently removes selected staff along with their attendance/leave records and automatically rebuilds the organisation's cryptographic integrity hash chain.

## 14. Disaster Recovery Backups, Health Telemetry & PWA Installability
- **One-Click JSON Database Backup**: Organisation admins can download a complete tenant-scoped backup snapshot (rate-limited to 1 req/min).
- **Installable PWA**: Works as an installable home-screen web app on Android, iOS, and desktop with neutral SAA icons and offline banner indicators.

---

# PART II — FUTURE ROADMAP: FEATURES THAT WILL MAKE SAA IRRESISTIBLY INDISPENSABLE (YET TO BE ADDED)

To elevate SAA from a high-integrity attendance tracker into an **indispensable daily workforce operating system**, the following capabilities are recommended for upcoming builds:

## Roadmap 1. Instant WhatsApp, Push & Email Alerts (Zero-Effort Monitoring)
Right now, an administrator must open the dashboard to see who is late or absent.
- **Morning Roll-Call Digest**: Automatic 9:00 AM summary sent to leadership via WhatsApp/Email (*"14 Present, 2 Late, 1 Absent, 1 On Leave"*).
- **Staff Shift Reminders**: Automatic push/WhatsApp notification 15 minutes before shift start and a reminder if a staff member is still clocked in 2 hours past closing time.
- **Leave & Offline Queue Alerts**: Instant notification to admins when a staff member requests leave or submits an offline clock-in, and to staff when their request is approved or declined.

## Roadmap 2. Late-Arrival & Missed Clock-Out Regularisation ("Exception Appeals")
In real operations, traffic happens, phones die, or staff forget to clock out before leaving. Currently, attendance records have no self-service way for staff to explain an anomaly.
- **"Submit Late Reason"**: When a staff member clocks in after their grace period, prompt them for a 1-line reason (e.g., *Third Mainland Bridge traffic*, *Official errand*).
- **"Forgot to Clock Out" Adjustment Request**: Allows a staff member to request a clock-out correction the next morning, which an Admin can approve or reject while keeping the original cryptographic record intact in the audit trail.

## Roadmap 3. Multi-Campus / Multi-Site & "Official Errand" Check-Ins
Currently, each organisation operates a single primary GPS coordinate and radius.
- **Multiple Approved Locations per Organisation**: Allow an organisation with multiple branches/campuses to let staff clock in at *any* approved branch—or restrict specific staff to specific branches.
- **Off-Site / Field Assignment Mode**: Allow staff on official errands, hospital visits, or external events to clock in with **"Field Duty"** mode (captures their live GPS coordinates + a photo/note for admin approval instead of blocking them at the geofence).

## Roadmap 4. Dynamic Shift Rostering, Per-Day Timings & Public Holiday Calendar
Currently, a staff member has one fixed `start_time` (e.g., `08:00`) across all their selected working days.
- **Per-Day Start & End Times**: Support different schedules on different days of the week (e.g., 8:00 AM on Monday–Friday, 6:30 AM on Sunday, or half-day Saturday).
- **Rotating Shifts & Duty Rosters**: Support morning/afternoon/night shifts for security, facility, media, or hospitality teams.
- **Public Holidays & Organisation Event Calendar**: Automatically mark national public holidays or organisation-wide retreats so staff are not falsely marked **ABSENT** on non-working holidays.

## Roadmap 5. Shared Front-Desk Kiosk Mode (Fallback for Dead Batteries / Non-Smartphone Staff)
Not every worker (e.g., cleaners, security, drivers, or someone whose phone battery died) always has a working smartphone with mobile data.
- **Dedicated Wall-Tablet Kiosk Mode**: A locked reception tablet view where staff can walk up, scan their printed **SAA QR ID card** + snap a quick **live face photo**, and clock in/out in 3 seconds without needing their personal phone.

## Roadmap 6. Clock-Out Daily Work Log / Handover Note
Checking *when* someone was on premises is only half the story; leaders also want to know *what was accomplished*.
- **Optional/Required Clock-Out Summary**: When tapping **Clock Out**, staff can jot down 1–3 bullet points of what they completed that day or flag blockers for tomorrow.
- **Weekly Activity & Hours Combined Report**: Gives leadership a single view of both attendance hours and daily deliverables.

## Roadmap 7. Automated Net Payroll & Payslip Generator (Financial Integration)
Currently, SAA exports raw attendance/late/overtime CSV & JSON for external payroll software.
- **Configurable Salary & Deduction Rules**: Optional base pay + automatic lateness/unexcused absence deduction rules or overtime bonuses.
- **One-Click PDF Payslips**: Generate downloadable monthly payslips directly in the Staff Portal showing days worked, approved leave, deductions, and net payout.

## Roadmap 8. Departments, Line Managers & Delegated Approvals
Currently, there are only two roles inside an organisation: `admin` and `staff`.
- **Department Grouping**: Group staff into departments (*Admin, Media, Security, Facilities, Finance, Choir/Music*) with department-level attendance filters.
- **Department Heads (Supervisor Role)**: Allow unit heads to view attendance and approve leave for *only their department* without giving them full organisation admin access.

## Roadmap 9. Punctuality Streaks, Reliability Score & Staff Recognition
Make the app rewarding for staff rather than purely punitive.
- **Personal Punctuality Streak**: Show staff their on-time streak in the Staff Portal (*"18 consecutive on-time shifts!"*).
- **Monthly Most Punctual Staff Spotlight**: Automatically highlight top-performing staff on the Admin Dashboard at the end of each month for recognition or bonuses.

---

## Recommended Top 3 Priorities to Build Next
1. **Per-Day Schedule & Public Holiday Calendar** — Ensures Sunday/weekend service timings and national public holidays are handled accurately.
2. **Late-Arrival Reason & Missed Clock-Out Request Workflow** — Eliminates manual back-and-forth WhatsApp excuses while preserving audit integrity.
3. **Multi-Site / Field-Errand Check-In Mode** — Supports multi-branch operations and off-site official duties seamlessly.
