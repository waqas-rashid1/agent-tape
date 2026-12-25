import {
  canonical,
  hashes,
  validateTape,
  failureSignature,
  type Tape,
  type Json,
  type Failure,
} from './index.js';
export const REDACTION_RULES = [
  'private-key',
  'provider-token',
  'aws-key',
  'bearer',
  'credential-url',
  'email',
  'env-secret',
  'sensitive-key',
  'nested-json',
  'base64',
];
/** Best-effort recognizers with fail-closed verification: scrubbed evidence never certifies a fix. */
export function scrubTape(source: Tape): Tape {
  validateTape(source);
  let count = 0;
  const replace = (text: string, pattern: RegExp, replacement = '[REDACTED]') =>
    text.replace(pattern, () => {
      count++;
      return replacement;
    });
  function text(value: string, depth = 0): string {
    if (depth > 8)
      throw new Error(
        'Redaction encoding nesting exceeds 8; refusing to emit a partially scrubbed tape',
      );
    let s = value;
    if (/^\s*[\[{]/.test(s)) {
      let parsed: Json | undefined;
      try {
        parsed = JSON.parse(s);
      } catch {
        /* Ordinary shell output, scan below. */
      }
      if (parsed !== undefined) {
        const before = count,
          next = walk(parsed, depth + 1);
        if (count !== before) s = canonical(next);
      }
    }
    if (/^[A-Za-z0-9+/=_-]{16,}$/.test(s)) {
      const decoded = Buffer.from(s, 'base64');
      if (
        decoded.toString('base64').replace(/=+$/, '') ===
        s.replaceAll('-', '+').replaceAll('_', '/').replace(/=+$/, '')
      ) {
        let plain: string | undefined;
        try {
          plain = new TextDecoder('utf-8', { fatal: true }).decode(decoded);
        } catch {
          /* Binary data. */
        }
        if (plain && plain !== s) {
          const before = count,
            next = text(plain, depth + 1);
          if (count !== before) s = Buffer.from(next).toString('base64');
        }
      }
    }
    s = replace(
      s,
      /-----BEGIN (?:[A-Z ]*PRIVATE KEY)-----[\s\S]*?-----END (?:[A-Z ]*PRIVATE KEY)-----/g,
    );
    s = replace(
      s,
      /\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-(?:ant-[A-Za-z0-9_-]+|[A-Za-z0-9_-]{16,}))/g,
    );
    s = replace(s, /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g);
    s = replace(s, /\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi);
    s = replace(s, /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+:[^\s/@]+@[^\s"'<>]+/gi);
    s = replace(s, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi);
    s = replace(
      s,
      /(?:^|[\n\r;])\s*(?:export\s+)?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY|ACCESS_KEY)[A-Z0-9_]*\s*=\s*[^\r\n;]+/gi,
    );
    return s;
  }
  function walk(v: Json, depth = 0): Json {
    if (typeof v === 'string') return text(v, depth);
    if (Array.isArray(v)) return v.map((x) => walk(x, depth));
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v).map(([key, value]) => {
          // Redacting keys can collapse distinct properties. Refuse such tapes instead.
          if (text(key, depth) !== key)
            throw new Error('Sensitive object key; remove it before sharing this tape');
          if (
            /^(?:authorization|password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|aws_secret_access_key)$/i.test(
              key,
            ) &&
            value !== null
          ) {
            count++;
            return [key, '[REDACTED]'];
          }
          return [key, walk(value, depth)];
        }),
      );
    return v;
  }
  const tape = walk(source as unknown as Json) as unknown as Tape;
  const repair = (f: Failure | null) =>
    f ? failureSignature(f.errorClass, f.span, f.routeSuffix, f.assertionId) : null;
  for (const call of tape.calls) {
    Object.assign(
      call,
      hashes(call.kind, call.name, call.input, tape.header.structuralVersion ?? 1),
    );
    if (!call.outcome.ok) call.outcome.error.failure = repair(call.outcome.error.failure)!;
  }
  tape.result.failure = repair(tape.result.failure);
  delete tape.header.storage;
  tape.header.scrubbed = true;
  tape.header.integrity = 'chain-sha256';
  tape.header.redaction = { rules: [...REDACTION_RULES], count, policyVersion: '1' };
  validateTape(tape);
  return tape;
}
