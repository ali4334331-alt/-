import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Search,
  ExternalLink,
  RotateCcw,
  Bell,
} from 'lucide-react';
import type {
  HomeworkSubmission,
  NotificationAttempt,
  SubmissionStatus,
  UserProfile,
} from '../types';
import { SUBJECT_OPTIONS } from '../types';
import {
  buildWhatsAppUrl,
  computeInboxStats,
  filterSubmissions,
  formatArabicDate,
  formatPhoneDisplay,
  getGradeLabel,
  getNotificationLabel,
  getStatusLabel,
  isValidPhoneNumber,
  normalizePhoneNumber,
} from '../utils/homeworkLogic';

interface TeacherPortalViewProps {
  submissions: HomeworkSubmission[];
  isSignedIn: boolean;
  userProfile: UserProfile | null;
  initialPhoneFilter?: string;
  onSignIn: () => void;
  onSaveTeacherProfile: (params: {
    displayName: string;
    teacherPhone: string;
    subject: string;
  }) => Promise<void>;
  onReviewSubmission: (params: {
    submissionId: string;
    status: 'verified' | 'needs_revision';
    score: number;
    maxScore: number;
    teacherNote: string;
  }) => Promise<void>;
  onResendWhatsApp: (
    submission: HomeworkSubmission
  ) => Promise<NotificationAttempt>;
}

export function TeacherPortalView({
  submissions,
  isSignedIn,
  userProfile,
  initialPhoneFilter = '',
  onSignIn,
  onSaveTeacherProfile,
  onReviewSubmission,
  onResendWhatsApp,
}: TeacherPortalViewProps) {
  const [phoneFilter, setPhoneFilter] = useState(
    initialPhoneFilter || userProfile?.teacherPhone || ''
  );
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNotificationsDrawer, setShowNotificationsDrawer] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftScore, setDraftScore] = useState<string>('0');
  const [draftNote, setDraftNote] = useState<string>('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<string>('');
  const [resendingId, setResendingId] = useState<string | null>(null);

  // Teacher profile registration form
  const [regName, setRegName] = useState(userProfile?.displayName || '');
  const [regPhone, setRegPhone] = useState(userProfile?.teacherPhone || '');
  const [regSubject, setRegSubject] = useState(userProfile?.subject || SUBJECT_OPTIONS[0]);
  const [regSaving, setRegSaving] = useState(false);
  const [regMessage, setRegMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (initialPhoneFilter) {
      setPhoneFilter(initialPhoneFilter);
    }
  }, [initialPhoneFilter]);

  useEffect(() => {
    if (userProfile) {
      setRegName(userProfile.displayName);
      setRegPhone(userProfile.teacherPhone);
      if (userProfile.subject) setRegSubject(userProfile.subject);
      if (userProfile.teacherPhone && !initialPhoneFilter) {
        setPhoneFilter(userProfile.teacherPhone);
      }
    }
  }, [userProfile, initialPhoneFilter]);

  const phoneScopedSubmissions = useMemo(
    () => filterSubmissions(submissions, { teacherPhone: phoneFilter }),
    [submissions, phoneFilter]
  );

  const stats = useMemo(
    () => computeInboxStats(phoneScopedSubmissions),
    [phoneScopedSubmissions]
  );

  const filteredSubmissions = useMemo(
    () =>
      filterSubmissions(submissions, {
        teacherPhone: phoneFilter,
        status: statusFilter,
        search: searchQuery,
      }),
    [submissions, phoneFilter, statusFilter, searchQuery]
  );

  const selectedSubmission = useMemo(() => {
    if (!selectedId) return filteredSubmissions[0] ?? null;
    return (
      filteredSubmissions.find((s) => s.id === selectedId) ??
      filteredSubmissions[0] ??
      null
    );
  }, [filteredSubmissions, selectedId]);

  useEffect(() => {
    if (selectedSubmission) {
      setDraftScore(String(selectedSubmission.score));
      setDraftNote(selectedSubmission.teacherNote || '');
      setReviewFeedback('');
    }
  }, [selectedSubmission?.id]);

  const handleRegisterTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegMessage(null);
    if (regName.trim().length < 2) {
      setRegMessage({ type: 'err', text: 'يرجى كتابة اسم المستر.' });
      return;
    }
    if (!isValidPhoneNumber(regPhone)) {
      setRegMessage({ type: 'err', text: 'يرجى إدخال رقم واتساب صحيح.' });
      return;
    }
    setRegSaving(true);
    try {
      await onSaveTeacherProfile({
        displayName: regName.trim(),
        teacherPhone: normalizePhoneNumber(regPhone),
        subject: regSubject,
      });
      setPhoneFilter(normalizePhoneNumber(regPhone));
      setRegMessage({
        type: 'ok',
        text: 'تم حفظ رقم واتساب المستر وربطه بحسابك بنجاح.',
      });
    } catch (err) {
      setRegMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذّر حفظ رقم المستر.',
      });
    } finally {
      setRegSaving(false);
    }
  };

  const handleDecision = async (nextStatus: 'verified' | 'needs_revision') => {
    if (!selectedSubmission || selectedSubmission.status === 'verified') return;
    const parsedScore = Number(draftScore);
    if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > selectedSubmission.maxScore) {
      setReviewFeedback(`يرجى إدخال درجة بين 0 و ${selectedSubmission.maxScore}.`);
      return;
    }
    setReviewSaving(true);
    setReviewFeedback('');
    try {
      await onReviewSubmission({
        submissionId: selectedSubmission.id,
        status: nextStatus,
        score: parsedScore,
        maxScore: selectedSubmission.maxScore,
        teacherNote: draftNote,
      });
      setReviewFeedback(
        nextStatus === 'verified'
          ? 'تم اعتماد الدرجة وتأكيد الواجب بنجاح.'
          : 'تم إرسال طلب إعادة المراجعة للطالب.'
      );
    } catch (err) {
      setReviewFeedback(
        err instanceof Error ? err.message : 'تعذّر حفظ المراجعة. يرجى إعادة المحاولة.'
      );
    } finally {
      setReviewSaving(false);
    }
  };

  const handleResend = async (sub: HomeworkSubmission) => {
    setResendingId(sub.id);
    try {
      const attempt = await onResendWhatsApp(sub);
      setReviewFeedback(attempt.detail);
    } finally {
      setResendingId(null);
    }
  };

  const livePercentage = selectedSubmission
    ? Math.round(
        (Math.max(0, Math.min(selectedSubmission.maxScore, Number(draftScore) || 0)) /
          Math.max(1, selectedSubmission.maxScore)) *
          100
      )
    : 0;

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Top Heading + Notification Log Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 mb-1">
            بوابة المستر لتأكيد الواجبات
          </h1>
          <p className="text-sm text-slate-600">
            استعرض الواجبات المرسلة إلى رقمك، راجع التصحيح المبدئي، واعتمد الدرجة النهائية.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNotificationsDrawer((prev) => !prev)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Bell className="w-4 h-4 text-[#0F766E]" aria-hidden="true" />
          سجل إشعارات واتساب ({phoneScopedSubmissions.length})
        </button>
      </div>

      {/* Teacher Phone Registration / Sign-in Strip */}
      {isSignedIn ? (
        <form
          onSubmit={handleRegisterTeacher}
          className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
        >
          <div className="md:col-span-3">
            <label htmlFor="reg-teacher-name" className="block text-xs font-medium text-slate-700 mb-1">
              اسم المستر
            </label>
            <input
              id="reg-teacher-name"
              type="text"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="مثال: أ. محمد سمير"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="reg-teacher-phone" className="block text-xs font-medium text-slate-700 mb-1">
              رقم واتساب المستر المسجّل
            </label>
            <input
              id="reg-teacher-phone"
              type="tel"
              dir={regPhone ? 'ltr' : 'rtl'}
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
              placeholder="01012345678"
              className="w-full px-3 py-2 text-sm text-right font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="reg-teacher-subject" className="block text-xs font-medium text-slate-700 mb-1">
              التخصص / المادة
            </label>
            <select
              id="reg-teacher-subject"
              value={regSubject}
              onChange={(e) => setRegSubject(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            >
              {SUBJECT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={regSaving}
              className="w-full px-4 py-2 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors"
            >
              {regSaving ? 'جاري الحفظ...' : 'حفظ وربط الرقم'}
            </button>
          </div>
          {regMessage && (
            <p
              className={`md:col-span-12 text-xs ${
                regMessage.type === 'ok' ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {regMessage.text}
            </p>
          )}
        </form>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            أنت تتصفح النماذج المحلية والتجريبية حالياً. سجّل الدخول بحساب Google لربط رقم واتساب المستر واستقبال واجبات الطلاب من أي جهاز.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0"
          >
            ربط رقم المستر عبر Google
          </button>
        </div>
      )}

      {/* Clean Unboxed KPI Strip */}
      <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px">
        <div className="bg-white p-5">
          <div className="text-xs text-slate-500 mb-1">بانتظار التأكيد</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.pending}
          </div>
        </div>
        <div className="bg-white p-5">
          <div className="text-xs text-slate-500 mb-1">تم التأكيد</div>
          <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {stats.verified}
          </div>
        </div>
        <div className="bg-white p-5">
          <div className="text-xs text-slate-500 mb-1">يحتاج مراجعة</div>
          <div className="font-mono text-2xl font-bold text-rose-700 tabular-nums">
            {stats.needsRevision}
          </div>
        </div>
        <div className="bg-white p-5">
          <div className="text-xs text-slate-500 mb-1">متوسط الدرجات</div>
          <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            <span dir="ltr">{stats.averagePercentage}%</span>
          </div>
        </div>
      </div>

      {/* WhatsApp Notifications Log */}
      {showNotificationsDrawer && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              سجل إشعارات واتساب المرسلة لرقم المستر
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              المُرسل تلقائياً: {stats.notificationsSent} من {stats.total}
            </span>
          </div>
          {phoneScopedSubmissions.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              لا توجد إشعارات مطابقة لهذا الرقم حتى الآن.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {phoneScopedSubmissions.map((sub) => (
                <div
                  key={sub.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-medium text-slate-900">{sub.studentName}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="font-mono tabular-nums text-slate-600" dir="ltr">
                      {formatPhoneDisplay(sub.teacherPhone)}
                    </span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="text-slate-500">{formatArabicDate(sub.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-medium ${
                        sub.notificationStatus === 'sent'
                          ? 'text-emerald-700'
                          : sub.notificationStatus === 'failed'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {getNotificationLabel(sub.notificationStatus)}
                    </span>
                    <button
                      type="button"
                      disabled={resendingId === sub.id}
                      onClick={() => handleResend(sub)}
                      className="text-[#0F766E] hover:underline whitespace-nowrap"
                    >
                      {resendingId === sub.id ? 'جاري...' : 'إعادة إرسال'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="تصفية الواجبات حسب الحالة"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg max-w-full"
        >
          {(
            [
              { id: 'all', label: `الكل (${stats.total})` },
              { id: 'pending_review', label: `بانتظار التأكيد (${stats.pending})` },
              { id: 'verified', label: `تم التأكيد (${stats.verified})` },
              { id: 'needs_revision', label: `يحتاج مراجعة (${stats.needsRevision})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم الطالب..."
              aria-label="ابحث باسم الطالب أو الواجب"
              className="w-full sm:w-52 pr-9 pl-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
            />
          </div>

          <input
            type="tel"
            dir={phoneFilter ? 'ltr' : 'rtl'}
            value={phoneFilter}
            onChange={(e) => setPhoneFilter(e.target.value)}
            placeholder="تصفية برقم المستر"
            aria-label="تصفية حسب رقم المستر"
            className="w-full sm:w-44 px-3 py-2 text-xs text-right tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
          />
        </div>
      </div>

      {/* Master-Detail Review Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* List Column */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {filteredSubmissions.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-800 mb-1">
                لا توجد واجبات مطابقة
              </p>
              <p className="text-xs text-slate-500">
                جرّب تغيير البحث أو إزالة رقم التصفية لعرض جميع الواجبات.
              </p>
            </div>
          ) : (
            filteredSubmissions.map((sub) => {
              const isSelected = selectedSubmission?.id === sub.id;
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
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedId(sub.id)}
                  className={`w-full text-right p-4 transition-colors block ${
                    isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 mb-1">
                    <span className="text-sm font-semibold text-slate-900">
                      {sub.studentName}
                    </span>
                    <span
                      className="font-mono text-sm font-semibold text-slate-900 tabular-nums shrink-0"
                      dir="ltr"
                    >
                      {sub.score}/{sub.maxScore}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mb-2 truncate">
                    {sub.subject} · {sub.homeworkTitle}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span className={`inline-flex items-center gap-1 font-medium ${statusColor}`}>
                      <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      {getStatusLabel(sub.status)}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-500">{formatArabicDate(sub.createdAt)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detail Review Column */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 min-h-[460px]">
          {!selectedSubmission ? (
            <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center text-slate-500">
              <p className="text-sm font-medium text-slate-800 mb-1">
                اختر واجباً من القائمة للمراجعة
              </p>
              <p className="text-xs">
                يمكنك مراجعة إجابات الطالب وتعديل الدرجة ثم اعتمادها وإرسال النتيجة على واتساب.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mb-1">
                    <span>{selectedSubmission.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums" dir="ltr">
                      {formatPhoneDisplay(selectedSubmission.teacherPhone)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{getStatusLabel(selectedSubmission.status)}</span>
                    {selectedSubmission.isDemo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>نموذج تجريبي</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-xl font-semibold text-slate-900">
                    {selectedSubmission.studentName}
                  </h2>
                  <p className="text-sm text-slate-600">{selectedSubmission.homeworkTitle}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={resendingId === selectedSubmission.id}
                    onClick={() => handleResend(selectedSubmission)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    إشعار واتساب
                  </button>
                  <a
                    href={buildWhatsAppUrl(selectedSubmission.teacherPhone, selectedSubmission)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F766E] border border-teal-200 bg-teal-50/50 rounded-lg hover:bg-teal-50 transition-colors whitespace-nowrap"
                  >
                    فتح واتساب
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>

              {selectedSubmission.imagePreviewUrl && (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                  <img
                    src={selectedSubmission.imagePreviewUrl}
                    alt={`صورة واجب الطالب ${selectedSubmission.studentName}`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-72 object-contain bg-slate-100"
                  />
                </div>
              )}

              {/* Questions inspection */}
              <div>
                <h3 className="text-xs font-medium text-slate-500 pb-2 border-b border-slate-200">
                  التصحيح المبدئي ({selectedSubmission.questions.length} أسئلة)
                </h3>
                <div className="divide-y divide-slate-100">
                  {selectedSubmission.questions.map((q) => {
                    const QIcon =
                      q.status === 'correct'
                        ? CheckCircle2
                        : q.status === 'partial'
                        ? AlertTriangle
                        : XCircle;
                    const qColor =
                      q.status === 'correct'
                        ? 'text-emerald-700'
                        : q.status === 'partial'
                        ? 'text-amber-700'
                        : 'text-rose-700';
                    return (
                      <div key={q.number} className="py-3.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2 min-w-0">
                            <QIcon className={`w-4 h-4 shrink-0 mt-0.5 ${qColor}`} aria-hidden="true" />
                            <p className="text-sm font-medium text-slate-900" dir="auto">
                              {q.number}. {q.questionText}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums shrink-0" dir="ltr">
                            {q.earnedPoints}/{q.maxPoints}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 pr-6 space-y-1">
                          <div>
                            إجابة الطالب: <span className="text-slate-900 font-medium" dir="auto">{q.studentAnswer}</span>
                            {' · '}
                            الصحيحة: <span className="text-slate-900 font-medium" dir="auto">{q.correctAnswer}</span>
                          </div>
                          {q.explanation && <p className="text-slate-500">{q.explanation}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Teacher Final Score & Verification Controls */}
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div>
                    <label
                      htmlFor="teacher-final-score"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      الدرجة النهائية (من {selectedSubmission.maxScore})
                    </label>
                    <input
                      id="teacher-final-score"
                      type="number"
                      step="0.5"
                      min={0}
                      max={selectedSubmission.maxScore}
                      disabled={selectedSubmission.status === 'verified'}
                      value={draftScore}
                      onChange={(e) => setDraftScore(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                    />
                  </div>
                  <div className="sm:col-span-2 text-xs text-slate-600 pb-2 tabular-nums">
                    التقدير المحسوب: <strong className="text-slate-900">{livePercentage}% · {getGradeLabel(livePercentage)}</strong>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="teacher-note-input"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    ملاحظة المستر للطالب
                  </label>
                  <textarea
                    id="teacher-note-input"
                    rows={3}
                    disabled={selectedSubmission.status === 'verified'}
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    placeholder="اكتب تعليقاً أو تشجيعاً للطالب..."
                    maxLength={1000}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  />
                </div>

                {reviewFeedback && (
                  <p role="status" className="text-xs font-medium text-[#0F766E]">
                    {reviewFeedback}
                  </p>
                )}

                {selectedSubmission.status === 'verified' ? (
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 rounded-lg px-4 py-3">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    تم تأكيد الدرجة واعتماد هذا الواجب نهائياً.
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={reviewSaving}
                      onClick={() => handleDecision('verified')}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors"
                    >
                      {reviewSaving ? 'جاري الحفظ...' : 'تأكيد الدرجة واعتماد الواجب'}
                    </button>
                    <button
                      type="button"
                      disabled={reviewSaving}
                      onClick={() => handleDecision('needs_revision')}
                      className="px-5 py-2.5 text-sm font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 disabled:opacity-60 transition-colors"
                    >
                      طلب إعادة مراجعة
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
