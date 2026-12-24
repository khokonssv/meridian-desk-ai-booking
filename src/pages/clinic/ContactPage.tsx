import { useState, type FormEvent } from 'react';
import { ArrowRight, Clock, MapPin, ShieldAlert } from 'lucide-react';
import type { PublicSettings } from '../../types';
import { isValidEmail } from '../../lib/formatters';
import {
  CLINIC_BRAND,
  CLINIC_IMAGES,
  type PublicRoute,
} from '../../data/clinicContent';
import { ClinicImage } from '../../components/clinic/ClinicImage';
import {
  DentalCheckbox,
  DentalInput,
  DentalTextarea,
  FormField,
  PrototypeFormNotice,
} from '../../components/clinic/ClinicFormFields';
import {
  ClinicButton,
  EditorialCtaBanner,
} from '../../components/clinic/ClinicPrimitives';

interface ContactPageProps {
  publicSettings: PublicSettings;
  onNavigate: (route: PublicRoute) => void;
}

export function ContactPage({ publicSettings, onNavigate }: ContactPageProps) {
  const { phone, email, address, emergencyPhone, mapEmbedUrl, note } =
    CLINIC_BRAND.contactMeta;

  const [fullName, setFullName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [validatedNote, setValidatedNote] = useState(false);

  function handleValidatePrototype(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (fullName.trim().length < 2) next.fullName = 'Please enter your full name.';
    if (!isValidEmail(contactEmail)) next.email = 'Please enter a valid email address.';
    if (contactPhone.trim() && contactPhone.trim().length < 7) {
      next.phone = 'Enter a complete phone number or leave this field blank.';
    }
    if (subject.trim().length < 3) next.subject = 'Please add a short subject.';
    if (message.trim().length < 10) next.message = 'Please share at least a brief message.';
    if (!privacyConsent) {
      next.privacy = 'Please confirm you acknowledge the privacy notice.';
    }
    setErrors(next);
    setValidatedNote(Object.keys(next).length === 0);
  }

  return (
    <div>
      <section className="max-w-7xl mx-auto px-5 sm:px-6 pt-12 pb-16 sm:pt-16 sm:pb-24 space-y-12">
        <div className="max-w-3xl space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              Contact &amp; Visit
            </p>
          </div>
          <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] [text-wrap:balance]">
            Reach out or plan your dental visit
          </h1>
          <p className="text-base text-[#596B70] leading-relaxed max-w-[60ch]">
            For real appointment inquiries and live slot availability checks, use our connected Appointment Booking page. Below you will also find clinic hours, locations, and a frontend-only inquiry form prototype.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Info Cards */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="space-y-3">
                <h2 className="font-editorial text-2xl text-[#103B3E] inline-flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-[#164E52]" strokeWidth={1.6} />
                  Clinic Location &amp; Contact
                </h2>
                <ul className="space-y-1.5 text-sm text-[#103B3E]">
                  {publicSettings.locations.map((loc) => (
                    <li key={loc}>{loc}</li>
                  ))}
                  {address ? <li className="text-[#596B70]">{address}</li> : null}
                </ul>
              </div>

              <div className="pt-5 border-t border-[#E4E9E5] space-y-2 text-sm">
                <p className="font-medium text-[#103B3E]">Direct Details</p>
                {phone || email || emergencyPhone ? (
                  <div className="space-y-1 text-[#596B70]">
                    {phone ? <p>Phone: {phone}</p> : null}
                    {email ? <p>Email: {email}</p> : null}
                    {emergencyPhone ? <p>Urgent line: {emergencyPhone}</p> : null}
                  </div>
                ) : (
                  <p className="text-[#596B70] leading-relaxed">{note}</p>
                )}
              </div>

              <div className="pt-5 border-t border-[#E4E9E5] space-y-3">
                <ClinicButton
                  fullWidth
                  onClick={() => onNavigate('/book-appointment')}
                >
                  Open Live Appointment Booking
                  <ArrowRight className="w-4 h-4" />
                </ClinicButton>
                <ClinicButton
                  fullWidth
                  variant="secondary"
                  onClick={() => onNavigate('/dental-emergency')}
                >
                  Dental Emergency Information
                </ClinicButton>
              </div>
            </div>

            <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 space-y-4">
              <h2 className="font-editorial text-2xl text-[#103B3E] inline-flex items-center gap-2">
                <Clock className="w-5 h-5 text-[#164E52]" strokeWidth={1.6} />
                Opening Hours
              </h2>
              <dl className="divide-y divide-[#E4E9E5] text-sm">
                {publicSettings.businessHours.map((h) => (
                  <div
                    key={h.day}
                    className="py-2.5 flex items-center justify-between gap-4"
                  >
                    <dt className="text-[#596B70]">{h.day}</dt>
                    <dd className="font-mono-data text-[#103B3E]">
                      {h.closed ? 'Closed' : `${h.open} – ${h.close}`}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-[#596B70]">
                Timezone: {publicSettings.defaultTimezone}
              </p>
            </div>
          </div>

          {/* Right: Contact Form Prototype + Map / Image */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="space-y-2">
                <h2 className="font-editorial text-3xl text-[#103B3E]">
                  General Inquiry Form
                </h2>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  Share a question about visiting our dental clinic. Validation runs in the browser; no message is transmitted from this form yet.
                </p>
              </div>

              <PrototypeFormNotice
                message="A dedicated general-contact backend endpoint is not connected. This form validates fields locally only and does not send or store messages. To submit a live inquiry backed by n8n and HubSpot, please use /book-appointment."
              />

              <form onSubmit={handleValidatePrototype} className="space-y-5" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    id="ct-name"
                    label="Full Name"
                    required
                    error={errors.fullName}
                  >
                    <DentalInput
                      id="ct-name"
                      value={fullName}
                      invalid={Boolean(errors.fullName)}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                    />
                  </FormField>

                  <FormField
                    id="ct-email"
                    label="Email Address"
                    required
                    error={errors.email}
                  >
                    <DentalInput
                      id="ct-email"
                      type="email"
                      value={contactEmail}
                      invalid={Boolean(errors.email)}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </FormField>

                  <FormField
                    id="ct-phone"
                    label="Phone Number"
                    error={errors.phone}
                  >
                    <DentalInput
                      id="ct-phone"
                      type="tel"
                      value={contactPhone}
                      invalid={Boolean(errors.phone)}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+1 555 000 0000"
                    />
                  </FormField>

                  <FormField
                    id="ct-subject"
                    label="Subject"
                    required
                    error={errors.subject}
                  >
                    <DentalInput
                      id="ct-subject"
                      value={subject}
                      invalid={Boolean(errors.subject)}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Question about an appointment"
                    />
                  </FormField>
                </div>

                <FormField
                  id="ct-msg"
                  label="Message"
                  required
                  hint="Please do not include sensitive medical history in this prototype form."
                  error={errors.message}
                >
                  <DentalTextarea
                    id="ct-msg"
                    rows={4}
                    value={message}
                    invalid={Boolean(errors.message)}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="How can our clinic team help you?"
                  />
                </FormField>

                <DentalCheckbox
                  id="ct-privacy"
                  checked={privacyConsent}
                  onChange={setPrivacyConsent}
                  error={errors.privacy}
                  label={
                    <>
                      I acknowledge the{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate('/privacy')}
                        className="text-[#164E52] underline underline-offset-2 cursor-pointer"
                      >
                        Privacy Policy
                      </button>{' '}
                      and understand this form is currently a non-submitting preview.
                    </>
                  }
                />

                {validatedNote ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      All fields passed client-side validation. Because no dedicated contact-form backend endpoint exists, your message was <strong>not</strong> submitted. Use{' '}
                      <button
                        type="button"
                        onClick={() => onNavigate('/book-appointment')}
                        className="font-semibold underline cursor-pointer"
                      >
                        /book-appointment
                      </button>{' '}
                      to send a live request to our team.
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <ClinicButton type="submit" variant="secondary">
                    Validate Form Preview
                  </ClinicButton>
                  <ClinicButton onClick={() => onNavigate('/book-appointment')}>
                    Book an Appointment Instead
                    <ArrowRight className="w-4 h-4" />
                  </ClinicButton>
                </div>
              </form>
            </div>

            {mapEmbedUrl ? (
              <div className="rounded-2xl overflow-hidden border border-[#E4E9E5] bg-white aspect-[16/9]">
                <iframe
                  title="Clinic location map"
                  src={mapEmbedUrl}
                  className="w-full h-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            ) : (
              <ClinicImage
                src={CLINIC_IMAGES.receptionInterior.src}
                alt={CLINIC_IMAGES.receptionInterior.alt}
                containerClassName="rounded-2xl aspect-[16/9] w-full border border-[#E4E9E5]"
                fallbackLabel="Clinic reception desk — map displays once a street address is configured"
              />
            )}
          </div>
        </div>
      </section>

      <EditorialCtaBanner onPrimary={() => onNavigate('/book-appointment')} />
    </div>
  );
}
