import { useState } from 'react';
import { FileText, X, Loader2, ExternalLink, CheckCircle2, AlertCircle } from 'lucide-react';
import { clearCachedAccessToken, requestGoogleDocsAccessToken } from '../lib/firebase';
import {
  createFeaturesGoogleDoc,
  MERIDIAN_DESK_FEATURES,
  type CreatedGoogleDoc,
} from '../lib/exportFeaturesToDocs';

interface Props {
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function ExportFeaturesDocButton({ onToast }: Props) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('Meridian Desk — Complete Feature List');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [createdDoc, setCreatedDoc] = useState<CreatedGoogleDoc | null>(null);

  const totalItems = MERIDIAN_DESK_FEATURES.reduce((sum, sec) => sum + sec.items.length, 0);

  async function handleConfirmExport() {
    if (exporting) return;
    setExporting(true);
    setError('');
    setCreatedDoc(null);

    try {
      let token = await requestGoogleDocsAccessToken();
      try {
        const doc = await createFeaturesGoogleDoc(token, title);
        setCreatedDoc(doc);
        onToast('success', 'Google Doc created', doc.title);
      } catch (err) {
        if (err instanceof Error && err.message === 'UNAUTHORIZED') {
          clearCachedAccessToken();
          token = await requestGoogleDocsAccessToken();
          const doc = await createFeaturesGoogleDoc(token, title);
          setCreatedDoc(doc);
          onToast('success', 'Google Doc created', doc.title);
        } else {
          throw err;
        }
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to create Google Docs document. Please try again.';
      setError(message);
      onToast('error', 'Export failed', message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError('');
          setCreatedDoc(null);
          setOpen(true);
        }}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <FileText className="w-3.5 h-3.5" />
        Export to Docs
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Export App Features to Google Docs
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {MERIDIAN_DESK_FEATURES.length} sections · {totalItems} features
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {createdDoc ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-emerald-900">
                        Google Doc created successfully
                      </p>
                      <p className="text-xs text-emerald-800">{createdDoc.title}</p>
                    </div>
                  </div>
                  <a
                    href={createdDoc.documentUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 transition-colors"
                  >
                    Open in Google Docs
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="gdoc-title"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      New Google Doc Title
                    </label>
                    <input
                      id="gdoc-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={140}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>

                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    Confirming will create a brand-new document in your Google Docs account
                    containing all features listed below. Existing documents will not be modified.
                  </p>

                  <div className="space-y-4">
                    {MERIDIAN_DESK_FEATURES.map((section) => (
                      <div key={section.heading} className="space-y-1.5">
                        <h3 className="text-xs font-semibold text-slate-900">{section.heading}</h3>
                        <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600">
                          {section.items.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {error ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : null}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {createdDoc ? 'Close' : 'Cancel'}
              </button>
              {!createdDoc ? (
                <button
                  type="button"
                  disabled={exporting || !title.trim()}
                  onClick={() => void handleConfirmExport()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                  Confirm &amp; Create Google Doc
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
