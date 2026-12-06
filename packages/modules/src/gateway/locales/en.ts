/** AI gateway strings: the English source. Its errors reach other apps in OpenAI's shape. */
export default {
  'gateway.errors.invalidKey':
    "This needs a working gateway key, sent as Authorization: Bearer followed by the key. The key is missing, unknown, revoked or expired, or isn't a gateway key.",
  'gateway.errors.invalidRequest': "The request isn't valid: {problem}.",
  'gateway.errors.modelNotFound':
    'There is no model {model} here. Name one from GET /v1/gateway/models, written as provider/model.',
  'gateway.errors.modelNotAllowed': 'No model you named can answer this request here: {reasons}.',
  'gateway.errors.modelResting':
    'The models you named are resting after a rate limit or a server error. Try again in a minute.',
  'gateway.errors.modelFailed': "The model couldn't finish an answer: {reason}.",
  'gateway.errors.switchedOff': 'The AI gateway is switched off for now. Try again later.',
  'gateway.errors.dailyCap':
    'The AI gateway reached its daily cost cap. It opens again tomorrow (UTC).',
  'gateway.switches.ai.gateway':
    "Calls from other apps through the AI gateway's OpenAI-compatible endpoint.",
} satisfies Record<string, string>;
