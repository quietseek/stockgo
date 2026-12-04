import { describe, expect, it } from 'vitest';
import { filterProviderModels } from './ModelCombobox';
import type { ProviderModel } from '../../types/domain';

const SAMPLE_MODELS: ProviderModel[] = [
  { id: 'deepseek-v4.1-flash', ownedBy: 'deepseek' },
  { id: 'gpt-4o-mini', ownedBy: 'openai' },
  { id: 'claude-sonnet-4-20250514', displayName: 'Claude Sonnet 4' },
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
];

describe('filterProviderModels', () => {
  it('returns all models when query is empty or whitespace', () => {
    expect(filterProviderModels(SAMPLE_MODELS, '')).toHaveLength(4);
    expect(filterProviderModels(SAMPLE_MODELS, '   ')).toHaveLength(4);
  });

  it('matches case-insensitively across multiple space-separated tokens', () => {
    const res = filterProviderModels(SAMPLE_MODELS, 'DEEPSEEK flash');
    expect(res.map((m) => m.id)).toEqual(['deepseek-v4.1-flash']);
  });

  it('matches against displayName and ownedBy metadata', () => {
    expect(filterProviderModels(SAMPLE_MODELS, 'sonnet 4').map((m) => m.id)).toEqual([
      'claude-sonnet-4-20250514',
    ]);
    expect(filterProviderModels(SAMPLE_MODELS, 'openai').map((m) => m.id)).toEqual(['gpt-4o-mini']);
  });
});
