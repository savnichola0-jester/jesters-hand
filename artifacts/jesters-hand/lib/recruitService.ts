// ── Recruit service ───────────────────────────────────────────────────────────
// Recruit/Verdict posts are admin-designed layouts built on the official
// template images. The design itself (text boxes + photo frames) is stored as
// JSON in Firestore; uploaded photos use portable App Storage pointers, while
// older designs may still contain protected Firebase Storage paths.

import {
  collection, doc, onSnapshot, query, where,
  setDoc, updateDoc, deleteDoc, getDoc, getDocs, serverTimestamp, Timestamp, writeBatch,
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { fetchProtectedDataUri } from './vaultService';
import { broadcastToActiveMembers } from './notificationService';
import { deleteMediaObject, replitMediaPath, resolveMediaUrl, uploadMedia } from './mediaService';
import { normalizeDeskPhotoAdjustment } from './deskPhotoLayout';

export type RecruitSection = 'recruit' | 'verdict';
export type RecruitStatus = 'draft' | 'published';
export type RecruitRsvp = 'going' | 'maybe' | 'not_going';
export interface RecruitRsvpSummary {
  going: number;
  maybe: number;
  notGoing: number;
  ownChoice: RecruitRsvp | null;
}

// ── Design elements ───────────────────────────────────────────────────────────
// Coordinates are in template units: the design space is 1024 × 1536 (the
// template image size), so a design renders identically at any screen size.

export const DESIGN_W = 1024;
export const DESIGN_H = 1536;

export type FontKey = 'serif' | 'headline' | 'typewriter' | 'editorial';
export type TextAlign = 'left' | 'center' | 'right';

interface ElementBase {
  id: string;
  x: number;      // top-left, design units
  y: number;
  w: number;
  h: number;
  rot: number;    // degrees
  z: number;      // stacking order (higher = in front)
}

export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  font: FontKey;
  size: number;          // font size in design units
  color: string;
  align: TextAlign;
  lineSpacing: number;   // multiplier, e.g. 1.2
  letterSpacing: number; // design units
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
}

export interface PhotoElement extends ElementBase {
  type: 'photo';
  /** Portable App Storage pointer, or a legacy Firebase Storage path. */
  path?: string;
  /** Local uri while editing, before/alongside upload. */
  localUri?: string;
  /** Crop = how the image sits inside its clipping frame. */
  imgScale: number;  // >= 1 fills the frame; larger zooms in
  imgDX: number;     // pan offset inside the frame, design units
  imgDY: number;
}

export type DesignElement = TextElement | PhotoElement;

export const DESK_TEXT_KEYS = [
  'publication_title', 'volume', 'edition', 'date', 'edition_number', 'tagline',
  'front_featured_caption',
  'main_headline', 'main_subtitle', 'byline', 'main_date', 'story_intro', 'story_body',
  'quick_news_1', 'quick_news_2', 'quick_news_3',
  'inside_edition_1', 'inside_edition_2', 'inside_edition_3', 'inside_edition_4',
  'announcements_intro', 'announcement_1', 'announcement_2', 'announcement_3',
  'short_note_1', 'short_note_2', 'short_note_3',
  'feature_title', 'feature_summary', 'editor_note',
  'serial_title', 'serial_summary', 'closer_title', 'closer_summary',
  'continuation_featured_caption',
  'special_title', 'special_subtitle', 'special_summary',
  'details_title', 'details_body', 'detail_point_1', 'detail_point_2', 'detail_point_3',
  'behind_title', 'behind_body',
  'timeline_1', 'timeline_2', 'timeline_3', 'timeline_4',
  'reader_note_1', 'reader_note_2', 'reader_note_3',
  'from_desk_note', 'photo_caption',
  'board_item_1', 'board_item_2', 'board_item_3',
  'schedule_1', 'schedule_2', 'schedule_3', 'schedule_4',
  'whats_next', 'next_topic_1', 'next_topic_2',
  'archive_spotlight_title',
  'archive_story_1_title', 'archive_story_1_copy',
  'archive_story_2_title', 'archive_story_2_copy',
  'archive_story_3_title', 'archive_story_3_copy',
  'favorite_1', 'favorite_2', 'favorite_3',
  'from_archive_title',
  'archive_item_1_title', 'archive_item_1_copy',
  'archive_item_2_title', 'archive_item_2_copy',
  'archive_item_3_title', 'archive_item_3_copy',
  'stay_connected_copy', 'newsletter_copy', 'newsletter_email', 'newsletter_button',
  'follow_copy', 'follow_1', 'follow_2', 'follow_3', 'follow_4',
  'trusted_people_caption',
  'whisper_title', 'whisper_copy', 'whisper_button',
  'final_note_body', 'jester_says',
] as const;

export const DESK_PHOTO_KEYS = [
  'front_featured_photo', 'continuation_featured_photo',
  'main_photo', 'side_column_photo', 'short_notes_photo',
  'feature_photo', 'editor_note_photo', 'serial_photo', 'closer_photo',
  'special_photo', 'behind_story_photo', 'reader_notes_photo',
  'from_desk_photo', 'from_desk_caption_photo',
  'upcoming_photo_1', 'upcoming_photo_2',
  'archive_spotlight_photo_1', 'archive_spotlight_photo_2', 'archive_spotlight_photo_3',
  'reader_favorites_photo',
  'archive_photo_1', 'archive_photo_2', 'archive_photo_3', 'whisper_photo', 'trusted_people_photo',
] as const;

export type DeskTextKey = typeof DESK_TEXT_KEYS[number];
export type DeskPhotoKey = typeof DESK_PHOTO_KEYS[number];

export interface JestersDeskContent {
  text: Partial<Record<DeskTextKey, string>>;
  photos: Partial<Record<DeskPhotoKey, string>>;
  photoAdjustments?: Partial<Record<DeskPhotoKey, import('./deskPhotoLayout').DeskPhotoAdjustment>>;
}

export type RecruitPostDesign =
  | { template: 'classic'; elements: DesignElement[] }
  | { template: 'jesters-desk'; content: JestersDeskContent };

export function emptyJestersDeskContent(): JestersDeskContent {
  return { text: {}, photos: {} };
}

export interface RecruitPost {
  id: string;
  section: RecruitSection;
  status: RecruitStatus;
  title: string;
  /** JSON-encoded DesignElement[] */
  design: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  reactions: Record<string, string[]>;
  commentCount: number;
}

const num = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const str = (v: unknown, fallback: string, maxLen: number): string =>
  typeof v === 'string' ? v.slice(0, maxLen) : fallback;

/** Parse + strictly validate a design JSON. Invalid elements are dropped and
 *  every field is clamped/defaulted so bad data can never crash the renderer. */
export function parseDesign(json: string): DesignElement[] {
  let arr: unknown;
  try { arr = JSON.parse(json); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const out: DesignElement[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    const base = {
      id: str(e.id, '', 60) || `el_${out.length}_${Math.random().toString(36).slice(2, 7)}`,
      x: num(e.x, 0, -DESIGN_W, DESIGN_W * 2),
      y: num(e.y, 0, -DESIGN_H, DESIGN_H * 2),
      w: num(e.w, 200, 20, DESIGN_W * 2),
      h: num(e.h, 100, 20, DESIGN_H * 2),
      rot: num(e.rot, 0, -360, 360),
      z: num(e.z, 0, -1000, 1000),
    };
    if (e.type === 'text') {
      out.push({
        ...base, type: 'text',
        text: str(e.text, '', 5000),
        font: (['serif', 'headline', 'typewriter', 'editorial'] as const).includes(e.font as FontKey)
          ? e.font as FontKey : 'serif',
        size: num(e.size, 44, 6, 400),
        color: /^#[0-9a-fA-F]{3,8}$/.test(String(e.color)) ? String(e.color) : '#1A1512',
        align: e.align === 'left' || e.align === 'right' ? e.align : 'center',
        lineSpacing: num(e.lineSpacing, 1.2, 0.5, 4),
        letterSpacing: num(e.letterSpacing, 0, -5, 60),
        bold: e.bold === true,
        italic: e.italic === true,
        uppercase: e.uppercase === true,
      });
    } else if (e.type === 'photo') {
      const legacyPath = typeof e.path === 'string' && /^recruitPosts\/[\w-]+\/img_[A-Za-z0-9]+$/.test(e.path)
        ? e.path : undefined;
      const mediaPath = typeof e.path === 'string' ? replitMediaPath(e.path) : null;
      const appStoragePointer = typeof e.path === 'string' && e.path.startsWith('jhmedia://')
        && !!mediaPath && /^users\/[\w-]+\/admin-[\w-]+-[\w-]+\.jpg$/.test(mediaPath)
        ? e.path : undefined;
      out.push({
        ...base, type: 'photo',
        path: appStoragePointer ?? legacyPath,
        imgScale: num(e.imgScale, 1, 1, 8),
        imgDX: num(e.imgDX, 0, -DESIGN_W * 2, DESIGN_W * 2),
        imgDY: num(e.imgDY, 0, -DESIGN_H * 2, DESIGN_H * 2),
      });
    }
  }
  return out;
}

function parseJestersDeskContent(raw: unknown): JestersDeskContent {
  if (!raw || typeof raw !== 'object') return emptyJestersDeskContent();
  const source = raw as Record<string, unknown>;
  const textSource = source.text && typeof source.text === 'object'
    ? source.text as Record<string, unknown> : {};
  const photoSource = source.photos && typeof source.photos === 'object'
    ? source.photos as Record<string, unknown> : {};
  const text: JestersDeskContent['text'] = {};
  const photos: JestersDeskContent['photos'] = {};
  const photoAdjustments: NonNullable<JestersDeskContent['photoAdjustments']> = {};
  const adjustmentSource = source.photoAdjustments && typeof source.photoAdjustments === 'object'
    ? source.photoAdjustments as Record<string, unknown> : {};

  for (const key of DESK_TEXT_KEYS) {
    const value = textSource[key];
    if (typeof value === 'string') text[key] = value.slice(0, 5000);
  }
  for (const key of DESK_PHOTO_KEYS) {
    const value = photoSource[key];
    if (typeof value !== 'string') continue;
    const mediaPath = replitMediaPath(value);
    const safePointer = value.startsWith('jhmedia://')
      && !!mediaPath
      && /^users\/[\w-]+\/admin-[\w-]+-[\w-]+\.jpg$/.test(mediaPath);
    if (safePointer) {
      photos[key] = value;
      const rawAdjustment = adjustmentSource[key];
      if (rawAdjustment && typeof rawAdjustment === 'object') {
        photoAdjustments[key] = normalizeDeskPhotoAdjustment(rawAdjustment);
      }
    }
  }
  return { text, photos, photoAdjustments };
}

/** Existing posts are stored as DesignElement arrays. New Desk posts use a
 *  versioned object inside the same design string, so no existing documents
 *  or Firestore rules need to be rewritten. */
export function parseRecruitPostDesign(json: string): RecruitPostDesign {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return { template: 'classic', elements: [] }; }
  if (Array.isArray(parsed)) return { template: 'classic', elements: parseDesign(json) };
  if (!parsed || typeof parsed !== 'object') return { template: 'classic', elements: [] };
  const source = parsed as Record<string, unknown>;
  if (source.template === 'jesters-desk' && source.version === 1) {
    return { template: 'jesters-desk', content: parseJestersDeskContent(source.content) };
  }
  return { template: 'classic', elements: [] };
}

// ── Listeners ─────────────────────────────────────────────────────────────────

export function listenRecruitSection(
  section: RecruitSection,
  isAdmin: boolean,
  onPosts: (posts: RecruitPost[]) => void,
  onError?: (e: unknown) => void,
): () => void {
  const base = collection(db, 'recruitPosts');
  const q = isAdmin
    ? query(base, where('section', '==', section))
    : query(base, where('section', '==', section), where('status', '==', 'published'));
  return onSnapshot(q, snap => {
    const posts = snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        reactions: data.reactions ?? {},
        commentCount: data.commentCount ?? 0,
      } as RecruitPost;
    });
    posts.sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
    onPosts(posts);
  }, e => onError?.(e));
}

// ── CRUD (admin only — enforced by rules) ─────────────────────────────────────

export function newPostId(): string {
  return doc(collection(db, 'recruitPosts')).id;
}

export async function saveRecruitPost(
  postId: string,
  section: RecruitSection,
  uid: string,
  title: string,
  design: RecruitPostDesign,
  status: RecruitStatus,
  isNew: boolean,
): Promise<void> {
  const before = isNew ? null : await getDoc(doc(db, 'recruitPosts', postId));
  const serializedDesign = design.template === 'jesters-desk'
    ? JSON.stringify({ version: 1, template: 'jesters-desk', content: parseJestersDeskContent(design.content) })
    : JSON.stringify(design.elements.map(el =>
      el.type === 'photo' ? { ...el, localUri: undefined } : el));
  const data = {
    section,
    status,
    title: title.trim() || (section === 'recruit' ? 'Untitled Recruit' : 'Untitled Verdict'),
    design: serializedDesign,
    createdBy: uid,
    reactions: {},
    commentCount: 0,
    updatedAt: serverTimestamp(),
    ...(isNew ? { createdAt: serverTimestamp() } : {}),
  };
  if (isNew) await setDoc(doc(db, 'recruitPosts', postId), data);
  else await updateDoc(doc(db, 'recruitPosts', postId), {
    status: data.status, title: data.title, design: data.design, updatedAt: data.updatedAt,
  });
  if (status === 'published' && (isNew || (before ? before.data()?.status !== 'published' : true))) {
    void broadcastToActiveMembers(uid, {
      type: 'announcement',
      title: section === 'recruit' ? "A new hand's being dealt." : "The verdict's in.",
      fromUid: uid,
      text: section === 'recruit' ? 'posted a new event.' : 'posted a new verdict.',
    }).catch(() => {});
  }
}

export async function setRecruitStatus(postId: string, status: RecruitStatus): Promise<void> {
  const before = await getDoc(doc(db, 'recruitPosts', postId));
  await updateDoc(doc(db, 'recruitPosts', postId), { status, updatedAt: serverTimestamp() });
  if (status === 'published' && before.exists() && before.data().status !== 'published') {
    const uid = auth.currentUser?.uid;
    const section = before.data().section as RecruitSection;
    if (uid) {
      void broadcastToActiveMembers(uid, {
        type: 'announcement',
        title: section === 'recruit' ? "A new hand's being dealt." : "The verdict's in.",
        fromUid: uid,
        text: section === 'recruit' ? 'posted a new event.' : 'posted a new verdict.',
      }).catch(() => {});
    }
  }
}

export async function deleteRecruitPost(post: RecruitPost): Promise<void> {
  // Archive FIRST. Photos are intentionally KEPT in storage — they stay with
  // the archived post until the admin permanently deletes it from Archives.
  const snap = await getDoc(doc(db, 'recruitPosts', post.id));
  if (snap.exists()) {
    const data = snap.data() as any;
    const { archiveItem, snapshotComments } = await import('./archiveService');
    await archiveItem({
      type: 'recruit_post',
      section: 'Recruit',
      title: `Recruit post (${data.status ?? 'draft'})`,
      ownerUid: auth.currentUser?.uid ?? '',
      deletedByUid: auth.currentUser?.uid ?? '',
      restorePath: `recruitPosts/${post.id}`,
      payload: data,
      comments: await snapshotComments(`recruitPosts/${post.id}/comments`),
      rsvps: await snapshotComments(`recruitPosts/${post.id}/rsvps`),
    });
  }
  await deleteDoc(doc(db, 'recruitPosts', post.id));
  for (const sub of ['comments', 'rsvps']) {
    try {
      const snap = await getDocs(collection(db, 'recruitPosts', post.id, sub));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
        await batch.commit().catch(() => {});
      }
    } catch { /* parent is already gone */ }
  }
}

export function listenRecruitRsvpSummary(
  postId: string,
  uid: string,
  cb: (summary: RecruitRsvpSummary) => void,
  onError?: (error: unknown) => void,
): () => void {
  return onSnapshot(collection(db, 'recruitPosts', postId, 'rsvps'), snap => {
    const summary: RecruitRsvpSummary = { going: 0, maybe: 0, notGoing: 0, ownChoice: null };
    for (const item of snap.docs) {
      const status = item.data().status;
      if (status === 'going') summary.going += 1;
      else if (status === 'maybe') summary.maybe += 1;
      else if (status === 'not_going') summary.notGoing += 1;
      if (item.id === uid && (status === 'going' || status === 'maybe' || status === 'not_going')) {
        summary.ownChoice = status;
      }
    }
    cb(summary);
  }, error => onError?.(error));
}

export async function setRecruitRsvp(postId: string, uid: string, status: RecruitRsvp): Promise<void> {
  await setDoc(doc(db, 'recruitPosts', postId, 'rsvps', uid), {
    uid,
    status,
    updatedAt: serverTimestamp(),
  });
}

// ── Photos ────────────────────────────────────────────────────────────────────

export async function uploadRecruitPhoto(_postId: string, localUri: string, mime?: string): Promise<string> {
  const adminUid = auth.currentUser?.uid;
  if (!adminUid) throw new Error('Not signed in');
  const path = `users/${adminUid}/admin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.jpg`;
  const result = await uploadMedia(localUri, path, mime ?? 'image/jpeg');
  if (!result.url?.startsWith('jhmedia://')) {
    throw new Error('Media upload did not return a portable Recruit photo URL.');
  }
  return result.url;
}

export async function deleteRecruitPhoto(path: string): Promise<void> {
  const mediaPath = replitMediaPath(path);
  if (mediaPath && /^users\/[\w-]+\/admin-[\w-]+-[\w-]+\.jpg$/.test(mediaPath)) {
    await deleteMediaObject(mediaPath);
  }
}

// Simple in-memory cache so cards/viewer don't refetch the same photo bytes.
const photoCache = new Map<string, Promise<string>>();

export function getRecruitPhotoUri(path: string): Promise<string> {
  let p = photoCache.get(path);
  if (!p) {
    const mediaUrl = path.startsWith('jhmedia://') ? resolveMediaUrl(path) : undefined;
    p = mediaUrl
      ? Promise.resolve(mediaUrl)
      : fetchProtectedDataUri(path, 'image/jpeg').catch(e => {
        photoCache.delete(path);
        throw e;
      });
    photoCache.set(path, p);
  }
  return p;
}
