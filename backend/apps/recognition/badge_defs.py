"""The badges the platform gives, and exactly how each one is earned.

Every badge here is earned by something a person can really do on the platform. Nothing is
promised that has no way to be earned. This file only holds the plain text; the checks are in awards.py.
"""

# name, category, description, criteria (the "how to earn" text shown on the Badges page), only_for (empty = every account)
BADGES = [
    ('Course Completer', 'course', 'Completed your first course on the LYDO learning platform.',
     'Finish every lesson of any course in Learn.', ''),
    ('Learning Streak', 'course', 'Completed 3 or more courses.',
     'Finish 3 courses in Learn.', ''),
    ('Governance Star', 'governance', 'Took part in a town hall or a consultation with LYDO.',
     'Register for a Town Hall or Consultation event, then check in with the event code.', ''),
    ('SK Champion', 'governance', 'An SK member whose compliance document was verified by LYDO.',
     'Submit a compliance document in SK Compliance that LYDO verifies.', 'sk'),
    ('Internship Ready', 'internship', 'Completed your profile and uploaded all required documents.',
     'Complete your profile to 100%: photo, details, skills, interests, a verified email and a verified ID.', ''),
    ('Career Starter', 'internship', 'Applied for a job or a scholarship through the platform.',
     'Apply for a job or a scholarship in Opportunities.', ''),
    ('Community Builder', 'project', 'Showed up at 3 or more LYDO events.',
     'Check in to 3 different events.', ''),
    ('Project Leader', 'project', 'Registered a youth organization that LYDO approved.',
     'Register your youth organization in Organizations and get it approved.', 'general_youth,youth_org_leader'),
    ('Team Player', 'project', 'Became an approved member of a youth organization.',
     'Apply to join an organization in Organizations and get accepted.', 'general_youth,youth_org_leader'),
    ('First Steps', 'special', 'Verified your email and joined the platform.',
     'Verify your email address.', ''),
    ('Verified Youth', 'special', 'Your identity is verified by LYDO.',
     'Verify your ID in Verify ID.', ''),
    ('Event Goer', 'special', 'Checked in to your first event.',
     'Register for an event and check in with the event code.', ''),
    ('Voice of the Youth', 'special', 'Answered a LYDO survey.',
     'Answer a survey in Participate.', ''),
    ('Poll Voter', 'special', 'Voted in a LYDO poll.',
     'Vote in a poll in Participate.', ''),
    ('Community Voice', 'special', 'Shared your first post in the community feed.',
     'Write a post in Community.', ''),
    ('Points Collector', 'special', 'Earned 20 or more participation credits.',
     'Check in to events and finish courses to earn credits (5 per event, 10 per course).', ''),
]

# Badges that cannot be earned on the platform, so they are hidden instead of promising something impossible.
RETIRED = ['Leaderboard Top 10']
