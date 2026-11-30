/**
 * Synthetic AI spend for the AI › Usage and costs scenes, on 12 October 2026. Made up. Generation
 * ran twice this month (the two tall days); `notes.ask` reached its daily cap today.
 */

/** 30 days of spend ending today, oldest first: a quiet weekly rhythm and two generation runs. */
const days = Array.from({ length: 30 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 8, 13 + i));
  const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
  const base = weekend ? 210_000 : 420_000 + ((i * 37_000) % 160_000);
  const generation = i === 17 ? 1_840_000 : i === 27 ? 1_260_000 : 0;
  return { day: date.toISOString().slice(0, 10), costMicroUsd: base + generation };
});

export const usage = {
  today: { calls: 812, costMicroUsd: 618_400 },
  month: { calls: 9_430, costMicroUsd: 7_912_600, tokensIn: 8_210_400, tokensOut: 512_300 },
  days,
  groups: {
    purpose: [
      {
        key: 'content.generate.tip',
        calls: 46,
        tokensIn: 1_920_000,
        tokensOut: 188_000,
        costMicroUsd: 3_100_000,
      },
      {
        key: 'notes.ask',
        calls: 2_310,
        tokensIn: 2_840_000,
        tokensOut: 176_400,
        costMicroUsd: 2_350_600,
      },
      {
        key: 'content.qa',
        calls: 138,
        tokensIn: 610_000,
        tokensOut: 41_200,
        costMicroUsd: 1_860_000,
      },
      {
        key: 'notes.title',
        calls: 6_936,
        tokensIn: 2_840_400,
        tokensOut: 106_700,
        costMicroUsd: 602_000,
      },
    ],
    class: [
      {
        key: 'authoring',
        calls: 7_120,
        tokensIn: 5_370_400,
        tokensOut: 335_900,
        costMicroUsd: 5_562_000,
      },
      {
        key: 'personal',
        calls: 2_310,
        tokensIn: 2_840_000,
        tokensOut: 176_400,
        costMicroUsd: 2_350_600,
      },
    ],
    provider: [
      {
        key: 'google-vertex',
        calls: 3_904,
        tokensIn: 4_180_000,
        tokensOut: 312_600,
        costMicroUsd: 4_320_400,
      },
      {
        key: 'anthropic',
        calls: 5_526,
        tokensIn: 4_030_400,
        tokensOut: 199_700,
        costMicroUsd: 3_592_200,
      },
    ],
    model: [
      {
        key: 'gemini-2.5-pro',
        provider: 'google-vertex',
        calls: 46,
        tokensIn: 1_920_000,
        tokensOut: 188_000,
        costMicroUsd: 3_100_000,
      },
      {
        key: 'claude-sonnet-5',
        provider: 'anthropic',
        calls: 138,
        tokensIn: 610_000,
        tokensOut: 41_200,
        costMicroUsd: 1_860_000,
      },
      {
        key: 'claude-haiku-5-5',
        provider: 'anthropic',
        calls: 5_388,
        tokensIn: 3_420_400,
        tokensOut: 158_500,
        costMicroUsd: 1_732_200,
      },
      {
        key: 'gemini-2.5-flash',
        provider: 'google-vertex',
        calls: 3_858,
        tokensIn: 2_260_000,
        tokensOut: 124_600,
        costMicroUsd: 1_220_400,
      },
    ],
  },
  purposes: [
    { purpose: 'content.generate.tip', todayMicroUsd: 0, dailyCapMicroUsd: null },
    { purpose: 'notes.ask', todayMicroUsd: 500_000, dailyCapMicroUsd: 500_000 },
    { purpose: 'content.qa', todayMicroUsd: 0, dailyCapMicroUsd: null },
    { purpose: 'notes.title', todayMicroUsd: 118_400, dailyCapMicroUsd: 2_000_000 },
  ],
};
