/**
 * Centralized workflow registry for the Meridian Desk AI Booking project.
 *
 * Strictly isolates Automation Logs to ONLY the eight Meridian Desk workflows
 * located in the n8n Personal project ("OP4oAO5h1KpfwsnX").
 *
 * Do NOT add unrelated project workflows (e.g. Cohostal) or fall back to
 * substring matching on words like "Appointment", "AI", or "Automation".
 */

export const MERIDIAN_N8N_PROJECT_ID = 'OP4oAO5h1KpfwsnX';

export interface MeridianWorkflowRegistryEntry {
  readonly key: string;
  readonly name: string;
  /** Verified n8n workflow ID, or null when pending lookup from the live n8n API. */
  readonly verifiedId: string | null;
  /** Optional environment variable override for environments supplying explicit IDs. */
  readonly envVar: string;
  /** Expected n8n project ID containing this workflow. */
  readonly projectId: string;
}

export const MERIDIAN_DESK_WORKFLOW_REGISTRY: readonly MeridianWorkflowRegistryEntry[] = [
  {
    key: 'time_proposal_intake',
    name: 'Meridian Desk - Calendar Time Proposal Intake',
    verifiedId: '9XO7D7NqPu9uHvuT',
    envVar: 'N8N_WF_ID_TIME_PROPOSAL_INTAKE',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'list_time_proposals',
    name: 'Meridian Desk - List Time Proposals API',
    verifiedId: 'hrJQvaDIijCuW2Qb',
    envVar: 'N8N_WF_ID_LIST_TIME_PROPOSALS',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'process_time_proposal_decision',
    name: 'Meridian Desk - Process Time Proposal Decision API',
    verifiedId: 'lrtBXGVCHIjBtdyS',
    envVar: 'N8N_WF_ID_PROCESS_TIME_PROPOSAL_DECISION',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'ai_lead_intake',
    name: 'AI Lead Intake & Appointment Confirmation API',
    verifiedId: null,
    envVar: 'N8N_WF_ID_LEAD_INTAKE',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'doctor_portal_onboarding',
    name: 'Meridian Desk - Doctor Portal Onboarding Email',
    verifiedId: null,
    envVar: 'N8N_WF_ID_DOCTOR_ONBOARDING',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'appointment_lead_followup',
    name: 'Appointment Lead Follow-up Automation',
    verifiedId: null,
    envVar: 'N8N_WF_ID_FOLLOWUP',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'appointment_availability_booking',
    name: 'Appointment Availability & Booking API',
    verifiedId: 'MyaOUoJ9ezC7u8ls',
    envVar: 'N8N_WF_ID_AVAILABILITY_BOOKING',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
  {
    key: 'gemini_ai_assistant',
    name: 'Gemini AI Lead & Appointment Assistant API',
    verifiedId: null,
    envVar: 'N8N_WF_ID_GEMINI_ASSISTANT',
    projectId: MERIDIAN_N8N_PROJECT_ID,
  },
] as const;

const WORKFLOW_ID_PATTERN = /^[a-zA-Z0-9_-]{4,128}$/;

export function isValidWorkflowIdFormat(value: string): boolean {
  return WORKFLOW_ID_PATTERN.test(value.trim());
}

export function normalizeWorkflowNameForExactMatch(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export interface RegistryValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates that the Meridian Desk workflow registry is present, non-empty,
 * has unique keys/names, and has valid static workflow IDs where supplied.
 */
export function validateMeridianWorkflowRegistry(
  registry: readonly MeridianWorkflowRegistryEntry[] = MERIDIAN_DESK_WORKFLOW_REGISTRY,
): RegistryValidationResult {
  if (!Array.isArray(registry) || registry.length === 0) {
    return { valid: false, reason: 'Meridian Desk workflow registry is empty or unavailable.' };
  }

  const seenKeys = new Set<string>();
  const seenNames = new Set<string>();
  const seenIds = new Set<string>();

  for (const entry of registry) {
    if (!entry || typeof entry.key !== 'string' || !entry.key.trim()) {
      return { valid: false, reason: 'Registry entry is missing a valid key.' };
    }
    if (typeof entry.name !== 'string' || !entry.name.trim()) {
      return { valid: false, reason: `Registry entry "${entry.key}" is missing a valid name.` };
    }
    if (seenKeys.has(entry.key)) {
      return { valid: false, reason: `Duplicate registry key "${entry.key}".` };
    }
    seenKeys.add(entry.key);

    const normName = normalizeWorkflowNameForExactMatch(entry.name);
    if (seenNames.has(normName)) {
      return { valid: false, reason: `Duplicate workflow name "${entry.name}" in registry.` };
    }
    seenNames.add(normName);

    const effectiveId = getConfiguredWorkflowId(entry);
    if (effectiveId) {
      if (!isValidWorkflowIdFormat(effectiveId)) {
        return {
          valid: false,
          reason: `Invalid workflow ID format configured for "${entry.name}".`,
        };
      }
      if (seenIds.has(effectiveId)) {
        return {
          valid: false,
          reason: `Duplicate workflow ID assigned across multiple registry entries.`,
        };
      }
      seenIds.add(effectiveId);
    }
  }

  return { valid: true };
}

/**
 * Returns the static verified ID or optional environment override for a registry entry.
 */
export function getConfiguredWorkflowId(entry: MeridianWorkflowRegistryEntry): string | null {
  const fromEnv = process.env[entry.envVar]?.trim();
  if (fromEnv) return fromEnv;
  if (entry.verifiedId && entry.verifiedId.trim()) return entry.verifiedId.trim();
  return null;
}

export interface RemoteN8nWorkflowSummary {
  id: string;
  name: string;
  active?: boolean;
  projectId?: string;
}

export interface ResolvedMeridianWorkflow {
  key: string;
  id: string;
  name: string;
  active?: boolean;
  idSource: 'verified' | 'env' | 'n8n_exact_name' | 'unresolved';
}

export interface ResolvedMeridianRegistry {
  valid: boolean;
  error?: string;
  workflows: ResolvedMeridianWorkflow[];
  allowedIds: Set<string>;
  nameById: Map<string, string>;
  unresolvedNames: string[];
}

/**
 * Resolves the 8 Meridian Desk workflows against optional env overrides and remote
 * n8n workflow metadata. Never matches unrelated workflows or guesses IDs:
 * - Static verified IDs and valid env overrides are bound directly by ID.
 * - Pending entries are resolved ONLY by exact normalized workflow name match,
 *   constrained to project "OP4oAO5h1KpfwsnX" when n8n returns project metadata,
 *   and rejected if the name is ambiguous (multiple matches).
 */
export function resolveMeridianRegistry(
  remoteWorkflows: readonly RemoteN8nWorkflowSummary[],
  registry: readonly MeridianWorkflowRegistryEntry[] = MERIDIAN_DESK_WORKFLOW_REGISTRY,
): ResolvedMeridianRegistry {
  const validation = validateMeridianWorkflowRegistry(registry);
  if (!validation.valid) {
    return {
      valid: false,
      error: validation.reason || 'Invalid workflow registry configuration.',
      workflows: [],
      allowedIds: new Set(),
      nameById: new Map(),
      unresolvedNames: [],
    };
  }

  const remoteById = new Map<string, RemoteN8nWorkflowSummary>();
  const remoteByNormName = new Map<string, RemoteN8nWorkflowSummary[]>();

  for (const wf of remoteWorkflows) {
    const id = wf.id.trim();
    const name = wf.name.trim();
    if (!id || !name) continue;
    remoteById.set(id, wf);
    const norm = normalizeWorkflowNameForExactMatch(name);
    const bucket = remoteByNormName.get(norm);
    if (bucket) bucket.push(wf);
    else remoteByNormName.set(norm, [wf]);
  }

  const workflows: ResolvedMeridianWorkflow[] = [];
  const allowedIds = new Set<string>();
  const nameById = new Map<string, string>();
  const unresolvedNames: string[] = [];

  for (const entry of registry) {
    const envId = process.env[entry.envVar]?.trim();
    if (envId) {
      const remote = remoteById.get(envId);
      workflows.push({
        key: entry.key,
        id: envId,
        name: entry.name,
        active: remote?.active,
        idSource: 'env',
      });
      allowedIds.add(envId);
      nameById.set(envId, entry.name);
      continue;
    }

    if (entry.verifiedId && entry.verifiedId.trim()) {
      const vid = entry.verifiedId.trim();
      const remote = remoteById.get(vid);
      workflows.push({
        key: entry.key,
        id: vid,
        name: entry.name,
        active: remote?.active,
        idSource: 'verified',
      });
      allowedIds.add(vid);
      nameById.set(vid, entry.name);
      continue;
    }

    // Resolve pending workflow ID ONLY via exact workflow name match in the target project.
    const norm = normalizeWorkflowNameForExactMatch(entry.name);
    const candidates = (remoteByNormName.get(norm) || []).filter((wf) => {
      if (!isValidWorkflowIdFormat(wf.id)) return false;
      // If n8n reports a projectId, enforce strict match to Personal project OP4oAO5h1KpfwsnX.
      if (wf.projectId && wf.projectId !== entry.projectId) return false;
      return true;
    });

    if (candidates.length === 1 && !allowedIds.has(candidates[0].id)) {
      const match = candidates[0];
      workflows.push({
        key: entry.key,
        id: match.id,
        name: entry.name,
        active: match.active,
        idSource: 'n8n_exact_name',
      });
      allowedIds.add(match.id);
      nameById.set(match.id, entry.name);
    } else {
      unresolvedNames.push(entry.name);
      workflows.push({
        key: entry.key,
        id: '',
        name: entry.name,
        idSource: 'unresolved',
      });
    }
  }

  return {
    valid: true,
    workflows: workflows.sort((a, b) => a.name.localeCompare(b.name)),
    allowedIds,
    nameById,
    unresolvedNames,
  };
}
