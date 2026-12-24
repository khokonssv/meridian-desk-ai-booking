import { ArrowLeft } from 'lucide-react';
import type { PublicRoute } from '../../data/clinicContent';

interface LegalPageProps {
  type: 'privacy' | 'terms';
  clinicName: string;
  onNavigate: (route: PublicRoute) => void;
}

export function LegalPage({ type, clinicName, onNavigate }: LegalPageProps) {
  const isPrivacy = type === 'privacy';
  return (
    <section className="max-w-3xl mx-auto px-5 sm:px-6 py-12 sm:py-20 space-y-8">
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#596B70] hover:text-[#103B3E] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Home
      </button>

      <div className="space-y-3">
        <p className="text-xs font-medium tracking-[0.06em] text-[#C4A46B]">
          Editable Legal Placeholder
        </p>
        <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E]">
          {isPrivacy ? 'Privacy Policy' : 'Terms & Conditions'}
        </h1>
        <p className="text-sm text-[#596B70]">
          {clinicName} · Replace this placeholder with counsel-reviewed policy text before publishing.
        </p>
      </div>

      <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 space-y-5 text-sm text-[#596B70] leading-relaxed">
        {isPrivacy ? (
          <>
            <p>
              This placeholder Privacy Policy page is provided so your clinic can publish clear disclosures covering appointment inquiry details, consent-based follow-up emails, and third-party automation services used by your practice.
            </p>
            <p>
              Note: Frontend-only contact and new-patient intake prototypes on this site do not submit or store sensitive medical history. Do not claim specific regulatory compliance (such as HIPAA) until independently verified by qualified legal counsel.
            </p>
          </>
        ) : (
          <>
            <p>
              This placeholder Terms &amp; Conditions page outlines where your dental clinic should publish appointment request rules, cancellation notice policies, educational content disclaimers, and limitations regarding online scheduling.
            </p>
            <p>
              Content across this website is provided for general informational purposes only and does not constitute dental advice, diagnosis, or guaranteed clinical outcomes.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
