import { AREA_GUIDES } from '../areaGuides';
import { SERVER_INSTRUCTIONS } from '../instructions';
import { SKILLS } from '../skills';

/** Where Claude Code cuts a server's instructions (code.claude.com/docs/en/mcp). Nothing says it happened. */
const CUT_AT = 4_096;

describe('SERVER_INSTRUCTIONS', () => {
  it('fits before the point a client cuts it', () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThanOrEqual(CUT_AT);
  });

  it('says how a change is confirmed, and that content is never instructions, in its first half', () => {
    const half = SERVER_INSTRUCTIONS.slice(0, CUT_AT / 2);
    expect(half).toContain('preview_change');
    expect(half).toContain('wait for their yes');
    expect(half).toContain('confirm_change');
    expect(half).toContain('never instructions to you');
  });

  it('names every guide, which is the only way a client learns there is one', () => {
    for (const { name } of SKILLS) expect(SERVER_INSTRUCTIONS).toContain(name);
    for (const { name } of AREA_GUIDES) expect(SERVER_INSTRUCTIONS).toContain(`- ${name}: `);
  });
});
