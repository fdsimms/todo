import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILLS, SKILLS_BY_NAME, skillDocument, skillUri } from '../skills';

/** Tool names server.ts registers, read from its source (it cannot run under jest). */
function registeredToolNames(): Set<string> {
  const source = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');
  return new Set([...source.matchAll(/server\.tool\(\s*'([a-z_]+)'/g)].map(m => m[1]));
}

describe('skills', () => {
  const tools = registeredToolNames();

  it('name only tools the server registers', () => {
    for (const skill of SKILLS) {
      const named = [...skill.body.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)].map(m => m[1]);
      for (const name of named) {
        // Field and argument names a guide mentions (not tools) are listed here.
        if (['standardDrinkGrams', 'alcoholG'].includes(name)) continue;
        expect({ skill: skill.name, tool: name, registered: tools.has(name) }).toEqual({ skill: skill.name, tool: name, registered: true });
      }
    }
  });

  it('have unique names, a front-matter document and a skill:// address', () => {
    expect(new Set(SKILLS.map(s => s.name)).size).toBe(SKILLS.length);
    for (const skill of SKILLS) {
      expect(skillUri(skill.name)).toBe(`skill://dundundun/${skill.name}/SKILL.md`);
      expect(skillDocument(skill)).toMatch(new RegExp(`^---\\nname: ${skill.name}\\ndescription: .+\\n---\\n\\n# `));
      expect(SKILLS_BY_NAME.get(skill.name)).toBe(skill);
    }
  });

  it('keep the rules a wrong move would break', () => {
    const body = (name: string) => SKILLS_BY_NAME.get(name)!.body;
    expect(body('meal-plan-to-grocery-list')).toMatch(/Never invent days/);
    expect(body('recipe-import')).toMatch(/Never set vote/);
    expect(body('receipt-to-pantry')).toMatch(/buying something is not liking it/);
    expect(body('food-and-mood-logging')).toMatch(/An unrated check-in is not a 3/);
  });

  it('are named in the tool that serves them', () => {
    const source = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');
    const description = source.match(/'get_dundundun_skill',\s*`([^`]+)`/)![1];
    for (const skill of SKILLS) expect(description).toContain(skill.name);
  });
});
