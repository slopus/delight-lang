import { days, hours, minutes } from './engine/time.ts';
import type { Agent } from './engine/types.ts';
import { houseRules, leadingTheTeam, pastDecisions, thePlan, writingCode } from './knowledge.ts';
import { atlas, scout } from './models.ts';
import { mia, whichDesign } from './people.ts';
import { library, workshop } from './safety.ts';
import type { Tools } from './tools.ts';

export function coordinatorWith(tools: Tools): Agent {
  const researcher: Agent = {
    name: 'Researcher',
    goal: 'Answer the question, and show where the answer is from.',
    model: scout,
    workplace: library,
    mayChange: 'nothing',
    tools: [tools.readCode, tools.searchTheWeb],
    instructions: [houseRules],
    memories: [],
    reports: { answer: 'text', sources: { list: 'text' } },
    limits: { dollars: 2, time: minutes(30) },
  };

  const reviewer: Agent = {
    name: 'Reviewer',
    goal: 'Find what would go wrong for a passenger.',
    model: atlas,
    workplace: library,
    mayChange: 'nothing',
    tools: [tools.readCode, tools.compareABranch],
    instructions: [houseRules],
    memories: [pastDecisions],
    reports: { verdict: { choice: ['approved', 'needs changes'] }, problems: { list: 'text' } },
    limits: { dollars: 5, time: hours(1) },
  };

  const coder: Agent = {
    name: 'Coder',
    goal: 'Make the smallest change that solves the task.',
    model: atlas,
    workplace: workshop,
    mayChange: 'files',
    directs: [{ agent: researcher, atOnce: 1 }],
    tools: [tools.readCode, tools.editCode, tools.runTheTests, tools.saveABranch],
    instructions: [houseRules, writingCode],
    memories: [pastDecisions],
    reports: { branch: 'text', summary: 'text', tests: { choice: ['passed', 'failed'] } },
    limits: { helpersIncluded: true, dollars: 10, time: hours(4) },
  };

  return {
    name: 'Coordinator',
    goal: 'Turn each request into reviewed, released work.',
    model: atlas,
    workplace: library,
    mayChange: 'outside',
    directs: [
      { agent: coder, atOnce: 3 },
      { agent: reviewer, atOnce: 1 },
      { agent: researcher, atOnce: 1 },
    ],
    levels: 2,
    tools: [tools.readTheErrorLog, tools.openAPullRequest, tools.mergeAndRelease, tools.sendAMessage],
    questions: [whichDesign],
    instructions: [houseRules, leadingTheTeam],
    memories: [thePlan, pastDecisions],
    reports: { summary: 'text', version: { optional: 'text' } },
    limits: { helpersIncluded: true, time: days(3), approval: { by: mia, everyDollars: 40 } },
  };
}
