# NSUK Academic Result & Certificate Portal
## Nasarawa State University, Keffi (`NSUK`) — Blockchain-Backed Academic Certificate & Verification System

**Institution:** **Nasarawa State University, Keffi (NSUK)** (*“Knowledge for Development”*)  
**Local Server URL:** **`http://localhost:3000`**  
**Stack:** Node.js • Express • SQLite (WAL) • SHA-256 Binary Merkle Ledger • ECDSA (`secp256k1`) • PDFKit • QRCode  
**UI Design Pattern:** Modeled after the official NSUK Portal (**`https://ug.nsuk.edu.ng/`**)

---

## 1. Key Portal Features

1. **Authentic `ug.nsuk.edu.ng` Split-Screen Login & `#016b4b` Sidebar Portal:**
   - Dedicated **Student** and **Staff / Registrar** login tabs with clean university branding, official NSUK Coat of Arms, and strict portal role separation.
2. **Strict Student Privacy & Clean Printable Result:**
   - Every student sees **only their own personal dashboard, profile, and academic result** — students cannot see other students' records, registry lists, or verification tools.
   - Student dashboards and results display **zero cryptographic hashes or technical proof strings** — showing **only** the official NSUK Statement of Result / Degree Certificate, the student's **uploaded passport photograph**, official signatures, Senate Seal, and **Verification QR Code**.
   - Students download/save their result exclusively via the **Print / Download Result** view (`@media print` A4 Landscape layout) — no JSON export.
3. **Student Profile & Passport Photograph Upload:**
   - Students can update their contact information, change their password, and upload a **Passport Photograph** (`JPG`, `PNG`, `WebP`) which immediately appears on their Sidebar, Dashboard, on-screen Result, and printed/official PDF result.
4. **Registrar Administration & Staff Role Management:**
   - Only the **University Registrar** (`NSUK/STAFF/REG01`) can manage university staff in **Staff & Role Settings**:
     - Add new staff accounts (`Staff ID`, `Full Name`, `Email`, `Department`, `Password`)
     - Assign or change staff roles (`University Registrar`, `Result Admin / Exams Officer`, `Academic Secretary / Verification Officer`)
     - Suspend or reactivate staff portal access in real time
   - Authorized staff can issue single or batch `.csv` results (which automatically provision personal Student Portal logins), verify certificates by Reference ID/QR or PDF upload, process Senate revocations, and audit the immutable ledger.

---

## 2. Running Locally (`http://localhost:3000`)

```bash
cd CertiChain
npm install
npm start
```

Open **`http://localhost:3000`** in your browser.

---

## 3. Portal Login Credentials

| Portal Tab | Role | ID Number | Official Email | Password |
| :--- | :--- | :--- | :--- | :--- |
| **Student** | Student — **Amina Qasim Aruwa** | `FT22ACMP0818` | `amina.aruwa@student.nsuk.edu.ng` | `Student@2026` |
| **Student** | Student — **Aliyu Abdullahi Ibrahim** | `FT22ACYB0089` | `aliyu.ibrahim@student.nsuk.edu.ng` | `Student@2026` |
| **Staff / Registrar** | **University Registrar** (Full Admin & Staff Roles) | `NSUK/STAFF/REG01` | `registrar@nsuk.edu.ng` | `Registrar@2026` |
| **Staff / Registrar** | **Result Admin** (Exams & Records) | `NSUK/STAFF/ADM02` | `resultadmin@nsuk.edu.ng` | `Staff@2026` |
| **Staff / Registrar** | **Academic Secretary** (Verification & Audit) | `NSUK/STAFF/SEC03` | `academicsec@nsuk.edu.ng` | `Staff@2026` |

---

## 4. Automated Test Suite

```bash
npm test
```
Runs all unit and full-stack integration tests covering strict student isolation, zero cryptographic leakage on student endpoints/PDFs, student passport photo upload & result embedding, Registrar staff creation/role assignment/suspension, CSV batch issuance, PDF tamper detection, and ledger integrity auditing.
