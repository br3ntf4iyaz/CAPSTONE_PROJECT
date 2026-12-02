/**
 * The details of the LYDO office shown on the Need Help page and in the public footer.
 *
 * Only what is filled in here is shown; an empty field is simply left out, so nothing is ever invented.
 * Fill in the rest with the office's real details (address, office hours, telephone, Facebook page).
 */
export const OFFICE = {
  name: 'Local Youth Development Office',
  organization: 'City Government of Lucena',
  email: 'lydolucenacity@gmail.com',
  address: 'Old City Hall Bldg., Allarey St., Brgy. 5, Lucena City, 4301 Quezon',
  hours: '',         // e.g. 'Monday to Friday, 8:00 AM to 5:00 PM'
  phone: '',         // the office telephone number
  facebookUrl: '',   // the full link of the official LYDO Facebook page
}

// the year in the footers: LYDO starts using the system in 2026, and it moves on by itself after that
export const COPYRIGHT_YEAR = Math.max(2026, new Date().getFullYear())
