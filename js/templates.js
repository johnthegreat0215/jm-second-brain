// Starting points for notes. {{date}} becomes today's date. People can also save their own.
export const TEMPLATES = [
  { name: 'Meeting', title: 'Meeting: {{date}}', body: '## Who was there\n- \n\n## What we talked about\n- \n\n## Decisions\n- \n\n## Next steps\n- [ ] ' },
  { name: 'Book', title: 'Book: ', body: '**Author:** \n**Started:** {{date}}\n\n## The book in three sentences\n\n\n## Ideas worth keeping\n- \n\n## Quotes\n> \n\n## What I will do with this\n- [ ] ' },
  { name: 'Project kickoff', title: 'Kickoff: ', body: '## What does done look like?\n\n\n## Why does it matter?\n\n\n## What do I already have?\nLink notes that help, with [[\n\n## First steps\n- [ ] \n\n## What could go wrong?\n- ' },
  { name: 'Decision', title: 'Decision: ', body: '## What am I deciding?\n\n\n## Options\n1. \n2. \n\n## What matters most\n- \n\n## My choice, and why\n\n\n## Look back on' },
];
export const JOURNAL = '## What is on my mind?\n\n\n## Three good things\n1. \n2. \n3. \n\n## What did I learn?\n\n\n## Tomorrow I want to\n';
export const fill = (text, date) => String(text || '').replaceAll('{{date}}', date);
