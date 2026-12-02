import { cleanName, isValidName, nameKeyOf } from './queue.model';

describe('cleanName', () => {
  it('collapses spaces and trims', () => {
    expect(cleanName('  Sam   K  ')).toBe('Sam K');
    expect(cleanName('Sam\t\nK')).toBe('Sam K');
  });
  it('keeps capitals', () => {
    expect(cleanName('Sam')).toBe('Sam');
  });
});

describe('nameKeyOf', () => {
  it('ignores capitals and extra spaces', () => {
    expect(nameKeyOf('  SAM   k ')).toBe('sam k');
    expect(nameKeyOf('Sam K')).toBe(nameKeyOf('sam   k'));
  });
});

describe('isValidName', () => {
  it('accepts normal names', () => {
    expect(isValidName('Sam')).toBe(true);
    expect(isValidName('Zoë O’Brien')).toBe(true);
    expect(isValidName('a'.repeat(40))).toBe(true);
  });
  it('rejects empty, too long and slashes', () => {
    expect(isValidName('')).toBe(false);
    expect(isValidName('a'.repeat(41))).toBe(false);
    expect(isValidName('a/b')).toBe(false);
  });
  it('rejects names that cannot be a document id', () => {
    expect(isValidName('.')).toBe(false);
    expect(isValidName('..')).toBe(false);
    expect(isValidName('__x__')).toBe(false);
    expect(isValidName('...')).toBe(true);
  });
});
