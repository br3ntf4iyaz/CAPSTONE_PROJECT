/**
 * The words people read for the stored values of jobs, scholarships and schools.
 * The stored values (full_time, government, ...) never change, so old records keep working; only what is shown is formal.
 * A value that is not listed is shown in Title Case, never in lowercase.
 */
export const JOB_TYPE_LABELS: Record<string, string> = {
  full_time: 'Full Time', part_time: 'Part Time', contract: 'Contract', internship: 'Internship', volunteer: 'Volunteer',
}

export const INDUSTRY_LABELS: Record<string, string> = {
  government: 'Government', private: 'Private', ngo: 'Nonprofit', education: 'Education', health: 'Healthcare', tech: 'Technology',
  business: 'Business', engineering: 'Engineering', agriculture: 'Agriculture', other: 'Other',
}

export const SCHOLARSHIP_PROVIDER_LABELS: Record<string, string> = {
  government: 'Government', local_government: 'Local Government', private: 'Private', ngo: 'NGO',
}

export const SCHOLARSHIP_CATEGORY_LABELS: Record<string, string> = {
  tuition: 'Tuition Grant', stem: 'STEM / Science', vocational: 'Vocational / TESDA', youth_leadership: 'Youth Leadership',
  board_exam: 'Board Exam Review', private: 'Private Sector', loan: 'Educational Loan', assistance: 'Financial Assistance', other: 'Other',
}

export const SCHOOL_TYPE_LABELS: Record<string, string> = {
  public: 'Public', private: 'Private', state_university: 'State University', technical_vocational: 'Technical-Vocational',
}

const KEEP_UPPER = new Set(['sk', 'ngo', 'stem', 'tesda', 'tvet', 'lydo', 'shs', 'gwa'])

/** school_based -> "School Based"; ngo -> "NGO". */
export function titleCase(value: string | null | undefined): string {
  return (value ?? '').split(/[_\s]+/).filter(Boolean).map(w => (KEEP_UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ')
}

/** The formal label of a stored value, from the table given, else in Title Case. */
export function formalLabel(labels: Record<string, string>, value: string | null | undefined): string {
  if (!value) return ''
  return labels[value] ?? labels[value.toLowerCase()] ?? titleCase(value)
}
