from unittest import mock


def review_every_document(testcase):
    """For tests of the review steps (verify, return, publish): LYDO reviews every document, not only the key ones."""
    patcher = mock.patch('apps.sk_requirements.states.KEY_DOCUMENTS', ('cbydp', 'abyip', 'annual_budget', 'quarterly_cash', 'monthly_pr',
                                                                      'annex_h', 'policies', 'minutes', 'kk_assembly', 'linggo_kabataan'))
    patcher.start()
    testcase.addCleanup(patcher.stop)
    every_sk_represents(testcase)


def every_sk_represents(testcase):
    """For tests that are about something else than who submits: any SK official of a barangay counts as its representative."""
    for target in ('apps.sk_requirements.representative.is_representative',):
        patcher = mock.patch(target, lambda user, barangay: bool(barangay) and getattr(user, 'youth_type', '') == 'sk')
        patcher.start()
        testcase.addCleanup(patcher.stop)
