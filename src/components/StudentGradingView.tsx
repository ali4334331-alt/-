import { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Copy,
  ExternalLink,
  AlertCircle,
  AlertTriangle,
  XCircle,
  RotateCcw,
  Loader2,
  Send,
  FileText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  GradeApiResponse,
  HomeworkSubmission,
  NotificationAttempt,
} from '../types';
import { SUBJECT_OPTIONS } from '../types';
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  computeGradeSummary,
  formatPhoneDisplay,
  generateSubmissionId,
  normalizePhoneNumber,
  validateSubmissionInput,
  type SubmissionValidationErrors,
} from '../utils/homeworkLogic';
import { HERO_IMAGE_PATH, SAMPLE_HOMEWORK_IMAGE_PATH } from '../data/seedSubmissions';
import { HowItWorksSection } from './HowItWorksSection';

interface StudentGradingViewProps {
  currentUserId: string;
  isSignedIn: boolean;
  defaultTeacherPhone?: string;
  onSubmissionCreated: (
    submission: HomeworkSubmission,
    notification: NotificationAttempt
  ) => Promise<void>;
  onNotificationUpdated: (
    submissionId: string,
    attempt: NotificationAttempt
  ) => Promise<void>;
  onOpenTeacherPortal: (teacherPhone?: string) => void;
}

type GradingStage = 'idle' | 'grading' | 'notifying' | 'done' | 'error';

export function StudentGradingView({
  currentUserId,
  isSignedIn,
  defaultTeacherPhone = '',
  onSubmissionCreated,
  onNotificationUpdated,
  onOpenTeacherPortal,
}: StudentGradingViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const formSectionRef = useRef<HTMLElement | null>(null);

  const [studentName, setStudentName] = useState('');
  const [teacherPhone, setTeacherPhone] = useState(defaultTeacherPhone);
  const [subject, setSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [homeworkTitle, setHomeworkTitle] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string>('image/jpeg');
  const [imageFileName, setImageFileName] = useState<string>('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [errors, setErrors] = useState<SubmissionValidationErrors>({});
  const [stage, setStage] = useState<GradingStage>('idle');
  const [apiError, setApiError] = useState<string>('');
  const [result, setResult] = useState<HomeworkSubmission | null>(null);
  const [notificationAttempt, setNotificationAttempt] = useState<NotificationAttempt | null>(null);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [showMessagePreview, setShowMessagePreview] = useState(false);
  const [retryingNotify, setRetryingNotify] = useState(false);

  const readFileAsDataUrl = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setErrors((prev) => ({
        ...prev,
        image: 'يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP).',
      }));
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setErrors((prev) => ({
        ...prev,
        image: 'حجم الصورة كبير جداً. الحد الأقصى 30 ميجابايت.',
      }));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      setImageDataUrl(dataUrl);
      setImageMimeType(file.type || 'image/jpeg');
      setImageFileName(file.name);
      setErrors((prev) => ({ ...prev, image: undefined }));
    };
    reader.onerror = () => {
      setErrors((prev) => ({ ...prev, image: 'تعذّر قراءة الصورة. يرجى المحاولة مجدداً.' }));
    };
    reader.readAsDataURL(file);
  };

  const handleLoadSampleImage = async () => {
    setApiError('');
    try {
      const res = await fetch(SAMPLE_HOMEWORK_IMAGE_PATH);
      if (!res.ok) throw new Error('تعذّر تحميل نموذج الورقة.');
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onload = () => {
        setImageDataUrl(String(reader.result ?? ''));
        setImageMimeType(blob.type || 'image/jpeg');
        setImageFileName('sample-math-homework.jpg');
        if (!homeworkTitle.trim()) {
          setHomeworkTitle('واجب المعادلات الجبرية');
        }
        setSubject('رياضيات');
        setErrors((prev) => ({ ...prev, image: undefined }));
      };
      reader.readAsDataURL(blob);
    } catch {
      setErrors((prev) => ({
        ...prev,
        image: 'تعذّر تحميل صورة النموذج التجريبي. يمكنك رفع صورة من جهازك.',
      }));
    }
  };

  const dispatchWhatsAppNotification = async (
    submission: HomeworkSubmission
  ): Promise<NotificationAttempt> => {
    const correctCount = submission.questions.filter((q) => q.status === 'correct').length;
    const fallbackUrl = buildWhatsAppUrl(submission.teacherPhone, submission);
    const preview = buildWhatsAppMessage(submission);

    try {
      const res = await fetch('/api/notify-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teacherPhone: submission.teacherPhone,
          studentName: submission.studentName,
          subject: submission.subject,
          homeworkTitle: submission.homeworkTitle,
          score: submission.score,
          maxScore: submission.maxScore,
          percentage: submission.percentage,
          gradeLabel: submission.gradeLabel,
          overallFeedback: submission.overallFeedback,
          questionCount: submission.questions.length,
          correctCount,
        }),
      });
      const data = await res.json();

      if (data.status === 'sent') {
        return {
          status: 'sent',
          channel: 'cloud_api',
          teacherPhone: data.teacherPhone || submission.teacherPhone,
          messageId: String(data.messageId || ''),
          messagePreview: String(data.messagePreview || preview),
          fallbackUrl: String(data.fallbackUrl || fallbackUrl),
          detail: String(data.detail || 'تم إرسال إشعار واتساب تلقائياً إلى رقم المدرس.'),
          attemptedAt: String(data.attemptedAt || new Date().toISOString()),
        };
      }

      if (data.status === 'not_configured') {
        return {
          status: 'not_configured',
          channel: 'wa_link',
          teacherPhone: data.teacherPhone || submission.teacherPhone,
          messageId: '',
          messagePreview: String(data.messagePreview || preview),
          fallbackUrl: String(data.fallbackUrl || fallbackUrl),
          detail: String(
            data.detail ||
              'تم تجهيز رسالة الإشعار تلقائياً لرقم واتساب المدرس.'
          ),
          attemptedAt: String(data.attemptedAt || new Date().toISOString()),
        };
      }

      return {
        status: 'failed',
        channel: 'wa_link',
        teacherPhone: data.teacherPhone || submission.teacherPhone,
        messageId: '',
        messagePreview: String(data.messagePreview || preview),
        fallbackUrl: String(data.fallbackUrl || fallbackUrl),
        detail: String(data.error || 'تعذّر إرسال إشعار واتساب تلقائياً.'),
        error: String(data.error || ''),
        attemptedAt: String(data.attemptedAt || new Date().toISOString()),
      };
    } catch {
      return {
        status: 'failed',
        channel: 'wa_link',
        teacherPhone: submission.teacherPhone,
        messageId: '',
        messagePreview: preview,
        fallbackUrl,
        detail: 'تعذّر الاتصال بخدمة إشعارات واتساب حالياً. يمكنك الإرسال بالزر السريع أدناه.',
        attemptedAt: new Date().toISOString(),
      };
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiError('');

    const validation = validateSubmissionInput({
      studentName,
      teacherPhone,
      homeworkTitle,
      hasImage: Boolean(imageDataUrl),
    });

    setErrors(validation);
    if (Object.keys(validation).length > 0 || !imageDataUrl) {
      return;
    }

    setStage('grading');
    setResult(null);
    setNotificationAttempt(null);

    try {
      const gradeRes = await fetch('/api/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: studentName.trim(),
          subject,
          homeworkTitle: homeworkTitle.trim(),
          imageBase64: imageDataUrl,
          mimeType: imageMimeType,
        }),
      });

      const gradeData = (await gradeRes.json()) as GradeApiResponse;
      if (!gradeRes.ok || gradeData.error) {
        throw new Error(gradeData.error || 'تعذّر تصحيح الواجب حالياً. يرجى إعادة المحاولة.');
      }

      if (!gradeData.isReadableHomework || gradeData.questions.length === 0) {
        setStage('error');
        setApiError(
          gradeData.overallFeedback ||
            'لم نتمكن من قراءة الأسئلة بوضوح من هذه الصورة. حاول التصوير في إضاءة أفضل وبشكل مباشر.'
        );
        return;
      }

      const summary = computeGradeSummary(gradeData.questions);
      const normalizedPhone = normalizePhoneNumber(teacherPhone);
      const now = new Date().toISOString();

      const newSubmission: HomeworkSubmission = {
        id: generateSubmissionId(),
        studentUid: currentUserId || 'local_student',
        studentName: studentName.trim(),
        teacherPhone: normalizedPhone,
        teacherUid: '',
        subject: subject === 'مادة أخرى' ? gradeData.subjectDetected || 'عام' : subject,
        homeworkTitle: homeworkTitle.trim() || `واجب ${gradeData.subjectDetected || subject}`,
        score: summary.score,
        maxScore: summary.maxScore,
        percentage: summary.percentage,
        gradeLabel: summary.gradeLabel,
        overallFeedback: gradeData.overallFeedback,
        teacherNote: '',
        status: 'pending_review',
        questions: gradeData.questions,
        hasImage: true,
        imagePreviewUrl: imageDataUrl,
        notificationStatus: 'pending',
        notificationMessageId: '',
        isDemo: !isSignedIn,
        createdAt: now,
        updatedAt: now,
      };

      setResult(newSubmission);
      setStage('notifying');

      // Automatically trigger WhatsApp notification immediately after grading completes
      const attempt = await dispatchWhatsAppNotification(newSubmission);
      setNotificationAttempt(attempt);

      const finalizedSubmission: HomeworkSubmission = {
        ...newSubmission,
        notificationStatus: attempt.status,
        notificationMessageId: attempt.messageId,
        notificationDetail: attempt.detail,
        notificationPreview: attempt.messagePreview,
      };

      setResult(finalizedSubmission);
      await onSubmissionCreated(finalizedSubmission, attempt);
      setStage('done');
    } catch (err) {
      setStage('error');
      setApiError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء التصحيح. يرجى المحاولة مرة أخرى.'
      );
    }
  };

  const handleRetryNotification = async () => {
    if (!result) return;
    setRetryingNotify(true);
    const attempt = await dispatchWhatsAppNotification(result);
    setNotificationAttempt(attempt);
    setResult((prev) =>
      prev
        ? {
            ...prev,
            notificationStatus: attempt.status,
            notificationMessageId: attempt.messageId,
            notificationDetail: attempt.detail,
            notificationPreview: attempt.messagePreview,
          }
        : prev
    );
    await onNotificationUpdated(result.id, attempt);
    setRetryingNotify(false);
  };

  const handleCopyMessage = async () => {
    if (!result) return;
    const text = notificationAttempt?.messagePreview || buildWhatsAppMessage(result);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 2200);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const handleReset = () => {
    setImageDataUrl(null);
    setImageFileName('');
    setHomeworkTitle('');
    setResult(null);
    setNotificationAttempt(null);
    setStage('idle');
    setApiError('');
    setErrors({});
    setShowMessagePreview(false);
  };

  const scrollToForm = () => {
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const summary = result ? computeGradeSummary(result.questions) : null;

  return (
    <div>
      {/* Compact Editorial Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-10 lg:pt-12 lg:pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#0F766E] mb-3">
              مساعد المدرس للتصحيح السريع
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold text-slate-900 leading-[1.2] mb-4 max-w-2xl">
              صوّر الواجب لتصحّحه المنصة وتُرسل النتيجة تلقائياً للمستر
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-7">
              يكتب الطالب اسمه ورقم واتساب المستر ويرفع صورة الورقة. تقرأ المنصة الإجابات، وتشرح الأخطاء، وترسل إشعاراً فورياً للمستر ليراجع الدرجة ويعتمدها.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={scrollToForm}
                className="px-6 py-3 text-sm font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
              >
                ابدأ رفع الواجب
              </button>
              <button
                type="button"
                onClick={() => onOpenTeacherPortal()}
                className="px-6 py-3 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                دخول بوابة المستر
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="h-60 sm:h-72 lg:h-full lg:min-h-[290px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              {!heroImgFailed ? (
                <img
                  src={HERO_IMAGE_PATH}
                  alt="طالب يلتقط صورة لواجب الرياضيات باستخدام الهاتف"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-slate-100 to-teal-50">
                  <Camera className="w-10 h-10 text-[#0F766E] mb-3" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-700">
                    تصوير مباشر للواجب من الهاتف أو الجهاز
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Two-Zone Workspace */}
      <section
        ref={formSectionRef}
        id="submit-homework"
        className="max-w-6xl mx-auto px-4 sm:px-6 pb-14"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Form Column (Start / Right in RTL) */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="pb-4 border-b border-slate-100">
              <h2 className="text-lg font-semibold text-slate-900">
                بيانات الطالب والواجب
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                يصل إشعار واتساب تلقائياً لرقم المستر بمجرد انتهاء التصحيح.
              </p>
            </div>

            <div>
              <label
                htmlFor="student-name-input"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                اسم الطالب <span className="text-rose-700">*</span>
              </label>
              <input
                id="student-name-input"
                type="text"
                value={studentName}
                onChange={(e) => {
                  setStudentName(e.target.value);
                  if (errors.studentName) setErrors((prev) => ({ ...prev, studentName: undefined }));
                }}
                placeholder="مثال: يوسف أحمد محمد"
                maxLength={100}
                className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] ${
                  errors.studentName ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              {errors.studentName && (
                <p role="alert" className="mt-1.5 text-xs text-rose-700">
                  {errors.studentName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="teacher-phone-input"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                رقم واتساب المستر <span className="text-rose-700">*</span>
              </label>
              <input
                id="teacher-phone-input"
                type="tel"
                dir={teacherPhone ? 'ltr' : 'rtl'}
                value={teacherPhone}
                onChange={(e) => {
                  setTeacherPhone(e.target.value);
                  if (errors.teacherPhone) setErrors((prev) => ({ ...prev, teacherPhone: undefined }));
                }}
                placeholder="01012345678"
                className={`w-full px-3.5 py-2.5 text-sm text-right font-mono tabular-nums bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] ${
                  errors.teacherPhone ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              {errors.teacherPhone ? (
                <p role="alert" className="mt-1.5 text-xs text-rose-700">
                  {errors.teacherPhone}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-slate-500">
                  يدعم الأرقام المصرية (010 / 011 / 012 / 015) والأرقام الدولية.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="subject-select"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  المادة الدراسية
                </label>
                <div className="relative">
                  <select
                    id="subject-select"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full appearance-none pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                  >
                    {SUBJECT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="homework-title-input"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  عنوان الواجب
                </label>
                <input
                  id="homework-title-input"
                  type="text"
                  value={homeworkTitle}
                  onChange={(e) => setHomeworkTitle(e.target.value)}
                  placeholder="مثال: الدرس الثالث"
                  maxLength={120}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
                />
              </div>
            </div>

            {/* Image Upload & Camera */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-sm font-medium text-slate-800">
                  صورة الواجب <span className="text-rose-700">*</span>
                </span>
                <button
                  type="button"
                  onClick={handleLoadSampleImage}
                  className="text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap"
                >
                  جرّب بورقة جاهزة
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label="رفع صورة الواجب من الجهاز"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readFileAsDataUrl(file);
                  e.target.value = '';
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                aria-label="التقاط صورة الواجب بالكاميرا"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readFileAsDataUrl(file);
                  e.target.value = '';
                }}
              />

              {!imageDataUrl ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) readFileAsDataUrl(file);
                  }}
                  className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                    isDragging
                      ? 'border-[#0F766E] bg-teal-50/50'
                      : errors.image
                      ? 'border-rose-300 bg-rose-50/30'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <Camera className="w-8 h-8 text-slate-400 mx-auto mb-2.5" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-800 mb-1">
                    ارفع أو صوّر صفحة الواجب
                  </p>
                  <p className="text-xs text-slate-500 mb-4">
                    JPG أو PNG أو WebP — بحد أقصى 30 ميجابايت
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                    >
                      التقط بالكاميرا
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                    >
                      اختيار من الجهاز
                    </button>
                  </div>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                  <div className="h-56 bg-slate-100 flex items-center justify-center overflow-hidden">
                    <img
                      src={imageDataUrl}
                      alt="معاينة صورة الواجب المرفوعة"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="px-3.5 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-600 truncate" dir="ltr">
                      {imageFileName || 'homework-image.jpg'}
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-medium text-[#0F766E] hover:underline"
                      >
                        تغيير
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImageDataUrl(null);
                          setImageFileName('');
                        }}
                        className="text-xs font-medium text-rose-700 hover:underline"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {errors.image && (
                <p role="alert" className="mt-1.5 text-xs text-rose-700">
                  {errors.image}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={stage === 'grading' || stage === 'notifying'}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              {stage === 'grading' || stage === 'notifying' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  {stage === 'grading'
                    ? 'جاري قراءة وتصحيح الواجب...'
                    : 'جاري إرسال إشعار واتساب للمستر...'}
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" aria-hidden="true" />
                  صحّح الواجب وأبلغ المستر
                </>
              )}
            </button>

            {!isSignedIn && (
              <p className="text-xs text-slate-500 text-center leading-relaxed">
                يمكنك التجربة فوراً دون تسجيل دخول، أو تسجيل الدخول بحساب Google لمزامنة الواجبات بين جهاز الطالب وجهاز المستر.
              </p>
            )}
          </form>

          {/* Inspection / Grading Result Column (End / Left in RTL) */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 min-h-[520px] flex flex-col">
            {stage === 'idle' && (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
                <FileText className="w-10 h-10 text-slate-300 mb-4" aria-hidden="true" />
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  تقرير التصحيح وإشعار المستر سيظهران هنا
                </h3>
                <p className="text-sm text-slate-600 max-w-md leading-relaxed mb-8">
                  بعد رفع الصورة والضغط على زر التصحيح، تستخرج المنصة كل سؤال وتفحص إجابة الطالب وتُرسل رسالة تلقائية إلى رقم واتساب المستر.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-lg text-right border-t border-slate-100 pt-6">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 mb-1">تحليل الإجابات</div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      فحص كل خطوة مع تصحيح جزئي للأخطاء البسيطة.
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900 mb-1">إشعار واتساب فوري</div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      إرسال الدرجة وملخص التصحيح لرقم المستر تلقائياً.
                    </p>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900 mb-1">اعتماد المستر</div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      يراجع المستر الدرجة ويضيف ملاحظته النهائية.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {(stage === 'grading' || stage === 'notifying') && (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-16 px-4">
                <Loader2 className="w-9 h-9 text-[#0F766E] animate-spin mb-4" aria-hidden="true" />
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  {stage === 'grading'
                    ? 'جاري قراءة ورقة الواجب وتصحيحها'
                    : 'تم التصحيح — جاري إرسال الإشعار لواتساب المستر'}
                </h3>
                <p className="text-sm text-slate-600 max-w-md">
                  {stage === 'grading'
                    ? 'يتم الآن استخراج الأسئلة ومقارنة إجابات الطالب بالحل النموذجي.'
                    : `يتم إرسال تقرير الطالب ${studentName} تلقائياً إلى الرقم ${formatPhoneDisplay(normalizePhoneNumber(teacherPhone))}.`}
                </p>
              </div>
            )}

            {stage === 'error' && (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
                <AlertCircle className="w-10 h-10 text-rose-700 mb-4" aria-hidden="true" />
                <h3 className="text-lg font-semibold text-slate-900 mb-2">
                  تعذّر إتمام التصحيح
                </h3>
                <p role="alert" className="text-sm text-slate-600 max-w-md leading-relaxed mb-6">
                  {apiError}
                </p>
                <button
                  type="button"
                  onClick={() => setStage('idle')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  تعديل الصورة والمحاولة مجدداً
                </button>
              </div>
            )}

            {stage === 'done' && result && summary && (
              <div className="space-y-6">
                {/* Report Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mb-1.5">
                      <span>{result.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>إلى المستر</span>
                      <span className="font-mono tabular-nums" dir="ltr">
                        {formatPhoneDisplay(result.teacherPhone)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>بانتظار تأكيد المستر</span>
                    </div>
                    <h3 className="text-xl font-semibold text-slate-900">
                      {result.studentName} — {result.homeworkTitle}
                    </h3>
                  </div>

                  <div className="shrink-0 sm:text-left">
                    <div
                      className="font-mono text-2xl font-bold text-slate-900 tabular-nums"
                      dir="ltr"
                    >
                      {summary.score} / {summary.maxScore}
                    </div>
                    <div className="text-xs font-medium text-[#0F766E] tabular-nums">
                      {summary.percentage}% · {summary.gradeLabel}
                    </div>
                  </div>
                </div>

                {/* WhatsApp Automatic Notification Status */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {notificationAttempt?.status === 'sent' ? (
                        <CheckCircle2
                          className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : notificationAttempt?.status === 'failed' ? (
                        <AlertCircle
                          className="w-5 h-5 text-rose-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertTriangle
                          className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-slate-900">
                          {notificationAttempt?.status === 'sent'
                            ? 'تم إرسال رسالة واتساب للمستر تلقائياً'
                            : notificationAttempt?.status === 'failed'
                            ? 'تعذّر إرسال إشعار واتساب تلقائياً'
                            : 'تم تجهيز رسالة الإشعار التلقائي لواتساب المستر'}
                        </h4>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          {notificationAttempt?.detail}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={
                        notificationAttempt?.fallbackUrl ||
                        buildWhatsAppUrl(result.teacherPhone, result)
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F766E] rounded-lg hover:bg-[#115E59] transition-colors whitespace-nowrap"
                    >
                      إرسال عبر واتساب الآن
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>

                    <button
                      type="button"
                      onClick={handleCopyMessage}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      {copiedMessage ? 'تم النسخ' : 'نسخ نص الرسالة'}
                    </button>

                    {notificationAttempt?.status !== 'sent' && (
                      <button
                        type="button"
                        disabled={retryingNotify}
                        onClick={handleRetryNotification}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        {retryingNotify ? 'جاري الإرسال...' : 'إعادة محاولة الإرسال التلقائي'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowMessagePreview((prev) => !prev)}
                      className="inline-flex items-center gap-1 px-2 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                    >
                      معاينة الرسالة
                      {showMessagePreview ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {showMessagePreview && (
                    <pre className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg p-3.5 whitespace-pre-wrap font-sans leading-relaxed">
                      {notificationAttempt?.messagePreview || buildWhatsAppMessage(result)}
                    </pre>
                  )}
                </div>

                {/* Overall Feedback */}
                <div>
                  <h4 className="text-xs font-medium text-slate-500 mb-1.5">
                    ملخص التقييم
                  </h4>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {result.overallFeedback}
                  </p>
                </div>

                {/* Questions Breakdown */}
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 pb-2 border-b border-slate-200">
                    <span className="font-medium text-slate-800">
                      تفاصيل تصحيح الأسئلة ({result.questions.length})
                    </span>
                    <span className="tabular-nums">
                      صحيح: {summary.correctCount} · جزئي: {summary.partialCount} · خطأ: {summary.incorrectCount}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {result.questions.map((q) => {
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
                      const qLabel =
                        q.status === 'correct'
                          ? 'صحيحة'
                          : q.status === 'partial'
                          ? 'صحيحة جزئياً'
                          : 'تحتاج تصحيح';

                      return (
                        <div key={q.number} className="py-4 space-y-2">
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs mb-1">
                                <span className={`inline-flex items-center gap-1 font-medium ${qColor}`}>
                                  <QIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                  {qLabel}
                                </span>
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className="text-slate-500">سؤال {q.number}</span>
                              </div>
                              <p className="text-sm font-medium text-slate-900" dir="auto">
                                {q.questionText}
                              </p>
                            </div>
                            <span
                              className="font-mono text-sm font-semibold text-slate-900 tabular-nums shrink-0"
                              dir="ltr"
                            >
                              {q.earnedPoints}/{q.maxPoints}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="bg-slate-50 rounded-lg px-3 py-2">
                              <span className="text-slate-500 block mb-0.5">إجابة الطالب</span>
                              <span className="text-slate-900 font-medium" dir="auto">
                                {q.studentAnswer}
                              </span>
                            </div>
                            <div className="bg-slate-50 rounded-lg px-3 py-2">
                              <span className="text-slate-500 block mb-0.5">الإجابة النموذجية</span>
                              <span className="text-slate-900 font-medium" dir="auto">
                                {q.correctAnswer}
                              </span>
                            </div>
                          </div>

                          {q.explanation && (
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {q.explanation}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Next actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    رفع واجب آخر
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenTeacherPortal(result.teacherPhone)}
                    className="px-4 py-2 text-sm font-medium text-[#0F766E] border border-teal-200 bg-teal-50/50 rounded-lg hover:bg-teal-50 transition-colors"
                  >
                    مراجعة وتأكيد الواجب في بوابة المستر
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <HowItWorksSection />
    </div>
  );
}
