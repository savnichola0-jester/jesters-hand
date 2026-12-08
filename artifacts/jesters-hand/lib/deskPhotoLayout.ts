/** Normalized framing is independent of screen size and leaves source bytes intact. */
export interface DeskPhotoAdjustment {
  zoom: number;
  x: number;
  y: number;
}

export function normalizeDeskPhotoAdjustment(raw: unknown): DeskPhotoAdjustment {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const finite = (key: string, fallback: number, min: number, max: number) =>
    typeof value[key] === 'number' && Number.isFinite(value[key])
      ? Math.max(min, Math.min(max, value[key] as number)) : fallback;
  return { zoom: finite('zoom', 1, 1, 4), x: finite('x', 0, -1, 1), y: finite('y', 0, -1, 1) };
}

export function deskPhotoGeometry(
  frameWidth: number, frameHeight: number, imageWidth: number, imageHeight: number,
  raw?: DeskPhotoAdjustment,
) {
  const adjustment = normalizeDeskPhotoAdjustment(raw);
  const cover = Math.max(frameWidth / Math.max(1, imageWidth), frameHeight / Math.max(1, imageHeight));
  const width = imageWidth * cover * adjustment.zoom;
  const height = imageHeight * cover * adjustment.zoom;
  return {
    width, height,
    left: (frameWidth - width) / 2 + adjustment.x * Math.max(0, width - frameWidth) / 2,
    top: (frameHeight - height) / 2 + adjustment.y * Math.max(0, height - frameHeight) / 2,
  };
}

export const DESK_PHOTO_ASPECTS: Record<string, number> = {
  front_featured_photo: 1.6, continuation_featured_photo: 1.6,
  main_photo: 2.15, side_column_photo: 1.35, short_notes_photo: 1.4,
  feature_photo: 1.7, editor_note_photo: 1.4, serial_photo: 2, closer_photo: 2,
  special_photo: 1.5, behind_story_photo: 1.4, reader_notes_photo: 1.4,
  from_desk_photo: 1.2, from_desk_caption_photo: 1.4,
  upcoming_photo_1: 1.45, upcoming_photo_2: 1.45,
  archive_spotlight_photo_1: 1.35, archive_spotlight_photo_2: 1.35, archive_spotlight_photo_3: 1.35,
  reader_favorites_photo: 1.4,
  archive_photo_1: 1, archive_photo_2: 1, archive_photo_3: 1,
  whisper_photo: 1.3, trusted_people_photo: 1.35,
};
