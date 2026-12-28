import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './config';
import type {
  GradedQuestion,
  HomeworkSubmission,
  NotificationStatus,
  SubmissionStatus,
  TeacherDirectoryEntry,
  UserProfile,
  UserRole,
} from '../types';
import { MAX_BLUEPRINT_LIMITS } from '../types';
import { getGradeLabel, normalizePhoneNumber } from '../utils/homeworkLogic';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function mapDocToSubmission(id: string, data: Record<string, unknown>): HomeworkSubmission {
  return {
    id,
    studentUid: String(data.studentUid ?? ''),
    studentName: String(data.studentName ?? ''),
    teacherPhone: String(data.teacherPhone ?? ''),
    teacherUid: String(data.teacherUid ?? ''),
    subject: String(data.subject ?? ''),
    homeworkTitle: String(data.homeworkTitle ?? ''),
    score: Number(data.score ?? 0),
    maxScore: Number(data.maxScore ?? 1),
    percentage: Number(data.percentage ?? 0),
    gradeLabel: String(data.gradeLabel ?? ''),
    overallFeedback: String(data.overallFeedback ?? ''),
    teacherNote: String(data.teacherNote ?? ''),
    status: (data.status as SubmissionStatus) || 'pending_review',
    questions: Array.isArray(data.questions) ? (data.questions as GradedQuestion[]) : [],
    hasImage: Boolean(data.hasImage),
    notificationStatus: (data.notificationStatus as NotificationStatus) || 'pending',
    notificationMessageId: String(data.notificationMessageId ?? ''),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    verifiedAt: data.verifiedAt ? toIsoString(data.verifiedAt) : undefined,
  };
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      uid: String(data.uid ?? uid),
      displayName: String(data.displayName ?? ''),
      email: String(data.email ?? ''),
      role: (data.role as UserRole) || 'student',
      teacherPhone: String(data.teacherPhone ?? ''),
      subject: String(data.subject ?? ''),
      createdAt: toIsoString(data.createdAt),
      updatedAt: toIsoString(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function lookupTeacherByPhone(phone: string): Promise<TeacherDirectoryEntry | null> {
  const normalized = normalizePhoneNumber(phone);
  if (!/^[0-9]{10,15}$/.test(normalized)) return null;
  const path = `teachers/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'teachers', normalized));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      teacherId: normalized,
      ownerUid: String(data.ownerUid ?? ''),
      displayName: String(data.displayName ?? ''),
      subject: String(data.subject ?? ''),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveTeacherRegistration(params: {
  displayName: string;
  teacherPhone: string;
  subject: string;
  existingProfile: UserProfile | null;
}): Promise<UserProfile> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('يجب تسجيل الدخول أولاً.');
  }
  const normalizedPhone = normalizePhoneNumber(params.teacherPhone);
  if (!/^[0-9]{10,15}$/.test(normalizedPhone)) {
    throw new Error('رقم واتساب المستر غير صالح.');
  }

  const safeName = params.displayName.trim().slice(0, MAX_BLUEPRINT_LIMITS.studentNameMax);
  const safeSubject = params.subject.trim().slice(0, MAX_BLUEPRINT_LIMITS.subjectMax);

  const teacherRef = doc(db, 'teachers', normalizedPhone);
  const userRef = doc(db, 'users', user.uid);

  try {
    const existingTeacherSnap = await getDoc(teacherRef);
    if (existingTeacherSnap.exists()) {
      const ownerUid = String(existingTeacherSnap.data()?.ownerUid ?? '');
      if (ownerUid !== user.uid) {
        throw new Error('هذا الرقم مسجّل بالفعل لحساب مدرس آخر.');
      }
    }

    const batch = writeBatch(db);
    if (existingTeacherSnap.exists()) {
      batch.update(teacherRef, {
        displayName: safeName,
        subject: safeSubject,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(teacherRef, {
        teacherId: normalizedPhone,
        ownerUid: user.uid,
        displayName: safeName,
        subject: safeSubject,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (params.existingProfile) {
      batch.update(userRef, {
        displayName: safeName,
        role: 'teacher',
        teacherPhone: normalizedPhone,
        subject: safeSubject,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(userRef, {
        uid: user.uid,
        displayName: safeName,
        email: user.email,
        role: 'teacher',
        teacherPhone: normalizedPhone,
        subject: safeSubject,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    const now = new Date().toISOString();
    return {
      uid: user.uid,
      displayName: safeName,
      email: user.email,
      role: 'teacher',
      teacherPhone: normalizedPhone,
      subject: safeSubject,
      createdAt: params.existingProfile?.createdAt ?? now,
      updatedAt: now,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('مسجّل بالفعل')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `teachers/${normalizedPhone}`);
  }
}

export async function createCloudSubmission(sub: HomeworkSubmission): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('User not authenticated');
  const path = `submissions/${sub.id}`;

  try {
    const teacherEntry = await lookupTeacherByPhone(sub.teacherPhone);
    const sanitizedQuestions = sub.questions.slice(0, MAX_BLUEPRINT_LIMITS.questionsMax);

    await setDoc(doc(db, 'submissions', sub.id), {
      id: sub.id,
      studentUid: user.uid,
      studentName: sub.studentName.trim().slice(0, MAX_BLUEPRINT_LIMITS.studentNameMax),
      teacherPhone: normalizePhoneNumber(sub.teacherPhone),
      teacherUid: teacherEntry?.ownerUid ?? '',
      subject: sub.subject.trim().slice(0, MAX_BLUEPRINT_LIMITS.subjectMax) || 'عام',
      homeworkTitle: sub.homeworkTitle.trim().slice(0, MAX_BLUEPRINT_LIMITS.homeworkTitleMax) || 'واجب منزلي',
      score: Math.min(sub.maxScore, Math.max(0, Number(sub.score))),
      maxScore: Math.max(1, Number(sub.maxScore)),
      percentage: Math.min(100, Math.max(0, Math.round(sub.percentage))),
      gradeLabel: sub.gradeLabel.slice(0, MAX_BLUEPRINT_LIMITS.gradeLabelMax) || getGradeLabel(sub.percentage),
      overallFeedback: sub.overallFeedback.slice(0, MAX_BLUEPRINT_LIMITS.overallFeedbackMax),
      teacherNote: '',
      status: 'pending_review',
      questions: sanitizedQuestions,
      hasImage: Boolean(sub.hasImage),
      notificationStatus: 'pending',
      notificationMessageId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudNotificationStatus(
  submissionId: string,
  status: NotificationStatus,
  messageId: string
): Promise<void> {
  const path = `submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'submissions', submissionId), {
      notificationStatus: status,
      notificationMessageId: messageId.slice(0, MAX_BLUEPRINT_LIMITS.messageIdMax),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reviewCloudSubmission(params: {
  submissionId: string;
  status: 'verified' | 'needs_revision';
  score: number;
  maxScore: number;
  teacherNote: string;
}): Promise<void> {
  const safeMax = Math.max(1, params.maxScore);
  const safeScore = Math.max(0, Math.min(safeMax, Math.round(params.score * 10) / 10));
  const percentage = Math.max(0, Math.min(100, Math.round((safeScore / safeMax) * 100)));
  const path = `submissions/${params.submissionId}`;

  try {
    await updateDoc(doc(db, 'submissions', params.submissionId), {
      status: params.status,
      score: safeScore,
      percentage,
      gradeLabel: getGradeLabel(percentage),
      teacherNote: params.teacherNote.trim().slice(0, MAX_BLUEPRINT_LIMITS.teacherNoteMax),
      verifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchStudentSubmissions(uid: string): Promise<HomeworkSubmission[]> {
  const path = 'submissions';
  try {
    const q = query(
      collection(db, path),
      where('studentUid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToSubmission(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchTeacherSubmissions(teacherPhone: string): Promise<HomeworkSubmission[]> {
  const normalized = normalizePhoneNumber(teacherPhone);
  const path = 'submissions';
  try {
    const q = query(
      collection(db, path),
      where('teacherPhone', '==', normalized),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToSubmission(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudSubmission(submissionId: string): Promise<void> {
  const path = `submissions/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'submissions', submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
