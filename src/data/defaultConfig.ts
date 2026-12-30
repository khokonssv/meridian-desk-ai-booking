import type { BusinessSettings, PublicSettings } from '../types';

export const N8N_ENDPOINTS = {
  production: 'https://parvj.sg-node8n.serverdoor.com/webhook/ai-booking-lead-intake',
  test: 'https://parvj.sg-node8n.serverdoor.com/webhook-test/ai-booking-lead-intake',
} as const;

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  businessName: 'Meridian Advisory Services',
  description:
    'A client-focused service organization helping individuals and businesses with structured consultations, onboarding assessments, and ongoing advisory programs.',
  locations: ['New York Office', 'Virtual (Video Call)'],
  defaultTimezone: 'America/New_York',
  assistantName: 'Meridian Assistant',
  assistantTone: 'Professional, concise, and helpful',
  bookingPolicy:
    'Submitting an inquiry creates an appointment request only. Our team reviews every request and confirms available calendar slots by email.',
  cancellationPolicy:
    'Please notify our team at least 24 hours in advance to reschedule or cancel a confirmed appointment.',
  services: [
    {
      id: 'srv-consultation',
      name: 'Consultation',
      duration: '30 min',
      priceLabel: 'Contact for quote',
      description: 'Initial discovery session to understand your goals, timeline, and recommended next steps.',
    },
    {
      id: 'srv-strategy',
      name: 'Strategy Review',
      duration: '60 min',
      priceLabel: 'Contact for quote',
      description: 'In-depth operational review with written recommendations and an implementation roadmap.',
    },
    {
      id: 'srv-onboarding',
      name: 'Client Onboarding',
      duration: '45 min',
      priceLabel: 'Included with service agreement',
      description: 'Structured kickoff meeting covering deliverables, access, and scheduling milestones.',
    },
    {
      id: 'srv-followup',
      name: 'Follow-Up Assessment',
      duration: '30 min',
      priceLabel: 'Contact for quote',
      description: 'Progress check-in and scope adjustment session for active clients.',
    },
  ],
  businessHours: [
    { day: 'Monday', open: '09:00', close: '17:00', closed: false },
    { day: 'Tuesday', open: '09:00', close: '17:00', closed: false },
    { day: 'Wednesday', open: '09:00', close: '17:00', closed: false },
    { day: 'Thursday', open: '09:00', close: '17:00', closed: false },
    { day: 'Friday', open: '09:00', close: '16:00', closed: false },
    { day: 'Saturday', open: '10:00', close: '14:00', closed: true },
    { day: 'Sunday', open: '10:00', close: '14:00', closed: true },
  ],
  faqs: [
    {
      id: 'faq-1',
      question: 'Is my appointment confirmed as soon as I submit the form?',
      answer:
        'No. Submitting the form sends your appointment request to our team and triggers an acknowledgement email. We confirm the final calendar time after checking staff availability.',
    },
    {
      id: 'faq-2',
      question: 'How much do your services cost?',
      answer:
        'Exact pricing depends on project scope and service selection. Our assistant never estimates or invents quotes; please submit an inquiry so our team can share an accurate proposal.',
    },
    {
      id: 'faq-3',
      question: 'Can we meet remotely?',
      answer:
        'Yes. Virtual video consultations are available across timezones alongside in-office meetings at our New York location.',
    },
  ],
};

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  n8nMode: 'production',
  escalationEmail: '',
  escalationEmails: [],
  hubspotStatusNote:
    'Contacts are synced to HubSpot automatically when the n8n lead-intake workflow executes successfully.',
  emailAlerts: true,
  escalationAlerts: true,
  dailyDigest: false,
  followUpSequenceEnabled: true,
};

export const TIMEZONE_OPTIONS = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Dhaka',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
];

export const PREFERRED_TIME_SLOTS = [
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '01:00 PM',
  '01:30 PM',
  '02:00 PM',
  '02:30 PM',
  '03:00 PM',
  '03:30 PM',
  '04:00 PM',
  '04:30 PM',
];

export const FOLLOWUP_SEQUENCE_BLUEPRINT = [
  {
    step: 'Step 1',
    timing: 'Immediately',
    title: 'Initial Acknowledgement',
    description: 'Sent by the active n8n lead intake workflow via Gmail upon form submission.',
    active: true,
  },
  {
    step: 'Step 2',
    timing: 'After 24 hours',
    title: 'First Follow-Up',
    description: 'Queued via n8n appointment-followup-queue when customer gives explicit consent.',
    active: true,
  },
  {
    step: 'Step 3',
    timing: 'After 48 hours',
    title: 'Second Follow-Up',
    description: 'Stopped automatically via appointment-followup-stop on booking or opt-out.',
    active: true,
  },
  {
    step: 'Step 4',
    timing: 'After 72 hours',
    title: 'Final Follow-Up',
    description: 'Respectful closing note inviting the customer to book when ready.',
    active: true,
  },
];
