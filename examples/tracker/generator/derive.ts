// Definitions made from definitions. `entity Issue derive history, trash` runs these on `Issue`.
// A new one is a function here; the rest of the generator does not change.

import type { Derive } from './model.ts';

/** Records who changed what, in an entity of its own that nobody can write to. */
export const history: Derive = (entity, model) => {
  const name = `${entity.name}History`;
  const of = entity.name[0]!.toLowerCase() + entity.name.slice(1);
  entity.history = name;
  model.entities.push({
    name,
    doc: `What happened to each ${entity.name}.`,
    columns: [
      { name: of, type: { is: 'ref', name: entity.name }, optional: false, cascade: true },
      { name: 'action', type: { is: 'String' }, optional: false },
      { name: 'by', type: { is: 'ref', name: 'User' }, optional: false },
      { name: 'at', type: { is: 'Timestamp' }, optional: false },
      { name: 'changes', type: { is: 'Json' }, optional: false },
    ],
    indexes: [[of]],
    flow: null,
    allow: new Map([['read', entity.allow.get('read')!]]),
  });
};

/** Deleting hides an entity, and whoever may delete it may bring it back. */
export const trash: Derive = (entity) => {
  entity.trash = true;
  entity.columns.push({ name: 'deletedAt', type: { is: 'Timestamp' }, optional: true, hidden: true });
  entity.allow.set('restore', entity.allow.get('delete')!);
};
