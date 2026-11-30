// An OpenAI chat request as one model step: the conversation, the caller's tools, what it asks of
// the output, and the gateway's ceiling on tokens. Made-up words only.
import { ChatRequest } from '@buffcore/contracts/gateway';
import { describe, expect, it } from 'vitest';
import { prepare } from './messages.ts';

const request = (fields: Record<string, unknown>) =>
  ChatRequest.parse({ model: 'anthropic/claude-haiku-5-5', ...fields });

describe('a chat request as one model step', () => {
  it('turns the conversation into the model’s messages, tool calls and results included', () => {
    const { step } = prepare(
      request({
        messages: [
          { role: 'developer', content: 'Answer briefly.' },
          { role: 'system', content: [{ type: 'text', text: 'Be kind.' }] },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Weather?' },
              { type: 'text', text: 'Lisbon.' },
            ],
          },
          {
            role: 'assistant',
            content: 'Looking.',
            tool_calls: [
              {
                id: 'c1',
                type: 'function',
                function: { name: 'get_weather', arguments: '{"city":"Lisbon"}' },
              },
              { id: 'c2', type: 'function', function: { name: 'get_time', arguments: 'not json' } },
            ],
          },
          { role: 'tool', tool_call_id: 'c1', content: 'Sunny' },
          { role: 'assistant', content: 'Sunny in Lisbon.' },
        ],
      }),
      4096,
    );
    expect(step.messages).toEqual([
      { role: 'system', content: 'Answer briefly.' },
      { role: 'system', content: 'Be kind.' },
      { role: 'user', content: 'Weather?\nLisbon.' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Looking.' },
          {
            type: 'tool-call',
            toolCallId: 'c1',
            toolName: 'get_weather',
            input: { city: 'Lisbon' },
          },
          { type: 'tool-call', toolCallId: 'c2', toolName: 'get_time', input: 'not json' },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c1',
            toolName: 'get_weather',
            output: { type: 'text', value: 'Sunny' },
          },
        ],
      },
      { role: 'assistant', content: 'Sunny in Lisbon.' },
    ]);
  });

  it('keeps the tools, the tool choice and the output asked for', () => {
    const tool = {
      type: 'function',
      function: { name: 'get_weather', parameters: { type: 'object' } },
    };
    const { step, input, models } = prepare(
      request({
        models: ['openai/gpt-6-luna', 'anthropic/claude-haiku-5-5'],
        messages: [{ role: 'user', content: 'Hi' }],
        tools: [tool],
        tool_choice: { type: 'function', function: { name: 'get_weather' } },
        response_format: { type: 'json_object' },
        stop: 'END',
        temperature: 0.2,
        top_p: 0.9,
        seed: 7,
      }),
      4096,
    );
    expect(models).toEqual(['anthropic/claude-haiku-5-5', 'openai/gpt-6-luna']);
    expect(step).toMatchObject({
      tools: { get_weather: { parameters: { type: 'object' } } },
      toolChoice: { tool: 'get_weather' },
      json: {},
      stopSequences: ['END'],
      temperature: 0.2,
      topP: 0.9,
      seed: 7,
    });
    expect(input).toEqual({
      messages: [{ role: 'user', content: 'Hi' }],
      tools: [tool],
      tool_choice: { type: 'function', function: { name: 'get_weather' } },
      response_format: { type: 'json_object' },
    });
  });

  it('writes at most the gateway’s ceiling, and nothing asked of the output by default', () => {
    const messages = [{ role: 'user', content: 'Hi' }];
    expect(prepare(request({ messages, max_tokens: 50_000 }), 4096).step.maxOutputTokens).toBe(
      4096,
    );
    expect(
      prepare(request({ messages, max_completion_tokens: 300 }), 4096).step.maxOutputTokens,
    ).toBe(300);
    const plain = prepare(
      request({ messages, response_format: { type: 'text' }, tool_choice: 'none' }),
      4096,
    );
    expect(plain.step).toMatchObject({ maxOutputTokens: 4096, toolChoice: 'none' });
    expect(plain.step.json).toBeUndefined();
    expect(plain.step.tools).toBeUndefined();
  });
});
