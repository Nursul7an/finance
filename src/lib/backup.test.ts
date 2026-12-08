import { describe, expect, it } from 'vitest';
import { decryptBackup, encryptBackup, WrongPassword } from './backup';

describe('резервная копия', () => {
  it('шифрует и расшифровывает', async () => {
    const data = { wallets: [{ id: 1, name: 'Наличные', opening: 100 }] };
    const file = await encryptBackup('пароль-123', data);
    expect(file).not.toContain('Наличные');
    expect(await decryptBackup('пароль-123', file)).toEqual(data);
  });
  it('неверный пароль', async () => {
    const file = await encryptBackup('a', { x: [] });
    await expect(decryptBackup('b', file)).rejects.toBeInstanceOf(WrongPassword);
  });
});
