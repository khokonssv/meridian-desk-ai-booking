import { AlertTriangle, ArrowRight, PhoneCall } from 'lucide-react';
import {
  CLINIC_BRAND,
  type PublicRoute,
} from '../../data/clinicContent';
import {
  ClinicButton,
  EditorialCtaBanner,
} from '../../components/clinic/ClinicPrimitives';

interface DentalEmergencyPageProps {
  onNavigate: (route: PublicRoute) => void;
}

export function DentalEmergencyPage({ onNavigate }: DentalEmergencyPageProps) {
  const { emergencyPhone, phone } = CLINIC_BRAND.contactMeta;

  return (
    <div>
      <section className="max-w-4xl mx-auto px-5 sm:px-6 py-12 sm:py-20 space-y-10">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              Urgent Dental Information
            </p>
          </div>
          <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] [text-wrap:balance]">
            Dental emergency guidance
          </h1>
          <p className="text-base text-[#596B70] leading-relaxed">
            Unexpected dental discomfort, broken teeth, or lost restorations should be evaluated promptly by a dental professional.
          </p>
        </div>

        {/* Critical Disclaimer */}
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3.5">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-sm text-amber-950 leading-relaxed">
            <p className="font-semibold">
              Important Medical &amp; Emergency Disclaimer
            </p>
            <p>
              This website is <strong>not</strong> an emergency medical service. Neither online forms nor the automated AI assistant can assess, triage, diagnose, or treat dental or medical emergencies.
            </p>
            <p>
              If you are experiencing a potentially life-threatening emergency—such as difficulty breathing or swallowing, severe facial swelling, uncontrolled bleeding, or head/jaw trauma—contact your local emergency services or go to the nearest hospital emergency department immediately.
            </p>
          </div>
        </div>

        {/* Clinic Urgent Contact Placeholder */}
        <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="font-editorial text-2xl sm:text-3xl text-[#103B3E] inline-flex items-center gap-2.5">
              <PhoneCall className="w-5 h-5 text-[#164E52]" strokeWidth={1.6} />
              Urgent Clinic Contact
            </h2>
            {emergencyPhone || phone ? (
              <p className="text-sm text-[#103B3E]">
                Direct line: <span className="font-semibold">{emergencyPhone || phone}</span>
              </p>
            ) : (
              <p className="text-sm text-[#596B70] leading-relaxed">
                No verified emergency clinic telephone number has been configured yet. Add your clinic’s direct urgent contact line in <span className="font-mono-data text-xs">src/data/clinicContent.ts</span> before publishing.
              </p>
            )}
          </div>

          <div className="pt-5 border-t border-[#E4E9E5] space-y-3 text-sm text-[#596B70] leading-relaxed">
            <h3 className="font-editorial text-xl text-[#103B3E]">
              Requesting an urgent non-life-threatening visit
            </h3>
            <p>
              For urgent but non-life-threatening concerns (such as a mild chip, loose crown, or persistent toothache), you may submit an appointment request online so the team can review availability. Always note that an online submission does not confirm an immediate appointment.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <ClinicButton onClick={() => onNavigate('/book-appointment')}>
              Request Urgent Appointment
              <ArrowRight className="w-4 h-4" />
            </ClinicButton>
            <ClinicButton
              variant="secondary"
              onClick={() => onNavigate('/contact')}
            >
              Clinic Hours &amp; Location
            </ClinicButton>
          </div>
        </div>
      </section>

      <EditorialCtaBanner onPrimary={() => onNavigate('/book-appointment')} />
    </div>
  );
}
