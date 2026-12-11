import { describe, expect, it } from 'vitest';
import { composeLink, mailLink, textLink } from './compose';

const m = { subject: 'Join Kells', body: 'Open https://a.test/?x=1#m=abc' };

describe('messages sent from the person’s own apps', () => {
  it('writes a mailto with the address, subject and body', () => {
    expect(mailLink('ref@mail.test', m)).toBe('mailto:ref@mail.test?subject=Join%20Kells&body=Open%20https%3A%2F%2Fa.test%2F%3Fx%3D1%23m%3Dabc');
    expect(mailLink('', m).startsWith('mailto:?subject=')).toBe(true);
  });

  it('writes an sms with the number and the subject leading the body', () => {
    expect(textLink('+1 (555) 010-2030', m)).toBe(`sms:+15550102030?body=${encodeURIComponent('Join Kells\n\nOpen https://a.test/?x=1#m=abc')}`);
  });

  it('picks the link that fits the contact', () => {
    expect(composeLink('a@b.test', m).startsWith('mailto:a@b.test')).toBe(true);
    expect(composeLink('5550102030', m).startsWith('sms:5550102030')).toBe(true);
    expect(composeLink('', m).startsWith('mailto:?')).toBe(true);
  });
});
