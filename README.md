# Maintenance & Breakdown Management System

A responsive web application (Desktop & Mobile, Arabic RTL / English LTR, Light & Dark themes) that replaces spreadsheet-based equipment breakdown logging and maintenance KPI analysis.

## Features

- **Fast Breakdown Entry:** Instant client-side duration, classification, and normalized key preview (zero lag), description autocomplete from past faults, Quick Add modals for machines/technicians, cross-day & cross-month attribution, and *Save & Add Another*.
- **Analysis & Visualization:** Up-to-Date (UTD), Monthly, and Trends views across 6 grouping levels (Overall, Plant, Department, Machine Type, Machine, Technician) with MTTR, MTBF, Major/Minor, and Production Effect metrics. Comfortable Summary view (zero horizontal scroll) + toggle to Full 16 columns, plus one-click Excel export.
- **Duplicated Breakdowns:** Groups recurring faults using whitespace & Arabic text normalization, with editable *Root Cause & Action Plan* notes.
- **Data Management:** Soft-delete / deactivation for Machines, Technicians, Reference Lists, and Breakdowns (full history preserved), plus monthly Days Off management that dynamically recalculates availability and MTBF.
- **Excel Import:** Built-in `.xlsx` importer with dry-run preview in **Settings → Excel Import** (no company data is bundled in this repository).
- **Offline / LAN Friendly:** Self-hosted `IBM Plex Sans Arabic` font and embedded SQLite database (`node:sqlite`, Node 24+).

## Requirements

- **Node.js 24+** (uses native `node:sqlite`)

## Quick Start

```bash
# 1. Install dependencies
npm install
npm install --prefix server
npm install --prefix client

# 2. (Optional) Seed synthetic demo data (no real company data)
npm run seed:demo --prefix server

# 3. Run in development (API on :3001, Web on :5173)
npm run dev
```

To build and run in production (single server on port `3001` serving both API and UI):

```bash
npm run build
npm start
```

## Run Tests

```bash
npm run test:api
```
