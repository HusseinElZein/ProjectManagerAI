import { describe, expect, it } from 'vitest';
import { appendArchiveContent, archiveSection, createArchiveContent } from '../src/archive.js';

describe('archive sections', () => {
  it('formats an item as a readable section with id, title, when and where', () => {
    const section = archiveSection(
      'KANBAN',
      { id: 'TASK-7', title: 'Review  integration\n', status: 'doing', estimate: 3, qa: { document: 'QA_BOARD', id: 'QA-2' } },
      {
        status: { type: 'enum', enum: 'status', label: 'Status' },
        estimate: { type: 'number', label: 'Estimate' },
        qa: { type: 'reference', label: 'QA record' },
      },
      '2026-12-07T10:00:00.000Z',
    );
    expect(section.startsWith('## TASK-7 — Review integration')).toBe(true);
    expect(section).toContain('- Archived: 2026-12-07T10:00:00.000Z');
    expect(section).toContain('- Source: KANBAN.json');
    expect(section).toContain('- Status: doing');
    expect(section).toContain('- Estimate: 3');
    expect(section).toContain('- QA record: QA_BOARD.json · QA-2');
  });

  it('keeps every line of the section single-line', () => {
    const section = archiveSection('QA_BOARD', { id: 'QA-1', title: 'Multi\nline **title**', notes: 'a\nb' }, {}, '2026-12-07T10:00:00.000Z');
    for (const line of section.split('\n')) {
      expect(line.split('\n')).toHaveLength(1);
    }
    expect(section).toContain('## QA-1 — Multi line **title**');
    expect(section).toContain('- notes: a b');
  });
});

describe('archive content assembly', () => {
  it('creates a fresh file with the header and ends with a newline', () => {
    const content = createArchiveContent(['## TASK-1 — First', '## TASK-2 — Second']);
    expect(content.startsWith('# Archive\n\n## TASK-1 — First')).toBe(true);
    expect(content).toContain('\n\n## TASK-2 — Second');
    expect(content.endsWith('\n')).toBe(true);
  });

  it('appends to existing content without touching it', () => {
    const existing = '# Archive\n\n## TASK-1 — First\n';
    const appended = appendArchiveContent(existing, ['## TASK-2 — Second']);
    expect(appended.startsWith(existing)).toBe(true);
    expect(appended).toContain('## TASK-2 — Second');
    expect(appended.endsWith('\n')).toBe(true);
  });
});
