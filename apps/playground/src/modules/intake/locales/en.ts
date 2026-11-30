export default {
  'intake.question': 'How often would you order?',
  'intake.frequency.weekly': 'Weekly',
  'intake.frequency.monthly': 'Monthly',
  'intake.frequency.rarely': 'Rarely',
  'intake.consent.email': 'Email about offers from the intake form',
  'intake.consent.title': 'Email consent',
  'intake.consent.body':
    'I agree to receive email offers based on my intake answers. I can withdraw this consent at any time.',
  'intake.actions.email_members': 'Email intake respondents',
  'intake.effects.email':
    'Emails only current intake respondents who personally agreed to email and allow these messages. A sent email cannot be recalled.',
  'intake.campaign.label': 'Intake email offers',
  'intake.example.question':
    'Email the people who answered weekly to the intake form and agreed to email. From the answers, propose a campaign to reach them. Read the answers and discovery first, then draft one email step for my approval.',
  'intake.example.answer':
    'Weekly respondents want a regular order. Propose a weekly-order invitation campaign, starting with one email to the weekly respondents who agreed to email. Review the copy and recipients, then approve once.',
  'intake.example.title': 'Invite weekly orders',
  'intake.example.summary': 'Invite consenting weekly respondents to try a weekly order.',
  'intake.example.subject': 'Would a weekly order work for you?',
  'intake.example.message':
    'You told us you would order weekly. Would you like to try a weekly order? Reply to tell us what would work for you.',
  'intake.eval.liveRequired': 'Live evaluation requires APE_AI_MODE=live and APE_ALLOW_LIVE_AI=1.',
  'intake.eval.answer': 'Answer',
  'intake.eval.plan': 'Plan',
  'intake.eval.reached': 'Reached',
  'intake.eval.pass':
    'PASS: the answers and consent were read; one approval sent one email to each agreed weekly respondent, with its audit line.',
  'intake.eval.fail': 'FAIL: the founder example did not meet its outcome checks.',
} satisfies Record<string, string>;
