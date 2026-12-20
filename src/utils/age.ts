export const MIN_SITE_AGE = 18;
export const MAX_SITE_AGE = 120;

const DOB_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMaxDobFor18Plus(): string {
  const now = new Date();
  const cutoff = new Date(now.getFullYear() - MIN_SITE_AGE, now.getMonth(), now.getDate());
  return formatLocalDate(cutoff);
}

export function getMinDob(): string {
  const now = new Date();
  const earliest = new Date(now.getFullYear() - MAX_SITE_AGE, now.getMonth(), now.getDate());
  return formatLocalDate(earliest);
}

export function calculateAgeFromDob(dob: string): number | null {
  const trimmed = dob.trim();
  const match = DOB_REGEX.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const birthDate = new Date(year, month - 1, day);
  if (
    birthDate.getFullYear() !== year ||
    birthDate.getMonth() !== month - 1 ||
    birthDate.getDate() !== day
  ) {
    return null;
  }

  const today = new Date();
  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age -= 1;
  }

  if (age < 0 || age > MAX_SITE_AGE) return null;
  return age;
}

export function isValidAdultDob(dob: string): boolean {
  const age = calculateAgeFromDob(dob);
  return age !== null && age >= MIN_SITE_AGE && age <= MAX_SITE_AGE;
}
