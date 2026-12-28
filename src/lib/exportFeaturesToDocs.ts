export interface FeatureSection {
  heading: string;
  items: string[];
}

export const MERIDIAN_DESK_FEATURES: FeatureSection[] = [
  {
    heading: 'Public Appointment Booking Page (/book-appointment)',
    items: [
      'Service selection populated live from Firestore public settings with duration, price label, and description.',
      'Customer inquiry form with validation for full name, email, phone number, preferred date, preferred time, timezone, and notes.',
      'Real-time Google Calendar availability check via POST /api/calendar/availability before booking.',
      'Strict distinction between available slots, requested appointments, and confirmed Google Calendar bookings.',
      'Direct appointment booking via POST /api/appointments/book with progress indicators and duplicate-submission locks.',
      'HTTP 409 conflict handling when a time slot becomes unavailable before submission.',
      'Explicit follow-up email consent checkbox (follow-ups are never queued without consent or after booking confirmation).',
      'Atomic Firestore batch persistence of Lead, Appointment, and Automation Log records.',
      'Public display of business hours, booking policy, cancellation policy, and FAQs.',
      'Bidirectional synchronization with the embedded AI assistant (shared lead ID, contact info, service, date/time, timezone, consent, and confirmed booking state).',
    ],
  },
  {
    heading: 'Published n8n Gemini AI Agent Assistant',
    items: [
      'Floating customer-facing chat widget routed exclusively through POST /api/ai/chat (never calls n8n directly from the browser).',
      'Connected to the published n8n Gemini AI Agent endpoint with structured request/response contracts.',
      'Persistent session ID and conversation transcript in sessionStorage with a New Conversation reset button.',
      'Automatic in-flight duplicate guard preventing double-send booking triggers.',
      'Natural-language-only reply rendering with safe JSON unwrapping (never displays raw JSON to customers).',
      'Inline status cards for available slots, unavailable slots, staff escalation warnings, and confirmed Google Calendar bookings with event ID and validated link.',
      'Interactive quick actions to confirm booking, choose another time, grant follow-up consent, or opt out.',
      'Strict confirmation gate: bookings are marked confirmed only when bookingConfirmed is true and a Google Calendar event ID is present.',
      'Automatic follow-up stop when a booking is confirmed and milestone conversation snapshots saved to Firestore.',
      'Preserved built-in server-side Gemini helper (@google/genai) available via explicit provider switch.',
    ],
  },
  {
    heading: 'Operations Dashboard & Analytics',
    items: [
      'Role-gated SaaS admin dashboard with Google Sign-In and collapsible dark sidebar navigation (desktop and mobile drawer).',
      'Live KPI cards calculated strictly from Firestore records: Total Leads, New Today, Qualified, Pending Appointments, Confirmed, Cancelled, Follow-up Queue, and Conversion Rate.',
      'Lead Pipeline Breakdown bar chart across New, Contacted, Qualified, Appointment Requested, Booked, and Lost statuses.',
      '7-day Appointment Request Trend area chart built with Recharts.',
      'Quick tables for Recent Leads, Upcoming Appointments, and Recent Automation Activity.',
    ],
  },
  {
    heading: 'Lead Management & CRM Sync',
    items: [
      'Full lead lifecycle management (New, Contacted, Qualified, Appointment Requested, Booked, Lost).',
      'Add, edit, and delete leads (delete restricted to admin role).',
      'Search by name, email, phone, service, or lead ID, plus filters by status and date.',
      'Slide-over Lead Detail drawer displaying customer message, internal notes, webhook mode, HubSpot CRM sync status, acknowledgement email status, follow-up consent/queue/opt-out state, and linked appointments with Google Calendar links.',
      'Manual webhook re-sync to n8n (production or test endpoint) and direct Queue/Stop Follow-Up controls.',
    ],
  },
  {
    heading: 'Appointment Management & Calendar Views',
    items: [
      'List and monthly Calendar grid toggle inside Appointments view, plus dedicated Calendar view.',
      'Search and status filtering (Requested, Pending Confirmation, Confirmed, Rescheduled, Cancelled, Completed, No-show).',
      'One-click Book & Confirm in Google Calendar (n8n) from appointment details with automatic follow-up stopping.',
      'Enforced rule preventing Confirmed status without a Google Calendar Event ID.',
      'Lead ID traceability, validated Google Calendar Event URLs, notes editing, and admin-only deletion.',
      'Prepared API routes for future reschedule (PATCH /api/appointments/reschedule) and cancel (DELETE /api/appointments/cancel) webhooks.',
    ],
  },
  {
    heading: 'AI Conversations & Staff Handoff',
    items: [
      'Threaded inbox of all customer assistant and admin simulator sessions stored in Firestore.',
      'Displays session ID, lead ID, intent, qualification state, appointment status, calendar event ID/link, escalation reason, and follow-up consent/opt-out status.',
      'Switch between "Ask as Customer (AI)" testing via the n8n AI Agent and direct "Staff Reply" handoff.',
      'Ability to start new test simulator sessions against live business settings.',
    ],
  },
  {
    heading: 'Automated Follow-Up & Consent Engine',
    items: [
      'Connected to n8n follow-up queue (POST /api/followups/queue) and stop/opt-out (POST /api/followups/stop) workflows.',
      'Server-side and UI enforcement blocking follow-ups without explicit customer consent or once an appointment is confirmed.',
      'Follow-Up Sequence Blueprint overview, active Leads Follow-Up Status table with Queue/Stop buttons, and manual follow-up task creation/history.',
      'Idempotent opt-out handling with automatic retry on transient upstream failures.',
    ],
  },
  {
    heading: 'Automation Logs & Webhook Callbacks',
    items: [
      'Chronological log of actual webhook dispatches recorded in Firestore (no fabricated entries).',
      'Filter by status (All, Success, Pending, Failed) and inspect HTTP status, endpoint type, payload summary, response message, and error details.',
      'One-click test webhook ping targeting the n8n test URL.',
      'Authenticated inbound execution callback receiver at POST /api/n8n/events with timing-safe secret verification.',
    ],
  },
  {
    heading: 'Workspace Settings, Knowledge Base & RBAC',
    items: [
      'Business Profile settings (name, description, locations, default timezone).',
      'AI Assistant settings (assistant name, tone, escalation email, safety guardrails).',
      'Services & Pricing CRUD editor powering both the public booking page and AI assistant context.',
      'Business Hours editor for all 7 days with open/close times and closed toggles.',
      'Policies & FAQs editor (booking policy, cancellation policy, custom Q&A items).',
      'n8n & CRM integration status panel showing production/test mode toggle, live webhook URLs, auth header status, and HubSpot sync notes.',
      'Notification preference toggles and Team Members role management (admin, manager, staff).',
    ],
  },
  {
    heading: 'Security, Persistence & Google Docs Export',
    items: [
      'Firebase Firestore persistence with strict schema-validated, ESLint-verified, deployed security rules.',
      'Role-based access control separating public non-PII settings from staff-only PII collections.',
      'Server-side SSRF-guarded webhook proxy with Zod input validation, timeouts, and timing-safe secret checks.',
      'No secrets exposed in frontend code; in-memory-only OAuth token caching for Google Docs.',
      'One-click export of the complete Meridian Desk feature specification into a new Google Docs document with explicit user confirmation.',
    ],
  },
];

export interface CreatedGoogleDoc {
  documentId: string;
  title: string;
  documentUrl: string;
}

interface BatchRequest {
  insertText?: {
    location: { index: number };
    text: string;
  };
  updateParagraphStyle?: {
    range: { startIndex: number; endIndex: number };
    paragraphStyle: { namedStyleType: 'TITLE' | 'SUBTITLE' | 'HEADING_1' | 'NORMAL_TEXT' };
    fields: string;
  };
  createParagraphBullets?: {
    range: { startIndex: number; endIndex: number };
    bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE';
  };
}

function buildDocsBatchRequests(title: string, sections: FeatureSection[]): BatchRequest[] {
  const parts: Array<{ text: string; style: 'TITLE' | 'SUBTITLE' | 'HEADING_1' | 'BULLET' }> = [
    { text: `${title}\n`, style: 'TITLE' },
    {
      text: `Generated from Meridian Desk on ${new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })}\n\n`,
      style: 'SUBTITLE',
    },
  ];

  for (const section of sections) {
    parts.push({ text: `${section.heading}\n`, style: 'HEADING_1' });
    for (const item of section.items) {
      parts.push({ text: `${item}\n`, style: 'BULLET' });
    }
    parts.push({ text: '\n', style: 'SUBTITLE' });
  }

  const fullText = parts.map((p) => p.text).join('');
  const requests: BatchRequest[] = [
    {
      insertText: {
        location: { index: 1 },
        text: fullText,
      },
    },
  ];

  let cursor = 1;
  for (const part of parts) {
    const start = cursor;
    const end = cursor + part.text.length;
    if (part.style === 'TITLE' || part.style === 'SUBTITLE' || part.style === 'HEADING_1') {
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: start, endIndex: end },
          paragraphStyle: { namedStyleType: part.style },
          fields: 'namedStyleType',
        },
      });
    } else if (part.style === 'BULLET') {
      requests.push({
        createParagraphBullets: {
          range: { startIndex: start, endIndex: end },
          bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
        },
      });
    }
    cursor = end;
  }

  return requests;
}

export async function createFeaturesGoogleDoc(
  accessToken: string,
  title: string,
): Promise<CreatedGoogleDoc> {
  const cleanTitle = title.trim() || 'Meridian Desk — Complete Feature List';

  const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: cleanTitle }),
  });

  if (createRes.status === 401) {
    const err = new Error('UNAUTHORIZED');
    throw err;
  }
  if (!createRes.ok) {
    const body = await createRes.text().catch(() => '');
    throw new Error(`Failed to create Google Doc (HTTP ${createRes.status}): ${body.slice(0, 200)}`);
  }

  const created = (await createRes.json()) as { documentId: string; title?: string };
  const documentId = created.documentId;
  if (!documentId) {
    throw new Error('Google Docs API did not return a document ID.');
  }

  const batchRequests = buildDocsBatchRequests(cleanTitle, MERIDIAN_DESK_FEATURES);
  const updateRes = await fetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: batchRequests }),
    },
  );

  if (updateRes.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  if (!updateRes.ok) {
    const body = await updateRes.text().catch(() => '');
    throw new Error(
      `Document created (${documentId}), but failed to insert content (HTTP ${updateRes.status}): ${body.slice(0, 200)}`,
    );
  }

  return {
    documentId,
    title: created.title || cleanTitle,
    documentUrl: `https://docs.google.com/document/d/${encodeURIComponent(documentId)}/edit`,
  };
}
