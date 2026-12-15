export type DailyTaskType = 'link' | 'video_ad';

export interface DailyTaskItem {
  id: string;
  order: string;
  title: string;
  description: string;
  taskType: DailyTaskType;
  url: string;
  vastTagUrl?: string;
  minXp: number;
  maxXp: number;
}

export const DAILY_TASK_EXTERNAL_URL = 'https://affectionatestorage.com/RvBpC4';
export const DAILY_TASK_VAST_TAG_URL =
  'https://smooth-survey.com/dSmzFKzLd.G/NYvnZKGRUe/oe/mf9WuYZfUIl/kEP/T/cJ3-MOzjA/xiOTTlcpt/NFz/c/z/MOD-IIwnM-Qk';
export const DAILY_TASK_MIN_XP = 7;
export const DAILY_TASK_MAX_XP = 10;

export const DAILY_TASKS: DailyTaskItem[] = [
  {
    id: 'task_01',
    order: '01',
    title: 'Morning Community Check-In',
    description: 'Open today’s community partner link and return to earn 7–10 XP.',
    taskType: 'link',
    url: DAILY_TASK_EXTERNAL_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_02',
    order: '02',
    title: 'Featured Video Spotlight',
    description: 'Watch a short sponsored video ad in full to earn 7–10 XP.',
    taskType: 'video_ad',
    url: DAILY_TASK_EXTERNAL_URL,
    vastTagUrl: DAILY_TASK_VAST_TAG_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_03',
    order: '03',
    title: 'Kerala Member Discovery',
    description: 'Visit the daily discovery link and return here to boost your level.',
    taskType: 'link',
    url: DAILY_TASK_EXTERNAL_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_04',
    order: '04',
    title: 'Daily Career & Job Check',
    description: 'Check today’s opportunity link and come back to receive 7–10 XP.',
    taskType: 'link',
    url: DAILY_TASK_EXTERNAL_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_05',
    order: '05',
    title: 'Community Video Break',
    description: 'Play and finish the featured video ad to add 7–10 XP.',
    taskType: 'video_ad',
    url: DAILY_TASK_EXTERNAL_URL,
    vastTagUrl: DAILY_TASK_VAST_TAG_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_06',
    order: '06',
    title: 'Community Supporter Bonus',
    description: 'Open the supporter link and switch back to add XP to your profile.',
    taskType: 'link',
    url: DAILY_TASK_EXTERNAL_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_07',
    order: '07',
    title: 'District Highlight Visit',
    description: 'Open the regional highlight link and return to unlock bonus XP.',
    taskType: 'link',
    url: DAILY_TASK_EXTERNAL_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_08',
    order: '08',
    title: 'Afternoon Video Reward',
    description: 'Watch the short video ad until completion to collect 7–10 XP.',
    taskType: 'video_ad',
    url: DAILY_TASK_EXTERNAL_URL,
    vastTagUrl: DAILY_TASK_VAST_TAG_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_09',
    order: '09',
    title: 'Evening Community Roundup',
    description: 'Check the evening community link and return here to earn XP.',
    taskType: 'link',
    url: DAILY_TASK_EXTERNAL_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
  {
    id: 'task_10',
    order: '10',
    title: 'Daily Streak Video Bonus',
    description: 'Watch the final daily video ad in full to maximize today’s XP.',
    taskType: 'video_ad',
    url: DAILY_TASK_EXTERNAL_URL,
    vastTagUrl: DAILY_TASK_VAST_TAG_URL,
    minXp: DAILY_TASK_MIN_XP,
    maxXp: DAILY_TASK_MAX_XP,
  },
];

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function rollDailyTaskXp(): number {
  return Math.floor(Math.random() * (DAILY_TASK_MAX_XP - DAILY_TASK_MIN_XP + 1)) + DAILY_TASK_MIN_XP;
}
