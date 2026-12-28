import { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type ActiveTab } from './components/Header';
import { StudentGradingView } from './components/StudentGradingView';
import { TeacherPortalView } from './components/TeacherPortalView';
import { StudentHistoryView } from './components/StudentHistoryView';
import type {
  HomeworkSubmission,
  NotificationAttempt,
  UserProfile,
} from './types';
import { auth, googleProvider, testConnection } from './firebase/config';
import {
  createCloudSubmission,
  deleteCloudSubmission,
  fetchStudentSubmissions,
  fetchTeacherSubmissions,
  fetchUserProfile,
  reviewCloudSubmission,
  saveTeacherRegistration,
  updateCloudNotificationStatus,
} from './firebase/service';
import { SEED_SUBMISSIONS } from './data/seedSubmissions';
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  getGradeLabel,
} from './utils/homeworkLogic';

const STORAGE_KEY = 'musahhih_submissions_v1';

function loadLocalSubmissions(): HomeworkSubmission[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEED_SUBMISSIONS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as HomeworkSubmission[];
    }
    return SEED_SUBMISSIONS;
  } catch {
    return SEED_SUBMISSIONS;
  }
}

function saveLocalSubmissions(items: HomeworkSubmission[]): void {
  try {
    // Strip large inline image strings before storing in localStorage so quota stays safe
    const compact = items.slice(0, 30).map((item) => {
      if (item.imagePreviewUrl && item.imagePreviewUrl.startsWith('data:') && item.imagePreviewUrl.length > 150000) {
        const { imagePreviewUrl: _omit, ...rest } = item;
        return rest;
      }
      return item;
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('student');
  const [teacherPhoneFocus, setTeacherPhoneFocus] = useState<string>('');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [submissions, setSubmissions] = useState<HomeworkSubmission[]>(loadLocalSubmissions);
  const [authError, setAuthError] = useState<string>('');

  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        try {
          const profile = await fetchUserProfile(firebaseUser.uid);
          setUserProfile(profile);
          const studentSubs = await fetchStudentSubmissions(firebaseUser.uid);
          let teacherSubs: HomeworkSubmission[] = [];
          if (profile?.role === 'teacher' && profile.teacherPhone) {
            teacherSubs = await fetchTeacherSubmissions(profile.teacherPhone);
          }
          const byId = new Map<string, HomeworkSubmission>();
          for (const s of [...teacherSubs, ...studentSubs]) {
            byId.set(s.id, s);
          }
          const cloudList = Array.from(byId.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          if (cloudList.length > 0) {
            setSubmissions((prev) => {
              const localDemos = prev.filter((item) => item.isDemo);
              const merged = [...cloudList, ...localDemos];
              return merged;
            });
          }
        } catch (err) {
          console.error('Failed loading cloud state:', err);
        }
      } else {
        setUserProfile(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    saveLocalSubmissions(submissions);
  }, [submissions]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('تعذّر تسجيل الدخول بحساب Google. يرجى المحاولة مجدداً.');
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setUserProfile(null);
      setSubmissions(loadLocalSubmissions());
    } catch (err) {
      console.error('Sign out error:', err);
    }
  };

  const handleSubmissionCreated = async (
    submission: HomeworkSubmission,
    attempt: NotificationAttempt
  ) => {
    setSubmissions((prev) => [submission, ...prev.filter((s) => s.id !== submission.id)]);
    if (user) {
      try {
        await createCloudSubmission(submission);
        await updateCloudNotificationStatus(
          submission.id,
          attempt.status,
          attempt.messageId
        );
      } catch (err) {
        console.error('Cloud sync failed:', err);
      }
    }
  };

  const handleNotificationUpdated = async (
    submissionId: string,
    attempt: NotificationAttempt
  ) => {
    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === submissionId
          ? {
              ...s,
              notificationStatus: attempt.status,
              notificationMessageId: attempt.messageId,
              notificationDetail: attempt.detail,
              notificationPreview: attempt.messagePreview,
              updatedAt: new Date().toISOString(),
            }
          : s
      )
    );
    if (user) {
      const target = submissions.find((s) => s.id === submissionId);
      if (target && !target.isDemo) {
        try {
          await updateCloudNotificationStatus(
            submissionId,
            attempt.status,
            attempt.messageId
          );
        } catch (err) {
          console.error('Failed updating notification status in cloud:', err);
        }
      }
    }
  };

  const handleSaveTeacherProfile = async (params: {
    displayName: string;
    teacherPhone: string;
    subject: string;
  }) => {
    const updated = await saveTeacherRegistration({
      ...params,
      existingProfile: userProfile,
    });
    setUserProfile(updated);
    const teacherSubs = await fetchTeacherSubmissions(updated.teacherPhone);
    setSubmissions((prev) => {
      const map = new Map<string, HomeworkSubmission>();
      for (const s of [...teacherSubs, ...prev]) {
        if (!map.has(s.id)) map.set(s.id, s);
      }
      return Array.from(map.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    });
  };

  const handleReviewSubmission = async (params: {
    submissionId: string;
    status: 'verified' | 'needs_revision';
    score: number;
    maxScore: number;
    teacherNote: string;
  }) => {
    const safeScore = Math.max(0, Math.min(params.maxScore, Math.round(params.score * 10) / 10));
    const percentage = Math.round((safeScore / Math.max(1, params.maxScore)) * 100);
    const now = new Date().toISOString();

    const target = submissions.find((s) => s.id === params.submissionId);
    if (user && target && !target.isDemo) {
      await reviewCloudSubmission(params);
    }

    setSubmissions((prev) =>
      prev.map((s) =>
        s.id === params.submissionId
          ? {
              ...s,
              status: params.status,
              score: safeScore,
              percentage,
              gradeLabel: getGradeLabel(percentage),
              teacherNote: params.teacherNote.trim(),
              verifiedAt: now,
              updatedAt: now,
            }
          : s
      )
    );
  };

  const handleResendWhatsApp = async (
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
      const attempt: NotificationAttempt = {
        status: data.status === 'sent' ? 'sent' : data.status === 'not_configured' ? 'not_configured' : 'failed',
        channel: data.status === 'sent' ? 'cloud_api' : 'wa_link',
        teacherPhone: data.teacherPhone || submission.teacherPhone,
        messageId: String(data.messageId || ''),
        messagePreview: String(data.messagePreview || preview),
        fallbackUrl: String(data.fallbackUrl || fallbackUrl),
        detail: String(
          data.detail || data.error || 'تم تجهيز رسالة واتساب لرقم المستر.'
        ),
        attemptedAt: String(data.attemptedAt || new Date().toISOString()),
      };
      await handleNotificationUpdated(submission.id, attempt);
      return attempt;
    } catch {
      const attempt: NotificationAttempt = {
        status: 'failed',
        channel: 'wa_link',
        teacherPhone: submission.teacherPhone,
        messageId: '',
        messagePreview: preview,
        fallbackUrl,
        detail: 'تعذّر الاتصال بخدمة إشعارات واتساب حالياً.',
        attemptedAt: new Date().toISOString(),
      };
      await handleNotificationUpdated(submission.id, attempt);
      return attempt;
    }
  };

  const handleDeletePending = async (submission: HomeworkSubmission) => {
    if (user && !submission.isDemo) {
      try {
        await deleteCloudSubmission(submission.id);
      } catch (err) {
        console.error('Failed deleting cloud submission:', err);
      }
    }
    setSubmissions((prev) => prev.filter((s) => s.id !== submission.id));
  };

  const openTeacherPortal = (phone?: string) => {
    if (phone) setTeacherPhoneFocus(phone);
    setActiveTab('teacher');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <ErrorBoundary>
      <div dir="rtl" className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#0F172A]">
        <Header
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          user={user}
          authLoading={!authReady}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
        />

        {authError && (
          <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 pt-4">
            <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-4 py-2.5">
              {authError}
            </p>
          </div>
        )}

        <main className="flex-1">
          {activeTab === 'student' && (
            <StudentGradingView
              currentUserId={user?.uid || 'local_student'}
              isSignedIn={Boolean(user)}
              defaultTeacherPhone={userProfile?.teacherPhone || ''}
              onSubmissionCreated={handleSubmissionCreated}
              onNotificationUpdated={handleNotificationUpdated}
              onOpenTeacherPortal={openTeacherPortal}
            />
          )}

          {activeTab === 'teacher' && (
            <TeacherPortalView
              submissions={submissions}
              isSignedIn={Boolean(user)}
              userProfile={userProfile}
              initialPhoneFilter={teacherPhoneFocus}
              onSignIn={handleSignIn}
              onSaveTeacherProfile={handleSaveTeacherProfile}
              onReviewSubmission={handleReviewSubmission}
              onResendWhatsApp={handleResendWhatsApp}
            />
          )}

          {activeTab === 'history' && (
            <StudentHistoryView
              submissions={submissions}
              onOpenTeacherPortal={openTeacherPortal}
              onStartNew={() => {
                setActiveTab('student');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onDeletePending={handleDeletePending}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <span className="font-display font-semibold text-slate-800">تعلم</span>
            <p>
              منصة لمساعدة المدرسين في تصحيح الواجبات وإشعار واتساب وتأكيد الدرجات.
            </p>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
