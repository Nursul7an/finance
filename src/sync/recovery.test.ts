import { describe, expect, it } from 'vitest';
import { parseRecovery } from './recovery';

describe('ссылка сброса пароля', () => {
  it('ключи берутся только из ссылки сброса', () => {
    expect(parseRecovery('#access_token=a&refresh_token=r&type=recovery')).toEqual({ access: 'a', refresh: 'r' });
    expect(parseRecovery('#access_token=a&refresh_token=r&type=magiclink')).toBeNull();
    expect(parseRecovery('#/operations')).toBeNull();
    expect(parseRecovery('#/add?type=transfer')).toBeNull();
  });
  it('устаревшая ссылка объясняется', () => {
    expect(parseRecovery('#error=access_denied&error_code=otp_expired')).toHaveProperty('error');
  });
});
