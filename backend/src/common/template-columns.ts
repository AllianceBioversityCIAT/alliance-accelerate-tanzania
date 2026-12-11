/**
 * T-2 — Single source of truth for the Excel import template (FR-1, NFR-8).
 *
 * An ordered, declarative description of every column in the import Data sheet.
 * Both the dev-time generator script (T-3, `scripts/generate-import-template.ts`)
 * and the runtime parser (T-5, `actor-import.service.ts`) consume THIS module —
 * so the workbook headers, the "allowed values" listed on the Instructions
 * sheet, and the values validation actually enforces can never drift (NFR-8,
 * design.md §4 + §8 DR-3).
 *
 * Allowed-value lists are built FROM the canonical constants the DTO/normalizer
 * already use (`TRADER_TYPES` from `common/normalize.ts`, `AFRICAN_COUNTRIES`
 * from `common/geo/countries.ts`, the Actor `sex` shape, `ConsentStatus` from
 * Prisma) rather than re-typed here
 * — one edit site per DD-5. Crops are three YES/NO columns (DR-3): dropdown-
 * friendly for field staff, zero spelling risk.
 *
 * This module is DB- and Nest-independent (pure data), matching `normalize.ts`.
 */

import { ConsentStatus } from '@prisma/client';
import { LATITUDE_RANGE, LONGITUDE_RANGE, TRADER_TYPES } from './normalize';
import { INTAKE_REQUIRED_FIELDS } from './intake-contract';
import { ADMIN_ASSERTABLE_CONSENT_METHODS } from './consent-methods';
import { AFRICAN_COUNTRIES } from './geo/countries';

/** Bump on ANY column change (order, headers, allowed values). Stamped on the
 * Instructions sheet and used for best-effort stale-template detection.
 *
 * T-6 — bumped v1 → v2: four columns added (Registration Source, Consent
 * Method, Consent Obtained At, Consent Reference), FR-1/FR-2/FR-5.
 *
 * T-4 (public-profile-disclosure) — bumped v2 → v3: two columns appended
 * (Contact Person, Other Crops), FR-4/FR-5.
 *
 * T-4 (consent-intake/intake-required-fields) — bumped v3 → v4: Trader ID,
 * GPS Altitude, GPS Accuracy and Registration Source columns are dropped (the
 * system now assigns Trader ID and imports are always TEAM_MANAGED, design.md
 * §4.5/§4.6); Contact Person, Capacity, Phone and Email become required,
 * matching the intake contract every path now shares (FR-1, FR-5).
 *
 * v4 → v5: optional "Additional Actor Types" column inserted after Trader
 * Type (";"-separated). v4 files are rejected as out of date.
 *
 * v5 → v6: required "Country" column (dropdown) inserted before Region; the
 * Region dropdown now lists only the regions of that row's country.
 *
 * v6 → v7 (pabra-display-changes, DD-7): optional "Website" column inserted
 * after Position (validated by `common/website.ts`). ONE bump for the whole
 * spec: the capacity column is removed by a later task of the same spec, which
 * regenerates the asset and keeps `v7` — no `v7` asset leaves the branch in
 * between. v6 files are rejected as out of date. */
export const TEMPLATE_VERSION = 'v7';

/**
 * Required flags for the four intake-contract scalars this template carries
 * (`crops` has no single template column — it is the three YES/NO columns
 * below, enforced as "at least one" at row-validation time, not per-column).
 * Derived from the ONE declaration (`intake-contract.ts`, NFR-1) rather than a
 * second hand-maintained boolean per field.
 */
const CONTRACT_REQUIRED = new Set<string>(INTAKE_REQUIRED_FIELDS);

/**
 * Canonical Actor `sex` values. Mirrors the private `SEX_VALUES` in
 * `actors/dto/actor-create.dto.ts` ('M' | 'F' | 'Other'); declared here so the
 * template's dropdown and the DTO's `@IsIn` stay in step.
 */
export const SEX_VALUES = ['M', 'F', 'Other'] as const;

/** YES/NO dropdown values for the three crop columns (DR-3). */
export const CROP_YES_NO = ['YES', 'NO'] as const;

/** Prisma `ConsentStatus` values (GRANTED | DENIED | UNKNOWN) as a plain array. */
export const CONSENT_VALUES = Object.values(ConsentStatus) as ConsentStatus[];

/**
 * T-6 — Prisma `ConsentMethod` values (NOT_RECORDED | PORTAL_CHECKBOX |
 * SIGNED_FORM | EMAIL | VERBAL_FIELD). `PORTAL_CHECKBOX` is included for
 * completeness even though this spec never writes it (design.md §2) — the
 * dropdown lists every valid value.
 *
 * T-1 (consent-request-email, DD-9) — derived from the admin-assertable
 * subset, NOT the full Prisma enum: `EMAIL_LINK` is written only by an
 * actor's own response to a consent-request link, never importable, and
 * keeping this set unchanged is what keeps the committed import template
 * byte-identical (design.md §5.7 — no regeneration needed).
 */
export const CONSENT_METHOD_VALUES = [...ADMIN_ASSERTABLE_CONSENT_METHODS];

/**
 * Column field → canonical crop name (`Crop.name`), consumed by the parser to
 * turn a YES cell into a crop link and by the generator to label the columns.
 * Keys are the `field`s of the three crop columns below.
 */
export const CROP_COLUMN_CATALOG = {
  cropSorghum: 'sorghum',
  cropCommonBean: 'common_bean',
  cropGroundnut: 'groundnut',
} as const;

export type CropColumnField = keyof typeof CROP_COLUMN_CATALOG;

/** One column of the import Data sheet. */
export interface TemplateColumn {
  /** Human-readable header written to row 1 of the Data sheet. */
  readonly header: string;
  /** Internal Actor field / crop-column key the header maps to. */
  readonly field: string;
  /** Whether server validation rejects the row when this cell is blank. */
  readonly required: boolean;
  /** Constrained value set (drives the Excel dropdown + Instructions list). */
  readonly allowedValues?: readonly string[];
  /** Human-readable format hint for free/numeric columns (Instructions sheet). */
  readonly format?: string;
  /** ";"-separated cell: listed on Instructions, but no single-value dropdown. */
  readonly multiValue?: boolean;
}

/**
 * The template columns, in field-staff data-entry order: identity first, then
 * location, classification, contact/PII, GPS, the three crop toggles, and
 * consent last.
 *
 * T-6 — appended after Consent Status (additive only, existing column
 * positions unchanged): Registration Source and the three consent-provenance
 * columns (Method, Obtained At, Reference), FR-1/FR-2/FR-5.
 *
 * T-4 (public-profile-disclosure) — appended after Consent Reference
 * (additive only, existing column positions and required flags unchanged,
 * D-13): Contact Person and Other Crops, both optional free text with no
 * allowed-value list — there is nothing to validate against, so "no list" IS
 * the headers/Instructions/parser agreement FR-5 requires for these two.
 *
 * T-4 (consent-intake/intake-required-fields) — Trader ID, GPS Altitude, GPS
 * Accuracy and Registration Source columns removed (dropped, not just
 * optional — the system assigns Trader ID and imports are always
 * TEAM_MANAGED). Contact Person, Capacity, Phone and Email flip `required` to
 * `true`, driven by {@link CONTRACT_REQUIRED}; at least one crop is enforced
 * at row-validation time, not here (FR-1, FR-5).
 */
export const TEMPLATE_COLUMNS: readonly TemplateColumn[] = [
  { header: 'Trader Name', field: 'traderName', required: true },
  {
    header: 'Trader Type',
    field: 'traderType',
    required: true,
    allowedValues: TRADER_TYPES,
  },
  {
    header: 'Additional Actor Types',
    field: 'additionalTraderTypes',
    required: false,
    allowedValues: TRADER_TYPES,
    multiValue: true,
    format: 'Optional. Values from the Trader Type list separated by ";", e.g. cooperative; ngo',
  },
  {
    header: 'Country',
    field: 'country',
    required: true,
    allowedValues: AFRICAN_COUNTRIES.map((c) => c.name),
    format: 'Choose a country from the dropdown',
  },
  {
    header: 'Region',
    field: 'region',
    required: true,
    format: "Choose from the dropdown: it lists the regions of the country picked in the same row (ISO 3166-2)",
  },
  { header: 'District', field: 'district', required: false },
  { header: 'Market Location', field: 'marketLocation', required: false },
  {
    header: 'Sex',
    field: 'sex',
    required: false,
    allowedValues: SEX_VALUES,
  },
  { header: 'Position', field: 'position', required: false },
  {
    header: 'Website',
    field: 'website',
    required: false,
    format: 'Optional. e.g. https://example.org',
  },
  {
    header: 'Capacity (tonnes)',
    field: 'capacityTons',
    required: CONTRACT_REQUIRED.has('capacityTons'),
    format: 'Number ≥ 0 in tonnes, e.g. 1250.5',
  },
  { header: 'Technical Support', field: 'technicalSupport', required: false },
  {
    header: 'Phone',
    field: 'phone',
    required: CONTRACT_REQUIRED.has('phone'),
    format: 'International format, e.g. +255 7XX XXX XXX (other countries: + country code)',
  },
  {
    header: 'Email',
    field: 'email',
    required: CONTRACT_REQUIRED.has('email'),
    format: 'Valid email address, e.g. name@example.org',
  },
  {
    header: 'GPS Latitude',
    field: 'gpsLatitude',
    required: false,
    format: `Decimal degrees between ${LATITUDE_RANGE[0]} and ${LATITUDE_RANGE[1]} (Africa), e.g. −6.7924`,
  },
  {
    header: 'GPS Longitude',
    field: 'gpsLongitude',
    required: false,
    format: `Decimal degrees between ${LONGITUDE_RANGE[0]} and ${LONGITUDE_RANGE[1]} (Africa), e.g. 39.2083`,
  },
  {
    header: 'Crop: Sorghum',
    field: 'cropSorghum',
    required: false,
    allowedValues: CROP_YES_NO,
  },
  {
    header: 'Crop: Common bean',
    field: 'cropCommonBean',
    required: false,
    allowedValues: CROP_YES_NO,
  },
  {
    header: 'Crop: Groundnut',
    field: 'cropGroundnut',
    required: false,
    allowedValues: CROP_YES_NO,
  },
  {
    header: 'Consent Status',
    field: 'consentStatus',
    required: false,
    allowedValues: CONSENT_VALUES,
  },
  {
    header: 'Consent Method',
    field: 'consentMethod',
    required: false,
    allowedValues: CONSENT_METHOD_VALUES,
  },
  {
    header: 'Consent Obtained At',
    field: 'consentObtainedAt',
    required: false,
    format: 'Date consent was obtained, e.g. 2026-01-15',
  },
  {
    header: 'Consent Reference',
    field: 'consentReference',
    required: false,
    format: 'Free text pointer to the evidence, e.g. document ID or email thread (max 255 chars)',
  },
  {
    header: 'Contact Person',
    field: 'contactPerson',
    required: CONTRACT_REQUIRED.has('contactPerson'),
    format: 'Free text, e.g. Jane Mwangi (max 120 chars)',
  },
  {
    header: 'Other Crops',
    field: 'otherCrops',
    required: false,
    format: 'Free text, e.g. Sesame, Sunflower (max 300 chars)',
  },
] as const;

/** Ordered list of the Data-sheet headers (row 1), for convenience. */
export const TEMPLATE_HEADERS: readonly string[] = TEMPLATE_COLUMNS.map(
  (c) => c.header,
);
