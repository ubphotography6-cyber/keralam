export interface KeralaDistrict {
  id: string;
  ml: string;
  en: string;
}

export const KERALA_STATE = {
  id: 'kerala',
  ml: 'Kerala',
  en: 'Kerala',
} as const;

export const DEFAULT_SITE_NAME = 'Keralam';
export const DEFAULT_SITE_LOGO = '/assets/aistudio/png_9564fad5.png';

export const KERALA_DISTRICTS: KeralaDistrict[] = [
  { id: 'thiruvananthapuram', ml: 'Thiruvananthapuram', en: 'Thiruvananthapuram' },
  { id: 'kollam', ml: 'Kollam', en: 'Kollam' },
  { id: 'pathanamthitta', ml: 'Pathanamthitta', en: 'Pathanamthitta' },
  { id: 'alappuzha', ml: 'Alappuzha', en: 'Alappuzha' },
  { id: 'kottayam', ml: 'Kottayam', en: 'Kottayam' },
  { id: 'idukki', ml: 'Idukki', en: 'Idukki' },
  { id: 'ernakulam', ml: 'Ernakulam', en: 'Ernakulam' },
  { id: 'thrissur', ml: 'Thrissur', en: 'Thrissur' },
  { id: 'palakkad', ml: 'Palakkad', en: 'Palakkad' },
  { id: 'malappuram', ml: 'Malappuram', en: 'Malappuram' },
  { id: 'kozhikode', ml: 'Kozhikode', en: 'Kozhikode' },
  { id: 'wayanad', ml: 'Wayanad', en: 'Wayanad' },
  { id: 'kannur', ml: 'Kannur', en: 'Kannur' },
  { id: 'kasaragod', ml: 'Kasaragod', en: 'Kasaragod' },
];

export const DEFAULT_CATEGORIES = [
  { id: 'job', ml: 'Job', en: 'Job', isJob: true, active: true, order: 1 },
  { id: 'help', ml: 'Help', en: 'Help', isJob: false, active: true, order: 2 },
  { id: 'event', ml: 'Event', en: 'Event', isJob: false, active: true, order: 3 },
  { id: 'buysell', ml: 'Buy / Sell', en: 'Buy / Sell', isJob: false, active: true, order: 4 },
  { id: 'accommodation', ml: 'Accommodation', en: 'Accommodation', isJob: false, active: true, order: 5 },
  { id: 'general', ml: 'General', en: 'General', isJob: false, active: true, order: 6 },
];

export const MIN_POST_LEVEL = 10;
export const MIN_FIRST_PRIVATE_CHAT_LEVEL = 6;

export const DEFAULT_LEVEL_THRESHOLDS = [
  { level: 1, minXp: 0, ml: 'Newcomer', en: 'Newcomer' },
  { level: 2, minXp: 20, ml: 'Connector', en: 'Connector' },
  { level: 3, minXp: 50, ml: 'Active Member', en: 'Active Member' },
  { level: 4, minXp: 100, ml: 'Helper', en: 'Helper' },
  { level: 5, minXp: 175, ml: 'Guide', en: 'Guide' },
  { level: 6, minXp: 275, ml: 'Community Pillar', en: 'Community Pillar' },
  { level: 7, minXp: 400, ml: 'Senior Member', en: 'Senior Member' },
  { level: 8, minXp: 550, ml: 'Mentor', en: 'Mentor' },
  { level: 9, minXp: 725, ml: 'Leader', en: 'Leader' },
  { level: 10, minXp: 925, ml: 'Trusted Member', en: 'Trusted Member' },
  { level: 11, minXp: 1150, ml: 'Motivator', en: 'Motivator' },
  { level: 12, minXp: 1400, ml: 'Ambassador', en: 'Ambassador' },
  { level: 13, minXp: 1700, ml: 'Organizer', en: 'Organizer' },
  { level: 14, minXp: 2050, ml: 'Guardian', en: 'Guardian' },
  { level: 15, minXp: 2450, ml: 'Distinguished', en: 'Distinguished' },
  { level: 16, minXp: 2900, ml: 'Veteran', en: 'Veteran' },
  { level: 17, minXp: 3400, ml: 'Role Model', en: 'Role Model' },
  { level: 18, minXp: 3950, ml: 'Senior Leader', en: 'Senior Leader' },
  { level: 19, minXp: 4550, ml: 'Champion', en: 'Champion' },
  { level: 20, minXp: 5200, ml: 'Legend', en: 'Legend' },
];

export interface KeralaCity {
  id: string;
  ml: string;
  en: string;
}

export const KERALA_CITIES_BY_DISTRICT: Record<string, KeralaCity[]> = {
  thiruvananthapuram: [
    { id: 'thiruvananthapuram_city', ml: 'Thiruvananthapuram City', en: 'Thiruvananthapuram City' },
    { id: 'kazhakootam', ml: 'Kazhakootam', en: 'Kazhakootam' },
    { id: 'neyyattinkara', ml: 'Neyyattinkara', en: 'Neyyattinkara' },
    { id: 'attingal', ml: 'Attingal', en: 'Attingal' },
    { id: 'nedumangad', ml: 'Nedumangad', en: 'Nedumangad' },
    { id: 'varkala', ml: 'Varkala', en: 'Varkala' },
  ],
  kollam: [
    { id: 'kollam_city', ml: 'Kollam City', en: 'Kollam City' },
    { id: 'karunagappally', ml: 'Karunagappally', en: 'Karunagappally' },
    { id: 'kottarakkara', ml: 'Kottarakkara', en: 'Kottarakkara' },
    { id: 'punalur', ml: 'Punalur', en: 'Punalur' },
    { id: 'paravur_kollam', ml: 'Paravur', en: 'Paravur' },
    { id: 'chathannoor', ml: 'Chathannoor', en: 'Chathannoor' },
  ],
  pathanamthitta: [
    { id: 'pathanamthitta_town', ml: 'Pathanamthitta', en: 'Pathanamthitta' },
    { id: 'thiruvalla', ml: 'Thiruvalla', en: 'Thiruvalla' },
    { id: 'adoor', ml: 'Adoor', en: 'Adoor' },
    { id: 'pandalam', ml: 'Pandalam', en: 'Pandalam' },
    { id: 'ranni', ml: 'Ranni', en: 'Ranni' },
    { id: 'konni', ml: 'Konni', en: 'Konni' },
  ],
  alappuzha: [
    { id: 'alappuzha_town', ml: 'Alappuzha', en: 'Alappuzha' },
    { id: 'cherthala', ml: 'Cherthala', en: 'Cherthala' },
    { id: 'kayamkulam', ml: 'Kayamkulam', en: 'Kayamkulam' },
    { id: 'chengannur', ml: 'Chengannur', en: 'Chengannur' },
    { id: 'mavelikkara', ml: 'Mavelikkara', en: 'Mavelikkara' },
    { id: 'haripad', ml: 'Haripad', en: 'Haripad' },
  ],
  kottayam: [
    { id: 'kottayam_town', ml: 'Kottayam', en: 'Kottayam' },
    { id: 'pala', ml: 'Pala', en: 'Pala' },
    { id: 'changanassery', ml: 'Changanassery', en: 'Changanassery' },
    { id: 'vaikom', ml: 'Vaikom', en: 'Vaikom' },
    { id: 'ettumanoor', ml: 'Ettumanoor', en: 'Ettumanoor' },
    { id: 'kanjirappally', ml: 'Kanjirappally', en: 'Kanjirappally' },
  ],
  idukki: [
    { id: 'thodupuzha', ml: 'Thodupuzha', en: 'Thodupuzha' },
    { id: 'kattappana', ml: 'Kattappana', en: 'Kattappana' },
    { id: 'munnar', ml: 'Munnar', en: 'Munnar' },
    { id: 'adimali', ml: 'Adimali', en: 'Adimali' },
    { id: 'nedumkandam', ml: 'Nedumkandam', en: 'Nedumkandam' },
    { id: 'kumily', ml: 'Kumily', en: 'Kumily' },
  ],
  ernakulam: [
    { id: 'kochi', ml: 'Kochi', en: 'Kochi' },
    { id: 'ernakulam_city', ml: 'Ernakulam', en: 'Ernakulam' },
    { id: 'aluva', ml: 'Aluva', en: 'Aluva' },
    { id: 'kakkanad', ml: 'Kakkanad', en: 'Kakkanad' },
    { id: 'angamaly', ml: 'Angamaly', en: 'Angamaly' },
    { id: 'perumbavoor', ml: 'Perumbavoor', en: 'Perumbavoor' },
    { id: 'muvattupuzha', ml: 'Muvattupuzha', en: 'Muvattupuzha' },
    { id: 'north_paravur', ml: 'North Paravur', en: 'North Paravur' },
  ],
  thrissur: [
    { id: 'thrissur_city', ml: 'Thrissur City', en: 'Thrissur City' },
    { id: 'chalakudy', ml: 'Chalakudy', en: 'Chalakudy' },
    { id: 'irinjalakuda', ml: 'Irinjalakuda', en: 'Irinjalakuda' },
    { id: 'guruvayur', ml: 'Guruvayur', en: 'Guruvayur' },
    { id: 'kodungallur', ml: 'Kodungallur', en: 'Kodungallur' },
    { id: 'kunnamkulam', ml: 'Kunnamkulam', en: 'Kunnamkulam' },
    { id: 'chavakkad', ml: 'Chavakkad', en: 'Chavakkad' },
  ],
  palakkad: [
    { id: 'palakkad_town', ml: 'Palakkad', en: 'Palakkad' },
    { id: 'ottapalam', ml: 'Ottapalam', en: 'Ottapalam' },
    { id: 'shoranur', ml: 'Shoranur', en: 'Shoranur' },
    { id: 'chittur', ml: 'Chittur', en: 'Chittur' },
    { id: 'pattambi', ml: 'Pattambi', en: 'Pattambi' },
    { id: 'mannarkkad', ml: 'Mannarkkad', en: 'Mannarkkad' },
  ],
  malappuram: [
    { id: 'malappuram_town', ml: 'Malappuram', en: 'Malappuram' },
    { id: 'manjeri', ml: 'Manjeri', en: 'Manjeri' },
    { id: 'perinthalmanna', ml: 'Perinthalmanna', en: 'Perinthalmanna' },
    { id: 'tirur', ml: 'Tirur', en: 'Tirur' },
    { id: 'kottakkal', ml: 'Kottakkal', en: 'Kottakkal' },
    { id: 'ponnani', ml: 'Ponnani', en: 'Ponnani' },
    { id: 'nilambur', ml: 'Nilambur', en: 'Nilambur' },
  ],
  kozhikode: [
    { id: 'kozhikode_city', ml: 'Kozhikode City', en: 'Kozhikode City' },
    { id: 'vadakara', ml: 'Vadakara', en: 'Vadakara' },
    { id: 'koyilandy', ml: 'Koyilandy', en: 'Koyilandy' },
    { id: 'feroke', ml: 'Feroke', en: 'Feroke' },
    { id: 'thamarassery', ml: 'Thamarassery', en: 'Thamarassery' },
    { id: 'ramanattukara', ml: 'Ramanattukara', en: 'Ramanattukara' },
  ],
  wayanad: [
    { id: 'kalpetta', ml: 'Kalpetta', en: 'Kalpetta' },
    { id: 'sulthan_bathery', ml: 'Sulthan Bathery', en: 'Sulthan Bathery' },
    { id: 'mananthavady', ml: 'Mananthavady', en: 'Mananthavady' },
    { id: 'meppadi', ml: 'Meppadi', en: 'Meppadi' },
    { id: 'vythiri', ml: 'Vythiri', en: 'Vythiri' },
  ],
  kannur: [
    { id: 'kannur_city', ml: 'Kannur City', en: 'Kannur City' },
    { id: 'thalassery', ml: 'Thalassery', en: 'Thalassery' },
    { id: 'payyanur', ml: 'Payyanur', en: 'Payyanur' },
    { id: 'taliparamba', ml: 'Taliparamba', en: 'Taliparamba' },
    { id: 'mattannur', ml: 'Mattannur', en: 'Mattannur' },
    { id: 'iritty', ml: 'Iritty', en: 'Iritty' },
  ],
  kasaragod: [
    { id: 'kasaragod_town', ml: 'Kasaragod', en: 'Kasaragod' },
    { id: 'kanhangad', ml: 'Kanhangad', en: 'Kanhangad' },
    { id: 'nileshwar', ml: 'Nileshwar', en: 'Nileshwar' },
    { id: 'uppala', ml: 'Uppala', en: 'Uppala' },
    { id: 'cheruvathur', ml: 'Cheruvathur', en: 'Cheruvathur' },
  ],
};

export function getDistrictLabel(districtId: string, _lang: 'ml' | 'en' = 'en'): string {
  const normalized = (districtId || '').trim().toLowerCase();
  if (!normalized || normalized === 'bahrain' || normalized === 'private') {
    return '';
  }
  if (normalized === 'kerala') {
    return KERALA_STATE.en;
  }
  const found = KERALA_DISTRICTS.find((d) => d.id === districtId || d.ml === districtId || d.en === districtId);
  if (!found) return districtId;
  return found.en;
}

export function getCitiesForDistrict(districtId: string): KeralaCity[] {
  return KERALA_CITIES_BY_DISTRICT[districtId] || [];
}

export function getCityLabel(cityValue: string | undefined, districtId: string, _lang: 'ml' | 'en' = 'en'): string {
  if (!cityValue) return '';
  const cities = getCitiesForDistrict(districtId);
  const found = cities.find((c) => c.id === cityValue || c.ml === cityValue || c.en === cityValue);
  if (found) return found.en;
  return cityValue;
}
