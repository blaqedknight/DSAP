# Church Staff Attendance App (CSAA) — Functional Features & System Specification

**Organization**: The Fort Church, Abuja, Nigeria  
**Application Name**: Church Staff Attendance App (CSAA)  
**Current Production Build**: `r1.8-2026-09-24`  
**Timezone**: West Africa Time (WAT / `Africa/Lagos`, UTC+1)  
**Compliance Standard**: Nigeria Data Protection Act (NDPA 2023)  
**Primary Database**: External Relational PostgreSQL (`CSAA_DATABASE_URL`)  
**Offline Architecture**: Progressive Web App (PWA) with Versioned Service Worker (`csaa-r1.8-v1`)  

---

## Table of Contents

1. [Executive Overview & Purpose](#1-executive-overview--purpose)
2. [Authentication, Access Control & Security Safeguards](#2-authentication-access-control--security-safeguards)
3. [NDPA 2023 Privacy & Data Protection Compliance](#3-ndpa-2023-privacy--data-protection-compliance)
4. [Staff Self-Service Attendance Portal](#4-staff-self-service-attendance-portal)
5. [GPS Geofencing & Location Self-Test Diagnostic Engine](#5-gps-geofencing--location-self-test-diagnostic-engine)
6. [Per-Staff QR Codes with Email-Only Pre-Fill (r1.8)](#6-per-staff-qr-codes-with-email-only-pre-fill-r18)
7. [Administrator Command Dashboard & Live Roster](#7-administrator-command-dashboard--live-roster)
8. [Staff Account Lifecycle & Directory Management](#8-staff-account-lifecycle--directory-management)
9. [Church Campus & Geofence Site Configuration](#9-church-campus--geofence-site-configuration)
10. [Attendance Analytics, Reporting & Data Export](#10-attendance-analytics-reporting--data-export)
11. [Disaster Recovery, Health Telemetry & System Backups](#11-disaster-recovery-health-telemetry--system-backups)
12. [Progressive Web App (PWA) & Offline Resiliency](#12-progressive-web-app-pwa--offline-resiliency)
13. [Role & Permissions Matrix](#13-role--permissions-matrix)

---

## 1. Executive Overview & Purpose

The **Church Staff Attendance App (CSAA)** is a dedicated, production-grade attendance verification and workforce management platform built specifically for **The Fort Church, Abuja, Nigeria**. 

Designed to operate seamlessly on mobile smartphones, tablets, and desktop workstations, CSAA provides high-integrity attendance records by verifying the physical presence of church staff on authorized church grounds using high-precision GPS geofencing, while strictly upholding staff privacy and statutory data rights under the Nigeria Data Protection Act 2023 (NDPA).

### Key Architectural Tenets
- **High-Integrity Verification**: Attendance clock-in and clock-out require mathematical geofence clearance against church campus coordinates using the Vincenty/Haversine geodesy algorithm.
- **Privacy by Design**: Geolocation data is queried ephemeral-only at the instant of clocking to confirm physical campus presence; background tracking, continuous GPS surveillance, and third-party analytics are strictly prohibited.
- **Fail-Loud Storage**: All data lives in a managed external PostgreSQL instance. If external storage is unreachable, the system fails cleanly with an explicit HTTP 503 instead of creating silent, divergent local data.
- **Liturgical Aesthetic**: Interfaces follow The Fort Church’s dignified visual standard: Deep Forest Green (`#0b1d16`), liturgical Fort Gold (`#d4af37`), muted Mint typography, and crisp border geometry.

---

## 2. Authentication, Access Control & Security Safeguards

### 2.1 Role-Based Access Control (RBAC)
The application enforces strict separation of privileges into two authenticated tiers:
1. **Church Staff (`staff`)**: Access to their personal mobile attendance portal, live clock-in/out controls, GPS location self-test diagnostics, personal attendance history, personal attendance QR badge, password management, and NDPA consent settings.
2. **Church Administrator (`admin`)**: Comprehensive oversight including the real-time attendance dashboard, live campus roster, staff account provisioning, campus geofence configuration, historical attendance reports, CSV/Excel exports, system backup downloads, and per-staff or bulk QR printing.

### 2.2 Secure Credential Management
- **Bcrypt Password Hashing**: All passwords are encrypted server-side with `bcrypt` using 10 salt rounds prior to storage. Plaintext passwords are never written to disk or logs.
- **Session Tokens**: Authenticated sessions issue cryptographically random 256-bit hexadecimal bearer tokens with a rolling 30-day validity window.
- **Mandatory First-Time Password Reset**: Administrators can provision accounts with temporary passwords and flag `must_change_password = 1`. Upon initial authentication, the user is intercepted and required to establish a private, strong password before accessing system tools.

### 2.3 Anti-Abuse, Rate Limiting & Account Lockout
- **Login Rate Limiting**: The `/api/auth/login` endpoint enforces a strict sliding-window rate limit of 10 requests per minute per IP address to thwart dictionary and brute-force attacks.
- **Consecutive Failure Lockout**: Accounts are automatically locked after 5 consecutive incorrect password submissions.
- **General API Limiter**: All operational API routes enforce a quota of 120 requests per minute per IP address, returning standard HTTP `429 Too Many Requests` along with RFC `Retry-After` headers.
- **Admin Backup Rate Limiter**: Raw database backup downloads are restricted to 1 request per minute per administrator to prevent server resource exhaustion.

### 2.4 Clean Public Surface
The unauthenticated public login screen presents a pristine interface displaying church branding ("THE FORT CHURCH, ABUJA - NIGERIA"). Internal technical telemetry, build version tags, health status badges, and internal privacy links are entirely suppressed until an authenticated administrative session is established.

---

## 3. NDPA 2023 Privacy & Data Protection Compliance

CSAA is engineered in direct accordance with the **Nigeria Data Protection Act (NDPA 2023)**, establishing transparent, lawful processing of staff personal data and physical coordinates.

### 3.1 Mandatory Onboarding Consent Gate
- Upon first login, users must review and explicitly accept the statutory NDPA consent notice before any location data is requested or attendance functions become accessible.
- The system writes an immutable `consent_at` ISO timestamp to the staff member's record in PostgreSQL upon acceptance.

### 3.2 Ephemeral Location Processing
- GPS coordinates are processed exclusively at the exact second the staff member clicks "Clock In" or "Clock Out".
- Once the mathematical geofence distance calculation is verified, coordinates are discarded from device memory. No historical location tracks, breadcrumbs, or travel routes are ever created, retained, or monitored.

### 3.3 Persistent Privacy Policy Access
Staff members and administrators can inspect the comprehensive NDPA Data Privacy Policy at any time via:
- Staff Portal Privacy button (`#btn-view-privacy-notice`)
- Admin Dashboard Privacy link (`#btn-admin-dashboard-privacy-notice`)
- Global application footer post-authentication

### 3.4 Statutory Right to Withdraw Consent
The privacy framework clearly informs staff of their legal right to revoke data consent at any time through church administration, noting that revocation gracefully transitions attendance recording to administrative manual logging.

---

## 4. Staff Self-Service Attendance Portal

The Staff Portal (`StaffPortal.tsx`) serves as the primary mobile-first workspace for church ministers, pastoral assistants, technical crew, and church administrative staff.

### 4.1 Geofenced Clock-In Flow
1. Staff member taps the prominent **"Clock In"** button on their mobile device.
2. The browser requests high-accuracy GPS coordinates via the HTML5 Geolocation API.
3. Coordinates are transmitted via secure HTTPS to the backend along with device accuracy metrics.
4. The server validates that:
   - The device location falls within the campus geofence perimeter (e.g. 150-meter radius of The Fort Church Abuja campus).
   - GPS horizontal accuracy is reliable (rejecting accuracy radius > 150m to prevent coordinate spoofing or cellular tower drift).
   - No active clock-in session currently exists for the user on the current day.
5. Punctuality is automatically assessed against church scheduling rules (e.g., arrival by 08:30 AM is tagged **"On Time"**; arrival after cut-off is tagged **"Late"**).
6. Staff can optionally attach a shift note (e.g. "Early Sunday Setup", "Youth Ministry Rehearsal").
7. A live session timer activates immediately upon successful clock-in.

### 4.2 Geofenced Clock-Out Flow
1. Staff member taps **"Clock Out"** at the conclusion of their ministry shift.
2. The server verifies departure coordinates, writes the exit timestamp, and computes the exact shift duration in hours and minutes.
3. The attendance session transitions to **"Completed"** status, immediately visible on the administrative dashboard.

### 4.3 My Attendance History Log
- Provides staff members with an immutable historical ledger of their attendance.
- Displays date, campus site name, exact arrival time, departure time, total hours worked, and color-coded punctuality badges (**"On Time"**, **"Late"**, **"Completed"**).

---

## 5. GPS Geofencing & Location Self-Test Diagnostic Engine

To eliminate friction and assist staff members with device permission issues or low GPS signal quality, CSAA includes a built-in diagnostic tool (`LocationSelfTest.tsx`).

### 5.1 Interactive Diagnostic Capabilities
- **Real-Time Coordinates**: Displays currently detected latitude and longitude to 5 decimal places.
- **Hardware Accuracy Meter**: Reports GPS accuracy in meters (e.g., `Accuracy: ±8.4m`). Visual indicators highlight whether accuracy meets the strict geofence threshold.
- **Distance to Altar / Campus**: Real-time geodesic calculation displaying exact distance to the church campus center in meters (e.g., `Distance: 34.2m from campus center`).
- **Clearance Status Badge**:
  - `Within Perimeter (Clear to Clock In)`: Displayed in vibrant emerald green when inside the authorized zone.
  - `Outside Perimeter`: Displayed in amber/rose with distance remaining to reach the boundary.
- **Permission Guidance**: Step-by-step troubleshooting instructions for iOS Safari and Android Chrome if location access is blocked or set to "approximate".

---

## 6. Per-Staff QR Codes with Email-Only Pre-Fill (r1.8)

CSAA Round r1.8 introduced a secure, paper-compatible QR code system that simplifies mobile sign-in while maintaining strict security boundaries.

### 6.1 Architecture & Encoding Standard
- **Canonical QR URL**: `https://csaaonline.ai.studio/?email=<user_email>`
- **Email-Only Payload**: The QR code encodes strictly the application URL with the staff member's pre-registered email address.
- **Zero Credential Exposure**: No passwords, bearer tokens, or secrets are ever encoded into QR codes or query strings.
- **100% Client-Side Generation**: QR images are generated in-memory using an optimized QR matrix generator without external network calls, ensuring offline operability and total privacy.

### 6.2 Browser Pre-Fill & Autofocus Behavior
When a staff member scans their QR code using their smartphone camera or a barcode scanner:
1. The phone browser opens the login page with `?email=<user_email>`.
2. The client validates the query parameter against RFC-compliant email formatting rules (`isValidEmailPattern`).
3. If valid, the email input is populated automatically.
4. DOM focus immediately shifts to the password input field (`#login-password`).
5. **Security Non-Negotiable**: Form auto-submission is strictly disabled. The user must physically input their private password and pass full authentication gates.
6. **Graceful Degradation**: If the parameter is absent, blank, or malformed, it is silently ignored without console errors or UI disruption.

### 6.3 "My QR Code" Staff Card (`MyQRCodeCard.tsx`)
Located on the Staff Portal home screen, this card allows each staff member to:
- Inspect their personal QR code badge anytime.
- View their registered full name and plain-text email address underneath the QR code.
- **Copy Link**: Copies their personalized pre-fill URL to the clipboard.
- **Download Image**: Generates a high-resolution PNG image suitable for smartphone lock screens, photo galleries, or Apple/Google wallet passes.
- **Print Card**: Generates a clean, individual print-ready card for desk stickers or lanyard ID inserts.

### 6.4 Admin Individual & Bulk QR Printing
- **Individual Modal (`StaffQRModal.tsx`)**: Administrators can click the **"QR"** action on any staff card to preview, download, copy link, or print a single badge.
- **Bulk "Print All QRs" Sheet (`PrintAllStaffQRsModal.tsx`)**: Generates an A4-optimized paper grid containing QR cards for all active staff members (`is_active === 1`). Inactive accounts are excluded automatically.

---

## 7. Administrator Command Dashboard & Live Roster

The Admin Dashboard (`AdminDashboard.tsx` & `AdminAttendance.tsx`) provides church leadership with real-time operational awareness of ministry staffing.

### 7.1 Executive Metrics Bar
At a glance, church executives monitor:
- **Present Today**: Total staff members currently clocked in or completed shifts.
- **Late Arrivals**: Count of staff arriving after scheduled cut-off.
- **Absent / Pending**: Expected staff members who have not clocked in.
- **Currently on Duty**: Live count of personnel active on church grounds right now.
- **Punctuality Score**: Computed percentage of on-time arrivals for the active day.

### 7.2 Real-Time Attendance Roster
- Real-time tabular monitoring of arrivals and departures.
- Live active duty pulse badge for currently clocked-in personnel.
- Displays exact arrival timestamp, departure timestamp, total shift duration, site location, and staff notes.
- Quick filtering by campus site, date, or staff name search.

---

## 8. Staff Account Lifecycle & Directory Management

The Staff Management tab (`StaffManagement.tsx`) gives administrators full control over church personnel accounts.

### 8.1 Staff Provisioning & Editing
- **Add New Staff Member**: Create accounts by specifying Full Name, Official Email, System Role (`staff` or `admin`), Initial Temporary Password, and Assigned Church Campus.
- **Edit Staff Details**: Modify names, emails, roles, or campus assignments with instant database synchronization.

### 8.2 Account Status & Retention
- **Deactivate / Reactivate Toggle**: Administrators can deactivate staff accounts (e.g. upon ministry rotation or leave).
  - Deactivated accounts are blocked from logging in.
  - Deactivation strictly preserves all historic attendance records and audit logs.
  - Deactivated accounts can be reactivated at any time with a single click.
- **Password Reset**: Generates a secure temporary password and flags `must_change_password = 1` to enforce self-service password creation on next login.

---

## 9. Church Campus & Geofence Site Configuration

The Church Location tab (`ChurchLocation.tsx`) manages physical facilities and geofence parameters.

### 9.1 Multi-Site Geofence Management
- **Campus Definition**: Supports multiple church properties (e.g., The Fort Church Main Auditorium Abuja, Children's Ministry Facility, Annex Center).
- **Coordinate Setup**: Precise decimal latitude and longitude configuration.
- **Geofence Radius Adjustment**: Configurable radius in meters (typically 50m to 300m) tailored to church campus boundaries.
- **Active Toggle**: Enable or disable campus locations dynamically for special conferences or retreats.

---

## 10. Attendance Analytics, Reporting & Data Export

The Reports engine (`AdminReports.tsx`) converts raw attendance data into actionable administrative intelligence.

### 10.1 Reporting Periods & Aggregations
- **Daily Reports**: Detailed breakdown of a specific date's attendance.
- **Weekly Summaries**: Aggregates Monday-to-Sunday attendance performance.
- **Monthly Audits**: Comprehensive 30-day ministry attendance reviews.
- **KPI Metrics**: Total ministry hours served, average arrival time, late frequency, and individual attendance percentages.

### 10.2 Spreadsheet & Document Exports
- **Excel Spreadsheet (`.xlsx`) Export**: One-click download of fully formatted attendance logs, formatted for payroll, volunteer audits, and pastoral records.
- **PDF Report Summary**: Structured document format for executive board presentations and leadership meetings.
- **CSV Data Pipeline**: Universal comma-separated export for third-party church management software (ChMS) integration.

---

## 11. Disaster Recovery, Health Telemetry & System Backups

### 11.1 Disaster Recovery Snapshot (`/api/admin/backup`)
Administrators can trigger a full relational JSON backup containing:
- Full church site configurations (`sites`)
- Complete user profiles, credential hashes, and NDPA consent timestamps (`users`)
- Complete chronological attendance logs (`attendance`)
- Standardized ISO metadata and build round attribution (`r1.8-2026-09-24`)

### 11.2 Public Health Telemetry (`GET /api/health`)
A lightweight, unauthenticated endpoint that returns system telemetry:
```json
{
  "app": "CSAA",
  "round": "r1.8-2026-09-24",
  "build": "r1.8-2026-09-24",
  "timestamp": "2026-09-24T06:00:35.720Z",
  "db": "ok",
  "storage_mode": "external-db"
}
```
If the external PostgreSQL database is unreachable, it immediately responds with HTTP 503 `STORAGE_NOT_CONFIGURED`, guaranteeing transparency and zero silent data loss.

---

## 12. Progressive Web App (PWA) & Offline Resiliency

### 12.1 Service Worker & Cache Integrity
- Registered Service Worker (`/sw.js`) utilizing versioned cache identifier `csaa-r1.8-v1`.
- Precaches HTML entry shell, production CSS stylesheets, JavaScript chunks, manifest, and icons.
- Ensures the application launches instantaneously even in areas with weak cellular reception around the church premises.

### 12.2 Home Screen Installation (PWA)
- Fully configured Web App Manifest (`/manifest.webmanifest`) supporting standalone app launch on iOS Safari and Android Chrome.
- Custom theme color matching Fort Church Forest Green (`#0b1d16`).
- Binary-verified icon assets across standard resolutions (192x192, 512x512, maskable 512x512, Apple Touch Icon, and Favicon).

### 12.3 Offline Connectivity Detection
- Real-time network detection monitoring browser `navigator.onLine`.
- Prominent non-intrusive amber notification bar alerting users if connectivity drops, with automatic re-sync when connection is restored.

---

## 13. Role & Permissions Matrix

| Feature / Capability | Church Staff (`staff`) | Church Administrator (`admin`) |
| :--- | :---: | :---: |
| Authenticate with Email & Password | Yes | Yes |
| Pre-fill Email via Personal QR Code | Yes | Yes |
| Accept / Inspect NDPA Privacy Policy | Yes | Yes |
| GPS Geofenced Clock-In & Clock-Out | Yes | Yes |
| Run Location Self-Test Diagnostic | Yes | Yes |
| View Personal "My QR Code" Card | Yes | Yes |
| Download / Print Personal QR Code | Yes | Yes |
| View Personal Historical Attendance | Yes | Yes |
| Update Personal Password | Yes | Yes |
| View Real-Time Executive Metrics Bar | No | Yes |
| View Live Campus Attendance Roster | No | Yes |
| Filter Attendance by Campus Site / Date | No | Yes |
| Provision & Edit Staff Accounts | No | Yes |
| Deactivate / Reactivate Staff Accounts | No | Yes |
| Reset Staff Member Passwords | No | Yes |
| View & Print Any Staff Member's QR | No | Yes |
| Bulk Print All Active Staff QRs Sheet | No | Yes |
| Configure Campus Geofence Coordinates | No | Yes |
| Generate Daily / Weekly / Monthly Reports | No | Yes |
| Export Attendance to Excel / PDF / CSV | No | Yes |
| Download Full PostgreSQL Database Backup | No | Yes |
| Inspect Server Health & Diagnostics | No | Yes |

---

*Document compiled and verified for Church Staff Attendance App (CSAA) • The Fort Church, Abuja, Nigeria.*
