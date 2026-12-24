import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, FileText, ShieldAlert, X } from 'lucide-react';
import { isValidEmail } from '../../lib/formatters';
import {
  CLINIC_IMAGES,
  NEW_PATIENT_FORMS,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  DentalCheckbox,
  DentalInput,
  DentalSelect,
  DentalTextarea,
  FormField,
  PrototypeFormNotice,
} from '../../components/clinic/ClinicFormFields';
import {
  ClinicButton,
  EditorialCtaBanner,
  SectionHeader,
} from '../../components/clinic/ClinicPrimitives';

interface NewPatientsPageProps {
  onNavigate: (route: PublicRoute) => void;
}

type FormId = (typeof NEW_PATIENT_FORMS)[number]['id'];

const FIRST_VISIT_STEPS = [
  {
    step: '01',
    title: 'Schedule an Appointment',
    description: 'Use our live booking page to check available slots and send your visit request.',
  },
  {
    step: '02',
    title: 'Complete Required Information',
    description: 'Share basic contact details and bring any relevant records requested by the clinic.',
  },
  {
    step: '03',
    title: 'Arrive for the Consultation',
    description: 'Settle into a quiet, sunlit reception lounge a few minutes before your scheduled time.',
  },
  {
    step: '04',
    title: 'Discuss Dental Concerns',
    description: 'Speak openly with your dentist about sensitivity, goals, or past dental experiences.',
  },
  {
    step: '05',
    title: 'Review Your Treatment Plan',
    description: 'Go through recommended options, timing, and fee notes plainly before deciding on care.',
  },
];

const WHAT_TO_BRING = [
  'Photo identification, if required by the clinic',
  'Dental insurance information, if accepted and applicable',
  'Previous dental records or recent radiographs, if available',
  'A list of current medications or allergies, where relevant',
];

export function NewPatientsPage({ onNavigate }: NewPatientsPageProps) {
  const [activeForm, setActiveForm] = useState<FormId | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [fieldA, setFieldA] = useState('');
  const [fieldB, setFieldB] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [validated, setValidated] = useState(false);

  const openForm = (id: FormId) => {
    setActiveForm(id);
    setFullName('');
    setEmail('');
    setPhone('');
    setFieldA('');
    setFieldB('');
    setConsent(false);
    setErrors({});
    setValidated(false);
  };

  function handleValidate(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (fullName.trim().length < 2) next.fullName = 'Enter a full name.';
    if (activeForm !== 'consent-privacy' && email && !isValidEmail(email)) {
      next.email = 'Enter a valid email address.';
    }
    if (activeForm === 'registration' && !isValidEmail(email)) {
      next.email = 'Enter a valid email address.';
    }
    if (!consent) next.consent = 'Please check the acknowledgement box.';
    setErrors(next);
    setValidated(Object.keys(next).length === 0);
  }

  const activeMeta = NEW_PATIENT_FORMS.find((f) => f.id === activeForm);

  return (
    <div>
      {/* Welcome Hero */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-12 pb-16 sm:pt-16 sm:pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            <div className="flex items-center gap-3">
              <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
              <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
                New Patients
              </p>
            </div>
            <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] [text-wrap:balance]">
              A warm welcome to your first visit
            </h1>
            <p className="text-base text-[#596B70] leading-relaxed max-w-[54ch]">
              Visiting a new dental clinic should feel clear and unhurried. Here is what to expect, what to bring, and previews of the intake forms your clinic can connect to a secure backend.
            </p>
            <div className="pt-1">
              <ClinicButton
                size="lg"
                onClick={() => onNavigate('/book-appointment')}
              >
                Book Your First Visit
                <ArrowRight className="w-4 h-4" />
              </ClinicButton>
            </div>
          </div>
          <div className="lg:col-span-6">
            <ClinicImage
              src={CLINIC_IMAGES.dentalFamilyCare.src}
              alt={CLINIC_IMAGES.dentalFamilyCare.alt}
              loading="eager"
              containerClassName="rounded-2xl aspect-[4/3] lg:h-full w-full border border-[#E4E9E5]"
              fallbackLabel="Welcoming first dental visit"
            />
          </div>
        </div>
      </section>

      {/* First Visit Process + What to Bring */}
      <section className="bg-white border-y border-[#E4E9E5]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16">
          <div className="lg:col-span-7 space-y-8">
            <SectionHeader
              kicker="First Visit Process"
              title="Five simple steps"
              description="No surprises—just clear, respectful pacing from scheduling to follow-up."
            />
            <ol className="divide-y divide-[#E4E9E5] border-y border-[#E4E9E5]">
              {FIRST_VISIT_STEPS.map((s) => (
                <li
                  key={s.step}
                  className="py-5 flex items-baseline gap-5"
                >
                  <span className="font-mono-data text-xs text-[#C4A46B] shrink-0">
                    {s.step}
                  </span>
                  <div className="space-y-1">
                    <h3 className="font-editorial text-xl text-[#103B3E]">
                      {s.title}
                    </h3>
                    <p className="text-sm text-[#596B70] leading-relaxed">
                      {s.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-[#DCEAE3]/45 border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 space-y-5 lg:sticky lg:top-24">
              <h2 className="font-editorial text-2xl sm:text-3xl text-[#103B3E]">
                What to bring
              </h2>
              <ul className="space-y-3.5 text-sm text-[#103B3E]">
                {WHAT_TO_BRING.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-4 border-t border-[#164E52]/15">
                <ClinicButton
                  fullWidth
                  onClick={() => onNavigate('/book-appointment')}
                >
                  Check Available Times
                </ClinicButton>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* New Patient Forms (Frontend-Only Prototypes) */}
      <section className="max-w-7xl mx-auto px-5 sm:px-6 py-16 sm:py-24 space-y-10">
        <SectionHeader
          kicker="New Patient Forms"
          title="Patient intake form previews"
          description="These forms are frontend-only UI prototypes. Do not enter real medical or sensitive health information until your clinic connects a verified, secure healthcare backend."
        />

        <PrototypeFormNotice
          title="Important Privacy & Security Notice"
          message="These intake forms are NOT connected to a medical records backend, do NOT transmit or store data, and do NOT claim HIPAA or healthcare privacy compliance. Secure backend integration is required before collecting patient health information."
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {NEW_PATIENT_FORMS.map((form) => (
            <article
              key={form.id}
              className="bg-white border border-[#E4E9E5] rounded-2xl p-6 flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <FileText className="w-5 h-5 text-[#164E52]" strokeWidth={1.6} />
                <h3 className="font-editorial text-2xl text-[#103B3E]">
                  {form.title}
                </h3>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  {form.description}
                </p>
              </div>
              <div className="pt-4 border-t border-[#E4E9E5] flex items-center justify-between gap-3">
                <span className="text-xs text-[#C4A46B]">Prototype Only</span>
                <ClinicButton
                  variant="secondary"
                  size="sm"
                  onClick={() => openForm(form.id)}
                >
                  Preview form
                </ClinicButton>
              </div>
            </article>
          ))}
        </div>
      </section>

      <EditorialCtaBanner onPrimary={() => onNavigate('/book-appointment')} />

      {/* Accessible Prototype Form Preview Modal */}
      {activeMeta ? (
        <div
          className="fixed inset-0 z-50 bg-[#103B3E]/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="patient-form-title"
          onClick={() => setActiveForm(null)}
        >
          <div
            className="bg-[#FAF9F5] border border-[#E4E9E5] rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 space-y-5 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveForm(null)}
              aria-label="Close form preview"
              className="absolute top-5 right-5 w-9 h-9 rounded-lg border border-[#E4E9E5] bg-white flex items-center justify-center text-[#103B3E] hover:bg-[#DCEAE3]/40 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 pr-10">
              <p className="text-xs text-[#C4A46B] font-medium">
                Frontend-Only Prototype · Non-Submitting
              </p>
              <h2
                id="patient-form-title"
                className="font-editorial text-3xl text-[#103B3E]"
              >
                {activeMeta.title}
              </h2>
            </div>

            <PrototypeFormNotice message="This preview validates inputs locally in your browser only. Do not enter real medical, insurance, or sensitive personal data." />

            <form onSubmit={handleValidate} className="space-y-4" noValidate>
              <FormField
                id="pf-name"
                label="Patient Full Name"
                required
                error={errors.fullName}
              >
                <DentalInput
                  id="pf-name"
                  value={fullName}
                  invalid={Boolean(errors.fullName)}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Sample Name"
                />
              </FormField>

              {activeForm !== 'consent-privacy' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    id="pf-email"
                    label="Email Address"
                    required={activeForm === 'registration'}
                    error={errors.email}
                  >
                    <DentalInput
                      id="pf-email"
                      type="email"
                      value={email}
                      invalid={Boolean(errors.email)}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                    />
                  </FormField>
                  <FormField id="pf-phone" label="Phone Number">
                    <DentalInput
                      id="pf-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 555 000 0000"
                    />
                  </FormField>
                </div>
              ) : null}

              {activeForm === 'registration' ? (
                <FormField id="pf-pref" label="Preferred Contact Method">
                  <DentalSelect
                    id="pf-pref"
                    value={fieldA}
                    onChange={(e) => setFieldA(e.target.value)}
                  >
                    <option value="">Select preference</option>
                    <option value="email">Email</option>
                    <option value="phone">Phone</option>
                  </DentalSelect>
                </FormField>
              ) : null}

              {activeForm === 'medical-history' ? (
                <FormField
                  id="pf-med"
                  label="Allergies / Current Medications (Demo Field Only)"
                >
                  <DentalTextarea
                    id="pf-med"
                    rows={3}
                    value={fieldB}
                    onChange={(e) => setFieldB(e.target.value)}
                    placeholder="Placeholder only — do not enter real health data."
                  />
                </FormField>
              ) : null}

              {activeForm === 'insurance' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField id="pf-ins" label="Insurance Provider (Placeholder)">
                    <DentalInput
                      id="pf-ins"
                      value={fieldA}
                      onChange={(e) => setFieldA(e.target.value)}
                      placeholder="Carrier name"
                    />
                  </FormField>
                  <FormField id="pf-id" label="Member ID (Do Not Enter Real ID)">
                    <DentalInput
                      id="pf-id"
                      value={fieldB}
                      onChange={(e) => setFieldB(e.target.value)}
                      placeholder="Demo ID"
                    />
                  </FormField>
                </div>
              ) : null}

              {activeForm === 'patient-contact' ? (
                <FormField id="pf-ec" label="Emergency Contact Name & Relationship">
                  <DentalInput
                    id="pf-ec"
                    value={fieldA}
                    onChange={(e) => setFieldA(e.target.value)}
                    placeholder="e.g., Sample Contact (Spouse)"
                  />
                </FormField>
              ) : null}

              <DentalCheckbox
                id="pf-consent"
                checked={consent}
                onChange={setConsent}
                error={errors.consent}
                label="I understand this form is a non-submitting UI prototype and does not transmit, encrypt, or store health data."
              />

              {validated ? (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <p>
                    Validation passed locally. No information was saved or sent because secure backend integration is still required.
                  </p>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <ClinicButton type="submit">Validate Preview</ClinicButton>
                <ClinicButton
                  variant="secondary"
                  onClick={() => setActiveForm(null)}
                >
                  Close
                </ClinicButton>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
