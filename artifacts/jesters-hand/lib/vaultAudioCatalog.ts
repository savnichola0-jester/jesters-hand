export interface VaultAudioTrack {
  id: string;
  title: string;
  available: boolean;
  chapter?: number;
}

const volumeHeadings = [
  'Izzy Vol. I',
  'Izzy Vol. II',
  'Foster Vol. I',
  'Foster Vol. II',
  'Foster Vol. III',
  'Foster Vol. IV',
  'Foster Vol. V',
  'Foster Vol. VI',
  'Izzy Vol. III',
  'Foster Vol. VII',
  'Foster Vol. VIII',
  'Foster Vol. IX',
  'Foster Vol. X',
  'Izzy Vol. IV',
  'Foster Vol. XI',
  'Foster Vol. XII',
  'Izzy Vol. V',
  'Foster Vol. XIII',
  'Izzy Vol. VI',
  'Foster Vol. XIV',
  'Izzy Vol. VII',
  'Izzy Vol. VIII',
  'Atlas Vol. I',
  'Foster Vol. XV',
  'Naylor Vol. I',
  'Izzy Vol. IX',
  'Foster Vol. XVI',
  'Caizer Vol. I',
  'Foster Vol. XVII',
  'Caizer Vol. II',
  'Caizer Vol. III',
  'Caizer Vol. IV',
  'Caizer Vol. V',
  'Caizer Vol. VI',
  'Jayden Vol. I',
  'Foster Vol. XVIII',
  'Caizer Vol. VII',
  'Foster Vol. XIX',
  'Jayden Vol. II',
  'Caizer Vol. VIII',
  'Jayden Vol. III',
  'Naylor Vol. II',
  'Jayden Vol. IV',
  'Foster Vol. XX',
];

export const JESTERS_WHISPER_TRACKS: VaultAudioTrack[] = [
  { id: 'opening-credits', title: 'Opening Credits', available: true },
  ...volumeHeadings.map((title, index) => {
    const chapter = index + 1;
    return {
      id: `chapter-${String(chapter).padStart(2, '0')}`,
      title: `Chapter ${chapter}: ${title}`,
      available: chapter <= 4,
      chapter,
    };
  }),
  { id: 'closing-credits', title: 'Closing Credits', available: false },
];
