/** What the person reads when an agent's ACP turn fails or leaves something out. */
export const en = {
  'acp.signedOut': 'The agent is not signed in. Sign in with its own steps, then try again.',
  'acp.old': 'This version of the agent is too old for the studio. Update it, then try again.',
  'acp.noResume':
    'The agent can’t continue an earlier conversation. Start a new chat to keep working.',
  'acp.crashed': 'The agent stopped unexpectedly before it finished.',
  'acp.refusal': 'The agent declined to do this request.',
  'acp.cancelled': 'The turn was stopped.',
  'acp.noImages': 'The agent doesn’t take images, so the attached images were left out.',
  'acp.protocol': 'The studio couldn’t understand the agent’s answer.',
  'acp.mode':
    'The agent offers no mode that asks before it acts, so the studio didn’t start the turn.',
  'acp.timeout': 'The agent took too long, so the turn was stopped.',
  'acp.line.config': 'Settings in effect: mode {mode}, model {model}, effort {effort}.',
  'acp.line.notApplied': 'The agent didn’t apply these settings: {settings}.',
  'acp.line.unknownMode':
    'The agent kept a mode the studio doesn’t know ({mode}), so it may act without asking. From here on the studio runs it at You drive at most.',
  'acp.line.noMode':
    'The agent hasn’t said which mode it runs in, so it may act without asking. From here on the studio runs it at You drive at most.',
  'acp.line.review': 'This agent runs at Review: it isn’t on Autopilot yet.',
  'acp.line.unreliable':
    'This agent may act without asking, so the studio runs it at You drive at most.',
  'acp.line.usage': 'Usage reported by the agent: {used} of {size} tokens.',
  'acp.line.usageCost': 'Usage reported by the agent: {used} of {size} tokens, cost {cost}.',
  'acp.line.default': 'default',
  'acp.line.freshNext':
    'The agent’s session can’t be kept, so the next turn starts a fresh conversation.',
  'acp.leftRunning': 'ape: left running, identity not proven: pid {pid} {name}',
} as const;
