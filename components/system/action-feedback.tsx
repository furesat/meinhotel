import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";

export type FeedbackParams = { error?: string | string[]; notice?: string | string[] };

const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);

/**
 * Shows what a server action sent back with ?error= / ?notice=. Without it a
 * refused action looks exactly like one that worked.
 */
export async function ActionFeedback({ params }: { params: FeedbackParams }) {
  const language = await getAppLanguage();
  const error = translateActionMessage(first(params.error), language);
  const notice = translateActionMessage(first(params.notice), language);
  if (!error && !notice) return null;
  return error ? (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
  ) : (
    <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>
  );
}
