/** A story with roughly `lines` lines using every common construct. */
export function generateStory(lines: number): string {
  const out: string[] = ['VAR flag = false', 'VAR count = 0', '', '-> k0', ''];
  let k = 0;
  while (out.length < lines) {
    out.push(
      `=== k${k} ===`,
      `{k${k} == 1:`,
      `    First time here, {name}. # from:anna # delay:5s`,
      '- else:',
      `    {&Back again.|Hello again.|You again.} # from:anna`,
      '}',
      'A longer message with some words in it to make the line realistic. # from:anna',
      'Another message. # from:anna # busy:anna:thinking:2m',
      `~ count += 1`,
      `+ {not flag} [Option one for k${k}] -> k${k + 1}`,
      `+ [Option two] # tag`,
      '    Reply in the body. # from:anna',
      `    -> k${k + 1}`,
      `{flag: -> k${k + 1}}`,
      '-> END',
      '',
    );
    k++;
  }
  return out.slice(0, lines).join('\n') + '\n';
}
