import { CheckCircle2, Clock, AlertTriangle, ExternalLink, Trash2 } from 'lucide-react';
import type { HomeworkSubmission } from '../types';
import {
  buildWhatsAppUrl,
  formatArabicDate,
  formatPhoneDisplay,
  getNotificationLabel,
  getStatusLabel,
} from '../utils/homeworkLogic';

interface StudentHistoryViewProps {
  submissions: HomeworkSubmission[];
  onOpenTeacherPortal: (phone?: string) => void;
  onStartNew: () => void;
  onDeletePending: (submission: HomeworkSubmission) => void;
}

export function StudentHistoryView({
  submissions,
  onOpenTeacherPortal,
  onStartNew,
  onDeletePending,
}: StudentHistoryViewProps) {
  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 mb-1">
            سجل الواجبات المرسلة
          </h1>
          <p className="text-sm text-slate-600">
            تابع حالة كل واجب أرسلته للمستر، والدرجة المعتمدة، وحالة إشعار واتساب.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartNew}
          className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0"
        >
          رفع واجب جديد
        </button>
      </div>

      {submissions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <p className="text-base font-medium text-slate-900 mb-2">
            لا توجد واجبات مرسلة بعد
          </p>
          <p className="text-sm text-slate-600 mb-6">
            ارفع صورة أول واجب ليتم تصحيحه وإرسال إشعار تلقائي إلى رقم المستر.
          </p>
          <button
            type="button"
            onClick={onStartNew}
            className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] transition-colors"
          >
            ابدأ تصحيح الواجب الآن
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {submissions.map((sub) => {
            const StatusIcon =
              sub.status === 'verified'
                ? CheckCircle2
                : sub.status === 'needs_revision'
                ? AlertTriangle
                : Clock;
            const statusColor =
              sub.status === 'verified'
                ? 'text-emerald-700'
                : sub.status === 'needs_revision'
                ? 'text-rose-700'
                : 'text-amber-700';

            return (
              <article
                key={sub.id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mb-1.5">
                    <span>{sub.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums" dir="ltr">
                      {formatPhoneDisplay(sub.teacherPhone)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatArabicDate(sub.createdAt)}</span>
                    {sub.isDemo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>نموذج تجريبي</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-slate-900 mb-1">
                    {sub.studentName} — {sub.homeworkTitle}
                  </h2>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className={`inline-flex items-center gap-1.5 font-medium ${statusColor}`}>
                      <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      {getStatusLabel(sub.status)}
                    </span>
                    <span className="text-slate-500">
                      {getNotificationLabel(sub.notificationStatus)}
                    </span>
                  </div>
                  {sub.teacherNote && (
                    <p className="mt-2.5 text-sm text-slate-700 bg-slate-50 rounded-lg px-3.5 py-2 border border-slate-200/80">
                      ملاحظة المستر: {sub.teacherNote}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-left sm:text-center min-w-[78px]">
                    <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums" dir="ltr">
                      {sub.score} / {sub.maxScore}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {sub.percentage}% · {sub.gradeLabel}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <a
                      href={buildWhatsAppUrl(sub.teacherPhone, sub)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`إرسال واجب ${sub.studentName} على واتساب`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      واتساب
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onOpenTeacherPortal(sub.teacherPhone)}
                      className="px-3 py-2 text-xs font-medium text-[#0F766E] border border-teal-200 bg-teal-50/50 rounded-lg hover:bg-teal-50 transition-colors whitespace-nowrap"
                    >
                      عرض عند المستر
                    </button>
                    {sub.status === 'pending_review' && (
                      <button
                        type="button"
                        onClick={() => onDeletePending(sub)}
                        aria-label={`حذف واجب ${sub.studentName}`}
                        className="p-2 text-slate-400 hover:text-rose-700 rounded-lg hover:bg-rose-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
