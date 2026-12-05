import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from '../firebase';
import {
  FIREBASE_SCHEMA_LIMITS,
  buildSanitizedCloudBackupPayload,
  clampText,
  type CloudBackupDocumentData,
} from '../shared/firebaseSchema';
import type { OverviewPayload } from '../utils/api';

export interface CloudBackupListItem extends CloudBackupDocumentData {
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

function timestampToIso(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export async function signInWithGooglePopup(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function syncFirebaseUserProfile(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) {
    return;
  }

  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');

  let userExists = false;
  let privateExists = false;

  try {
    const userSnap = await getDoc(userRef);
    userExists = userSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }

  if (userExists) {
    try {
      const privateSnap = await getDoc(privateRef);
      privateExists = privateSnap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}/private/info`);
    }
  }

  const displayName = clampText(
    user.displayName || user.email.split('@')[0] || 'Petugas Bendahara',
    FIREBASE_SCHEMA_LIMITS.DISPLAY_NAME_MAX,
    'Petugas Bendahara'
  );
  const email = clampText(user.email, FIREBASE_SCHEMA_LIMITS.EMAIL_MAX);
  let isBootstrappedAdmin = false;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    isBootstrappedAdmin = adminSnap.exists();
  } catch {
    isBootstrappedAdmin = false;
  }

  const batch = writeBatch(db);
  if (!userExists) {
    batch.set(userRef, {
      uid: user.uid,
      displayName,
      roleLabel: isBootstrappedAdmin ? 'ADMIN' : 'PETUGAS',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(userRef, {
      displayName,
      updatedAt: serverTimestamp(),
    });
  }

  if (!privateExists) {
    batch.set(privateRef, {
      uid: user.uid,
      email,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(privateRef, {
      email,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function createCloudBackupSnapshot(params: {
  user: User;
  ownerName: string;
  note: string;
  overview: OverviewPayload;
}): Promise<string> {
  const backupId = `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const payload = buildSanitizedCloudBackupPayload({
    id: backupId,
    ownerUid: params.user.uid,
    ownerName: params.ownerName,
    note: params.note,
    overview: params.overview,
  });

  const backupRef = doc(db, 'cloudBackups', backupId);
  const revId = `rev_${Date.now()}`;
  const revRef = doc(db, 'cloudBackups', backupId, 'revisions', revId);

  const batch = writeBatch(db);
  batch.set(backupRef, {
    ...payload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(revRef, {
    id: revId,
    backupId,
    authorUid: params.user.uid,
    action: 'CREATED',
    detail: clampText(
      `Snapshot dibuat oleh ${params.ownerName}: ${payload.note}`,
      FIREBASE_SCHEMA_LIMITS.DETAIL_MAX
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return backupId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cloudBackups/${backupId}`);
  }
}

export async function archiveCloudBackupSnapshot(backupId: string, note: string): Promise<void> {
  const backupRef = doc(db, 'cloudBackups', backupId);
  try {
    const batch = writeBatch(db);
    batch.update(backupRef, {
      status: 'ARCHIVED',
      note: clampText(note, FIREBASE_SCHEMA_LIMITS.NOTE_MAX, 'Diarsipkan'),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cloudBackups/${backupId}`);
  }
}

export async function deleteCloudBackupSnapshot(backupId: string): Promise<void> {
  const backupRef = doc(db, 'cloudBackups', backupId);
  try {
    await deleteDoc(backupRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `cloudBackups/${backupId}`);
  }
}

export function subscribeCloudBackups(
  uid: string,
  onData: (items: CloudBackupListItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'cloudBackups';
  const q = query(collection(db, path), where('ownerUid', '==', uid), limit(25));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CloudBackupListItem[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as CloudBackupDocumentData;
        return {
          ...data,
          id: docSnap.id,
          createdAtIso: timestampToIso(data.createdAt),
          updatedAtIso: timestampToIso(data.updatedAt),
        };
      });
      items.sort((a, b) => {
        const ta = a.updatedAtIso ? Date.parse(a.updatedAtIso) : 0;
        const tb = b.updatedAtIso ? Date.parse(b.updatedAtIso) : 0;
        return tb - ta;
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
