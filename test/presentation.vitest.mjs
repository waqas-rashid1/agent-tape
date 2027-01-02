import { expect, it } from 'vitest';
import { githubMarkdown, shellQuote } from '../packages/cli/dist/presentation.js';

it('quotes empty arguments, spaces, and apostrophes for POSIX shells', () => {
  expect(shellQuote('')).toBe("''");
  expect(shellQuote('two words')).toBe("'two words'");
  expect(shellQuote("it's a 'test'")).toBe("'it'\\''s a '\\''test'\\'''");
});

it('chooses a reproduction fence longer than backtick runs in the command', () => {
  const command = 'echo ```one``` `````two`````';
  const markdown = githubMarkdown({ verdict: 'still_failing' }, command);
  const match = markdown.match(/Reproduce:\n\n(`+)sh\n([\s\S]*?)\n\1\n$/);
  expect(match).not.toBeNull();
  expect(match[1].length).toBeGreaterThan(5);
  expect(match[2]).toBe(command);
});

it('keeps multiline commands in one block and keeps result JSON recoverable', () => {
  const result = { verdict: 'fixed', detail: 'backtick ` and angle <bracket>' };
  const command = "npx --no-install agenttape 'verify' \\\n  'a.tape.jsonl' 'b.mjs' 'c.mjs'";
  const markdown = githubMarkdown(result, command, 2);
  const reproMatch = markdown.match(/Reproduce:\n\n(`+)sh\n([\s\S]*?)\n\1\n$/);
  expect(reproMatch).not.toBeNull();
  expect(reproMatch[2]).toBe(command);

  const jsonMatch = markdown.match(/```json\n([\s\S]*?)\n```/);
  expect(jsonMatch).not.toBeNull();
  expect(JSON.parse(jsonMatch[1])).toEqual(result);
});
