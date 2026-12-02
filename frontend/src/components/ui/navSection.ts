/**
 * Which tab of the header a page belongs to. A page reached from a section (a job from Opportunities, the SK Directory from
 * Community) keeps that section lit, and the public and signed-in addresses of the same place count as one.
 */
const SECTIONS: string[][] = [
  ['/news', '/news-feed'],
  ['/learn', '/lms', '/badges', '/certificates'],
  ['/events', '/calendar'],
  ['/opportunities', '/jobs', '/scholarships', '/schools', '/my-applications'],
  ['/community', '/sk-directory', '/sk-feedback', '/organizations', '/people'],
  ['/resources', '/library'],
  ['/participate', '/surveys', '/polls', '/feedback', '/my-participation'],
  ['/help', '/help-center'],
  ['/sk-compliance', '/sk-requirements'],
]

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + '/')

/** True when the page at `pathname` belongs to the tab that leads to `to`. Home tabs match only themselves. */
export function inSection(to: string, pathname: string): boolean {
  if (to === '/' || to === '/dashboard') return pathname === to
  const section = SECTIONS.find(s => s.includes(to))
  return (section ?? [to]).some(base => under(pathname, base))
}
