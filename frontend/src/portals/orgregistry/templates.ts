/** What each registration document must contain. Shown on screen and downloadable as a Word file to fill in and save as PDF,
 *  so nobody types the members and officers one by one into the form. */
export interface DocTemplate { include: string[]; columns?: string[]; rows?: number; note?: string }

export const DOC_TEMPLATES: Record<string, DocTemplate> = {
  registration_form: {
    include: ['Official name of the organization and date established', 'Address, barangay, contact number and email', 'President or head',
      'Classification (YO or YSO) and affiliation', 'Primary advocacy', 'Purpose of the organization', 'Description of its activities'],
  },
  cbl: { include: ['Name and objectives', 'Who may be a member', 'Duties of each officer', 'How officers are elected', 'Organizational structure', 'Internal policies', 'Signatures of the officers'] },
  officers: {
    include: ['Every officer and adviser, one row each', 'Officers of a Youth Organization are 15 to 30 years old (advisers may be older)', 'For an officer under 18, the signature of a parent or guardian'],
    columns: ['Full name', 'Position', 'Age', 'Barangay or address', 'Contact number', 'Adviser? (yes/no)', 'Parent or guardian signature (if under 18)'], rows: 12,
  },
  masterlist: {
    include: ['Every member in good standing, one row each', 'Members live or study in Lucena City', 'A Youth Organization has members 15 to 30 years old only', 'For a member aged 15 to 17, the signature of a parent or guardian'],
    columns: ['No.', 'Full name', 'Age', 'Gender', 'Barangay', 'Resident or student', 'School (if studying)', 'Parent or guardian signature (if 15 to 17)'], rows: 25,
  },
  endorsement: { include: ['Name of the organization', 'Statement that the signatory endorses or certifies it', 'Name, position, signature and date of the signatory'] },
  action_plan: {
    include: ['Proposed activities for the year', 'Objectives, target beneficiaries, dates and expected outcomes'],
    columns: ['Activity', 'Objective', 'Target beneficiaries', 'Proposed date', 'Expected outcome'], rows: 8,
  },
  sec: { include: ['Only if registered with the SEC: the certificate of registration and Articles of Incorporation'], note: 'Upload the SEC documents themselves. No template is needed.' },
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Saves the template as a .doc file (a page Word opens and edits). */
export function downloadTemplate(code: string, title: string, organization: string) {
  const t = DOC_TEMPLATES[code]
  if (!t) return
  const table = t.columns
    ? `<table border="1" cellpadding="5" style="border-collapse:collapse;width:100%"><tr>${t.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${
      Array.from({ length: t.rows ?? 10 }, (_, i) => `<tr>${t.columns!.map(c => `<td>${c === 'No.' ? i + 1 : '&nbsp;'}</td>`).join('')}</tr>`).join('')}</table>`
    : t.include.map(x => `<h3>${esc(x)}</h3><p>&nbsp;</p><p>&nbsp;</p>`).join('')
  const html = `<html><head><meta charset="utf-8"><style>@page{size:${t.columns ? '11in 8.5in' : '8.5in 11in'};margin:0.8in}body{font-family:Arial;font-size:11pt}</style></head><body>
<h2 style="text-align:center">${esc(title)}</h2><p style="text-align:center">${esc(organization || 'Name of organization')}</p>
<p><i>What to include:</i></p><ul>${t.include.map(x => `<li><i>${esc(x)}</i></li>`).join('')}</ul>${table}
<p><br>Prepared by: ______________________ &nbsp; Date: ______________</p></body></html>`
  const url = URL.createObjectURL(new Blob(['﻿' + html], { type: 'application/msword' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}-template.doc`
  a.click()
  URL.revokeObjectURL(url)
}
