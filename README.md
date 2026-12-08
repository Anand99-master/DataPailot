<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:101B35,50:2563EB,100:06B6D4&height=210&section=header&text=DataPilot&fontSize=64&fontColor=FFFFFF&fontAlignY=37&desc=AI%20Data%20Analysis%20Workspace&descAlignY=62&descSize=20" width="100%" alt="DataPilot — AI Data Analysis Workspace" />

<img src="https://readme-typing-svg.demolab.com?font=JetBrains+Mono&size=20&duration=2800&pause=900&color=4F8CFF&center=true&vCenter=true&width=760&lines=Connect+%E2%80%A2+Clean+%E2%80%A2+Query+%E2%80%A2+Visualize;Your+Data.+One+Workspace.;SQL+%2B+AI+%2B+Business+Intelligence" alt="DataPilot animated tagline" />

**From raw data to actionable insights — in one workspace.**

[![Watch demo](https://img.shields.io/badge/WATCH_PRODUCT_DEMO-2563EB?style=for-the-badge&logo=googledrive&logoColor=white)](https://drive.google.com/file/d/1OOLWjOsNr7iq_F6B2myGEVl2RjXU0zLa/view)
[![Quick start](https://img.shields.io/badge/QUICK_START-0891B2?style=for-the-badge&logo=gnubash&logoColor=white)](#local-development)
[![Documentation](https://img.shields.io/badge/DOCUMENTATION-334155?style=for-the-badge&logo=readthedocs&logoColor=white)](PROJECT_DOCUMENTATION.md)

[![Version](https://img.shields.io/badge/version-1.0.0-2563EB)](CHANGELOG.md)
![Status](https://img.shields.io/badge/status-release_candidate-F59E0B)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
[![License](https://img.shields.io/badge/license-see_notice-lightgrey)](docs/LICENSE_NOTICE.md)

[Overview](#overview) · [Screenshots](#product-screenshots) · [Demo gallery](#demo-gallery) · [Features](#what-datapilot-can-do) · [Architecture](#architecture) · [Setup](#local-development) · [Testing](#testing--qa)

</div>

---

## Overview

**DataPilot** is a full-stack analytics workspace that unifies database exploration, SQL development, data preparation, visualization, dashboards and AI-assisted analysis.

<table>
<tr>
<td align="center" width="25%"><h2>5</h2><b>Database adapters</b><br/>PostgreSQL, MySQL, SQLite, SQL Server, Oracle</td>
<td align="center" width="25%"><h2>3</h2><b>Import formats</b><br/>CSV, Excel, JSON</td>
<td align="center" width="25%"><h2>6</h2><b>Visualization types</b><br/>Bar, line, pie, area, scatter, KPI</td>
<td align="center" width="25%"><h2>AI</h2><b>Gemini assistant</b><br/>Schema-aware SQL and insights</td>
</tr>
</table>

> [!NOTE]
> DataPilot is a portfolio release candidate. Production security, scalability and deployment validation are ongoing. Use synthetic or non-sensitive data for demonstrations.

### End-to-end analytics workflow

```mermaid
flowchart LR
  A["Import / Connect"] --> B["Profile"]
  B --> C["Clean / Transform"]
  C --> D["SQL / AI Analysis"]
  D --> E["Visualize"]
  E --> F["Dashboard / Report"]
  classDef primary fill:#1d4ed8,stroke:#60a5fa,color:#fff
  classDef accent fill:#0e7490,stroke:#22d3ee,color:#fff
  class A,D,F primary
  class B,C,E accent
```


## Product Screenshots

Actual DataPilot interface captures from October 2026. Click an image to inspect it at full size. These examples use development/demo workflows and may reflect earlier builds.

### AI-powered SQL workspace

[![AI-powered SQL workspace](docs/Screenshot%202026-10-14%20115507.png) ](docs/Screenshot%202026-10-14%20115507.png)

Natural-language sales and profit analysis with generated SQL and query results.

<details>
<summary><b>Data cleaning and transformation</b></summary>

Cleaning workspace, quality scores, transformation preview and export controls.

[![Data cleaning and transformation](docs/Screenshot%202026-10-06%20180326.png)](docs/Screenshot%202026-10-06%20180326.png)

</details>

<details>
<summary><b>Visual analytics</b></summary>

Chart configuration and KPI visualization.

[![Visual analytics](docs/Screenshot%202026-10-06%20180220.png)](docs/Screenshot%202026-10-06%20180220.png)

</details>

<details>
<summary><b>Database connectivity</b></summary>

Saved database connection profiles.

[![Database connectivity](docs/Screenshot%202026-10-06%20175658.png)](docs/Screenshot%202026-10-06%20175658.png)

</details>

<details>
<summary><b>Guided analysis toolkit</b></summary>

Visual query-building operations.

[![Guided analysis toolkit](docs/Screenshot%202026-10-06%20175800.png)](docs/Screenshot%202026-10-06%20175800.png)

</details>

<details>
<summary><b>Generated SQL preview</b></summary>

Month-over-month analytical query preview.

[![Generated SQL preview](docs/Screenshot%202026-10-06%20175912.png)](docs/Screenshot%202026-10-06%20175912.png)

</details>

<details>
<summary><b>Dashboard builder</b></summary>

Dashboard creation, templates and AI-assisted entry points.

[![Dashboard builder](docs/Screenshot%202026-10-06%20180229.png)](docs/Screenshot%202026-10-06%20180229.png)

</details>

<details>
<summary><b>SQL editor</b></summary>

SQL editor and tabular query results.

[![SQL editor](docs/Screenshot%202026-10-06%20175746.png)](docs/Screenshot%202026-10-06%20175746.png)

</details>

[Browse all uploaded screenshots](https://github.com/Anand99-master/DataPailot/tree/main/docs)

---

## Demo Gallery

<table>
<tr>
<td width="50%" valign="top">

### Full product demonstration
Explore the recorded end-to-end product walkthrough.

[![Watch](https://img.shields.io/badge/PLAY_FULL_DEMO-2563EB?style=for-the-badge&logo=googledrive&logoColor=white)](https://drive.google.com/file/d/1OOLWjOsNr7iq_F6B2myGEVl2RjXU0zLa/view)

</td>
<td width="50%" valign="top">

### Project explanation
Understand the purpose and workflow of DataPilot.

[![Watch](https://img.shields.io/badge/WATCH_EXPLANATION-2563EB?style=for-the-badge&logo=googledrive&logoColor=white)](https://drive.google.com/file/d/17Fb7ko34bfc-MWuBwRr4xK20mWCIfhHY/view)

</td>
</tr>
<tr>
<td valign="top">

### Data import
Explore the recorded data import demonstration.

[![Watch](https://img.shields.io/badge/VIEW_IMPORT_DEMO-0891B2?style=for-the-badge&logo=googledrive&logoColor=white)](https://drive.google.com/file/d/1MQxn1PN53rXEnVeMsc5ikrFUs7INkKyz/view)

</td>
<td valign="top">

### Multi-database connectivity
Explore the recorded database connection demonstration.

[![Watch](https://img.shields.io/badge/VIEW_DATABASE_DEMO-0891B2?style=for-the-badge&logo=googledrive&logoColor=white)](https://drive.google.com/file/d/1qXGSk7fuNtAlQEbVLoeS47psXwtWFwsu/view)

</td>
</tr>
</table>

[Read the project explanation document](https://docs.google.com/document/d/1g8qwtXssQB1r-7nK-wSdFGZXfz6Vv_Jb/edit) · [Technical documentation](PROJECT_DOCUMENTATION.md)

*Recordings may reflect an earlier version. Google Drive access may be required.*

---

## What DataPilot Can Do

| SQL Workspace | Data Preparation | AI & Business Intelligence |
|---|---|---|
| Multi-tab editor and autocomplete | CSV / Excel / JSON imports | Natural-language questions |
| Schema and relationship discovery | Profiling and quality checks | Schema-aware SQL generation |
| Query history and saved queries | Cleaning and transformations | Charts, dashboards and reports |
| Read-only query validation | Outlier detection | Collaboration and permissions |

**Expand each feature below for implementation details.**

<details>
<summary><b>SQL Workspace</b></summary>

- Multi-tab SQL editor
- Schema-aware table and column discovery
- SQL autocomplete and smart suggestions
- Saved queries and query library
- SQL templates and snippets
- Query history and formatting
- SQL explanation
- Query performance analysis with safe execution-plan inspection
- Read-only query enforcement

</details>

<details>
<summary><b>Database Connectivity</b></summary>

DataPilot uses a common database-adapter architecture so different database engines can be handled through a consistent application interface.

**Supported adapters:**

- PostgreSQL
- SQLite
- MySQL
- Microsoft SQL Server
- Oracle

The architecture separates database connectivity, normalized schema metadata, and SQL dialect-specific behavior.

</details>

<details>
<summary><b>Data Import & Unified Data Layer</b></summary>

Import common analytical file formats:

- CSV
- Excel (`.xlsx` / `.xls`)
- JSON

Imported data can be profiled and used within analysis, visualization, and dashboard workflows.

</details>

<details>
<summary><b>Data Quality & Cleaning</b></summary>

DataPilot includes tools for identifying and working with common data-quality problems:

- Missing values
- Duplicate records
- Type inconsistencies
- Invalid dates
- Numeric quality issues
- Text cleanup
- Case normalization
- Value mapping
- Data-type conversion
- Date transformations
- Outlier detection using IQR and Z-score methods
- Cleaning and transformation pipelines

</details>

<details>
<summary><b>Visualization & Dashboards</b></summary>

Turn analytical results into visual outputs including:

- Bar charts
- Line charts
- Pie charts
- Area charts
- Scatter plots
- KPI-style visualizations

Dashboards can combine multiple analytical widgets into a single workspace, with filtering and reporting capabilities where supported by the application.

</details>

<details>
<summary><b>AI Data Assistant</b></summary>

The application integrates Google Gemini through the server side for AI-assisted analytical workflows, including:

- Natural-language data questions
- Schema-aware SQL generation
- SQL explanation
- Data-cleaning recommendations

AI-generated SQL is handled within the application's schema and query-safety workflow rather than being executed directly from the client.

</details>

<details>
<summary><b>Authentication & Security</b></summary>

The application includes a server-side authentication lifecycle with:

- User registration and login
- Session-based authentication
- Secure password hashing
- Logout and session invalidation
- Forgot-password / reset-password workflow
- Email verification
- Verification and reset token hashing
- Token expiry and single-use handling
- Verification resend rate limiting
- Role-based access control (RBAC)
- Server-side authorization checks
- Read-only database protections
- Environment-based secret configuration
- Audit/activity capabilities

Sensitive credentials and tokens are not intended to be committed to the repository.

</details>

<details>
<summary><b>Workspaces & Collaboration</b></summary>

- Workspace management
- Project management
- Members and roles
- Permission controls
- Sharing workflows
- Reports and snapshots
- Notifications
- Activity/audit features

</details>

---

## Architecture

```mermaid
flowchart TD
    UI["React / TypeScript / Vite"] --> API["Node.js / Express API"]
    API --> AUTH["Sessions / RBAC / Workspaces"]
    API --> AI["Gemini AI Assistant"]
    API --> DATA["Import / Profiling / Cleaning"]
    API --> ADAPTER["Database Adapter Layer"]
    AI --> ADAPTER
    ADAPTER --> GUARD["SQL Dialect / Schema / Safety"]
    GUARD --> PG[(PostgreSQL)]
    GUARD --> MY[(MySQL)]
    GUARD --> SQ[(SQLite)]
    GUARD --> MS[(SQL Server)]
    GUARD --> ORA[(Oracle)]
    DATA --> UDL["Unified Data Layer"]
    classDef main fill:#1d4ed8,stroke:#60a5fa,color:#fff
    class UI,API main
```

### Key architectural ideas

- **Database adapter abstraction:** common interface for connection, metadata, queries, relationships, and database capabilities.
- **Dialect-aware SQL:** database-specific syntax is handled separately from generic analytical workflows.
- **Schema grounding:** table and column metadata is used to reduce SQL/schema mismatches.
- **Server-side safety:** database access and read-only enforcement are performed on the backend rather than trusting the browser.
- **Migration layer:** version-controlled database migrations support application persistence changes.
- **Session-based authentication:** identity and authorization decisions are enforced server-side.

---

## Technology Stack

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Express](https://img.shields.io/badge/Express-333333?style=flat-square&logo=express) ![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white) ![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white)

| Area | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| UI / Visualization | Recharts, Lucide React, Motion, `@xyflow/react` |
| Backend | Node.js, Express, TypeScript |
| Databases | PostgreSQL, SQLite, MySQL, SQL Server, Oracle |
| Database Drivers | `pg`, `sqlite` / `sqlite3`, `mysql2`, `mssql`, `oracledb` |
| AI | Google Gemini via `@google/genai` |
| Data / Files | XLSX, CSV, JSON |
| Authentication | Server-side sessions, PBKDF2 password hashing, verification/reset tokens |
| Email | Nodemailer-based email delivery abstraction |
| Testing | TypeScript/TSX-based application and regression test suites |
| Deployment | Docker, Docker Compose, GitHub Actions |

---

## Security Approach

DataPilot includes server-side security controls. These are design features, not a guarantee of production security; hardening and validation are ongoing.

Examples include:

- SQL safety validation and read-only execution controls
- Server-side authorization and RBAC
- Password hashing with per-user salts
- Hashed verification/reset tokens rather than storing raw tokens
- Token expiration and single-use invalidation
- Rate limiting for sensitive authentication operations
- Environment variables for secrets
- Production configuration requiring appropriate secrets and database settings

> **Security note:** Never commit `.env`, API keys, database passwords, session secrets, or other credentials to GitHub.

---

## Local Development

### Prerequisites

- Node.js `>=22.5.0`
- npm `>=10.0.0`
- A supported database if you want to test live database connectivity

### Setup

```bash
git clone https://github.com/Anand99-master/DataPailot.git
cd DataPailot
npm ci
```

Create your local environment file from the example configuration and add your own local values:

```bash
cp .env.example .env
```

Then start the application:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

### Useful commands

```bash
# Development
npm run dev

# Type check
npm run lint

# Full test suite
npm test

# All regression tests
npm run test:all

# Production build
npm run build

# Database migrations
npm run migrate:status
npm run migrate:up
npm run migrate:validate
```

> Configure external services and database credentials through `.env`. Do not copy secrets into source files or commit them.

---

## Docker

DataPilot includes a production-oriented Dockerfile and Docker Compose configuration.

```bash
docker compose up --build -d
```

Health endpoints:

```text
/api/health
/api/health/ready
```

See the deployment documentation for environment configuration and operational details.

---

## Testing & QA

The repository contains dedicated coverage for areas including:

- Database adapters and dialect behavior
- SQL safety
- Schema grounding
- Data lineage
- Dashboard and filter workflows
- Authentication and authorization
- Password reset and email verification
- Migration behavior
- Release-candidate checks
- TypeScript validation and production builds

Run the complete suite with:

```bash
npm test
```

For CI-style regression execution:

```bash
npm run test:all
```

GitHub Actions is configured to validate the application and Docker build workflow.

---

## Documentation

- [Project Documentation](PROJECT_DOCUMENTATION.md)
- [Getting Started](docs/GETTING_STARTED.md)
- [User Guide](docs/USER_GUIDE.md)
- [Production Deployment](docs/PRODUCTION_DEPLOYMENT.md)
- [Operations Runbook](docs/OPERATIONS_RUNBOOK.md)
- [Demo Workflow](docs/DEMO_WORKFLOW.md)
- [Release Checklist](docs/RELEASE_CHECKLIST.md)
- [Changelog](CHANGELOG.md)
- [License Notice](docs/LICENSE_NOTICE.md)

---

## Project Highlights

DataPilot brings together several areas of software engineering in one project:

**Full-stack development • Database systems • SQL • Data analysis • Data quality • Data transformation • AI integration • Authentication • RBAC • Security • Visualization • Dashboards • Testing • Docker • CI/CD**

The project is intended as a practical demonstration of building and integrating these components into a single application rather than as a collection of isolated examples.

---

## Future Scope

Potential future extensions include:

- Additional cloud data warehouse integrations
- More advanced AI-assisted analytical workflows
- Additional enterprise integrations
- Expanded collaboration capabilities
- Managed cloud deployment options

These are future directions and are not presented as current functionality.

---

## License

Commercial distribution and licensing terms are pending final review. See [docs/LICENSE_NOTICE.md](docs/LICENSE_NOTICE.md) for the current licensing notice.


<div align="center">

**Built by [Anand Sharma](https://github.com/Anand99-master)** · [Back to top](#overview)

</div>
