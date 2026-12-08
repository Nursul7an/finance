import { describe, expect, it } from 'vitest';
import { anonymize } from './client';

describe('анонимизация', () => {
  it('заменяет имена контрагентов с падежами и восстанавливает их', () => {
    const a = anonymize('вернул Азамату 10000', ['Азамат', 'Нурлан']);
    expect(a.text).toBe('вернул Контрагент 1 10000');
    expect(a.restore('Контрагент 1')).toBe('Азамат');
  });
  it('не трогает текст без имён', () => {
    expect(anonymize('зерно для кофейни 22400', ['Азамат']).text).toBe('зерно для кофейни 22400');
  });
});
