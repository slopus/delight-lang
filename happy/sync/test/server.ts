// A server that works like Happy's, as far as sync goes: things with versions, a journal of events,
// and answers that are a snapshot of one moment. It is driven by a seeded random number.

export type Json = any;

export class FakeServer {
  readonly agents = new Map<string, Json>();
  readonly tasks = new Map<string, Json>();
  readonly projects = new Map<string, Json>();
  readonly memberships = new Map<string, Json>();
  readonly questions = new Map<string, Json>();
  readonly processes = new Map<string, Json>();
  /** Runs with their messages, by agent. */
  readonly history = new Map<string, Json[]>();
  readonly pending = new Map<string, Json[]>();
  /** Every message sent here, also those deleted since: sending one twice makes one. */
  private readonly received = new Map<string, Json>();
  readonly drafts = new Map<string, Json>();
  readonly journal: Json[] = [];
  private count = 0;
  private readonly random: () => number;

  constructor(random: () => number) {
    this.random = random;
  }

  private id(kind: string): string {
    return `${kind}${++this.count}`;
  }
  private version = () => `v${String(++this.count).padStart(8, '0')}`;
  cursor = () => String(this.journal.length).padStart(8, '0');
  pick = <T>(items: Iterable<T>): T | undefined => {
    const all = [...items];
    return all[Math.floor(this.random() * all.length)];
  };

  emit(type: string, payload: Json): void {
    this.journal.push(structuredClone({ type, cursor: String(this.journal.length + 1).padStart(8, '0'), payload }));
  }

  private update(kind: string, thing: Json, changes: Json, type = `${kind}.updated`): void {
    const previousVersion = thing.version;
    Object.assign(thing, changes, { version: this.version() });
    this.emit(type, { [`${kind}Id`]: thing.id, previousVersion, version: thing.version, changes });
  }

  // ── What the server answers

  agent(id: string): Json {
    const { ...agent } = this.agents.get(id);
    return { ...agent, subtasks: [...this.agents.values()].filter((a) => a.parentAgentId === id && a.subtask).map((a) => this.agent(a.id)) };
  }
  private task = (t: Json) => ({ ...t, agent: this.agent(t.agentId), agentId: undefined });
  private project = (p: Json) => ({ ...p, agents: [...this.agents.values()].filter((a) => a.workspaceId === p.id && !a.parentAgentId).map((a) => this.agent(a.id)) });

  /** The answer as it is now, or a refusal as `{ refused }`. */
  answer({ method, path, query, body }: { method: string; path: string; query: Json; body: Json }): Json {
    const [, , kind, id, part] = path.split('/') as string[];
    const cursor = this.cursor();
    const gone = { refused: 404 };
    const reply = ((): Json => {
      if (path === '/v0/bootstrap/desktop')
        return { cursor, projects: [...this.projects.values()].map(this.project), workspaces: [], bots: [], tasks: [...this.tasks.values()].map(this.task), taskMemberships: [...this.memberships.values()], config: {}, profile: {} };
      if (kind === 'tasks') return this.tasks.has(id!) ? { task: { ...this.task(this.tasks.get(id!)), canArchive: true }, membership: this.memberships.get(id!) ?? null } : gone;
      if (kind === 'projects') return this.projects.has(id!) ? { project: this.project(this.projects.get(id!)) } : gone;
      if (kind !== 'agents' || !this.agents.has(id!)) return gone;
      const processes = [...this.processes.values()].filter((p) => p.agentId === id);
      const subagents = [...this.agents.values()].filter((a) => a.parentAgentId === id).map((a) => this.agent(a.id));
      switch (part) {
        case undefined:
          return { agent: this.agent(id!) };
        case 'bootstrap':
          return { cursor, agent: this.agent(id!), context: null, mode: null, slashCommands: [], draft: this.draft(id!), pending: this.pending.get(id!), processes, subagents };
        case 'activity':
          return { processes, subagents };
        case 'question':
          return { question: [...this.questions.values()].find((q) => q.agentId === id && q.status === 'pending') ?? null };
        case 'messages': {
          const runs = this.history.get(id!)!;
          const end = query.before ? runs.findIndex((r) => r.id === query.before) : runs.length;
          const page = runs.slice(Math.max(0, end - 4), end);
          return { cursor, hasMore: end > 4, runs: page };
        }
        case 'send':
          return !this.known(id!, body.id) && this.random() < 0.2 ? { refused: 409 } : { message: this.receive(id!, body), cursor: this.cursor() };
        case 'draft':
          if (method === 'PUT') {
            this.drafts.set(id!, { value: body.draft, updatedAt: body.updatedAt });
            this.emit('agent.draft.updated', { agentId: id, draft: this.draft(id!) });
          }
          return { draft: this.draft(id!) };
      }
    })();
    return structuredClone(reply);
  }

  private draft = (id: string) => this.drafts.get(id) ?? { value: null, updatedAt: null };

  private known = (agentId: string, id: string): Json => [...this.pending.get(agentId)!, ...this.history.get(agentId)!.flatMap((r) => r.messages)].find((m) => m.id === id) ?? this.received.get(id);

  /** A message someone sent; sending it twice makes one. */
  receive(agentId: string, body: Json): Json {
    const known = this.known(agentId, body.id);
    if (known) return known;
    const message = { id: body.id ?? this.id('user'), role: 'user', createdAt: ++this.count, content: [{ type: 'text', text: body.text }], metadata: {}, status: 'pending', delivery: 'queue', mode: body.mode, runId: null };
    this.pending.get(agentId)!.push(message);
    this.received.set(message.id, message);
    this.emit('message.created', { agentId, runId: null, message });
    return message;
  }

  // ── What happens on it

  newAgent(workspaceId: string, parentAgentId: string | null, subtask = false): Json {
    const id = this.id('agent');
    const agent = { id, workspaceId, parentAgentId, subtask, status: 'idle', title: null, archivedAt: null, pendingQuestionId: null, version: this.version() };
    this.agents.set(id, agent);
    this.history.set(id, []);
    this.pending.set(id, []);
    return agent;
  }

  newTask(): void {
    const id = this.id('task');
    const agent = this.newAgent(`w-${id}`, null);
    this.tasks.set(id, { id, name: 'New', agentId: agent.id, version: this.version() });
    this.emit('task.created', { task: this.task(this.tasks.get(id)) });
  }

  running = (agentId: string) => this.history.get(agentId)?.find((r) => r.status === 'running');

  begin(agent: Json): void {
    const run = { id: this.id('run'), status: 'running', startedAt: ++this.count, endedAt: null, reason: null, usage: {}, costUsd: null, messages: [] as Json[], seqs: {} as Record<string, number> };
    const accepted = this.pending.get(agent.id)!.splice(0);
    for (const m of accepted) run.messages.push({ ...m, status: 'accepted', runId: run.id });
    this.history.get(agent.id)!.push(run);
    const { messages: _, seqs: __, ...bare } = run;
    this.emit('run.started', { agentId: agent.id, run: bare, acceptedMessageIds: accepted.map((m) => m.id) });
    this.update('agent', agent, { status: 'working' });
  }

  speak(agent: Json, run: Json): void {
    const streaming = run.messages.findLast((m: Json) => m.role === 'agent' && run.seqs[m.id] >= 0);
    const agentId = agent.id;
    if (!streaming) {
      const message = { id: this.id('message'), role: 'agent', createdAt: ++this.count, metadata: {}, content: [{ type: 'text', text: '' }] };
      run.messages.push(message);
      run.seqs[message.id] = 0;
      this.emit('message.created', { agentId, runId: run.id, message });
      return;
    }
    const seq = run.seqs[streaming.id];
    if (this.random() < 0.15) return this.whole(agentId, run, streaming);
    if (this.random() < 0.1) return this.emit('message.partial', { agentId, runId: run.id, message: streaming, seq });
    const block = streaming.content.at(-1);
    const append = `${++this.count} `;
    this.emit('message.delta', { agentId, runId: run.id, messageId: streaming.id, blockIndex: streaming.content.length - 1, offset: block.text.length, append, seq: seq + 1 });
    block.text += append;
    run.seqs[streaming.id]++;
  }

  /** A message is finished. */
  private whole(agentId: string, run: Json, message: Json): void {
    this.emit('message.updated', { agentId, runId: run.id, message, seq: run.seqs[message.id] });
    run.seqs[message.id] = -1;
  }

  finish(agent: Json, run: Json): void {
    for (const m of run.messages) if (run.seqs[m.id] >= 0) this.whole(agent.id, run, m);
    Object.assign(run, { status: 'completed', reason: 'completed', endedAt: ++this.count });
    const { messages: _, seqs: __, ...bare } = run;
    this.emit('run.finished', { agentId: agent.id, run: bare });
    this.update('agent', agent, { status: 'idle' });
  }

  /** One thing that happens. */
  live(): void {
    const agent = this.pick(this.agents.values());
    const roll = this.random();
    if (!agent || roll < 0.02) return this.newTask();
    const run = this.running(agent.id);
    if (roll < 0.6) return run ? this.speak(agent, run) : this.begin(agent);
    if (roll < 0.66) return void (run && this.finish(agent, run));
    if (roll < 0.7) return void this.receive(agent.id, { text: `hello ${++this.count}`, mode: { modelId: 'm' } });
    if (roll < 0.74) return this.update('agent', agent, { title: `Title ${++this.count}` });
    if (roll < 0.76) {
      const child = this.newAgent(agent.workspaceId, agent.id, this.random() < 0.5);
      return this.emit('agent.created', { agent: this.agent(child.id) });
    }
    const task = this.pick(this.tasks.values());
    if (roll < 0.79) return this.update('task', task, { name: `Name ${++this.count}` });
    if (roll < 0.82) {
      const membership = { taskId: task.id, orderKey: `k${++this.count}`, joinedAt: 1, userId: null };
      this.memberships.set(task.id, membership);
      return this.emit('task.joined', { membership });
    }
    if (roll < 0.84) {
      const membership = this.memberships.get(task.id);
      if (!membership) return;
      this.memberships.delete(task.id);
      return this.emit('task.left', { membership });
    }
    if (roll < 0.86) {
      const id = this.id('project');
      this.projects.set(id, { id, name: 'P', version: this.version() });
      return this.emit('project.created', { project: this.project(this.projects.get(id)) });
    }
    if (roll < 0.88) return void (this.projects.size && this.update('project', this.pick(this.projects.values()), { name: `P ${++this.count}` }));
    if (roll < 0.91) {
      const open = [...this.questions.values()].find((q) => q.agentId === agent.id && q.status === 'pending');
      if (open) {
        this.update('question', open, { status: 'answered' });
        return this.update('agent', agent, { pendingQuestionId: null });
      }
      const question = { id: this.id('question'), agentId: agent.id, status: 'pending', version: this.version() };
      this.questions.set(question.id, question);
      this.emit('question.created', { question });
      return this.update('agent', agent, { pendingQuestionId: question.id });
    }
    if (roll < 0.95) {
      const going = [...this.processes.values()].find((p) => p.agentId === agent.id && p.status === 'running');
      if (going) return this.update('process', going, { status: 'exited', exitCode: 0 }, 'process.exited');
      const process = { id: this.id('process'), agentId: agent.id, status: 'running', version: this.version() };
      this.processes.set(process.id, process);
      return this.emit('process.started', { process });
    }
    if (roll < 0.96) {
      const from = this.pick(this.history.get(agent.id)!.filter((r) => r.status !== 'running' && r.messages.length));
      if (!from) return;
      const [message] = from.messages.splice(Math.floor(this.random() * from.messages.length), 1);
      return this.emit('message.deleted', { agentId: agent.id, runId: from.id, messageId: message.id });
    }
    if (roll < 0.97 && this.tasks.size > 2) {
      this.tasks.delete(task.id);
      this.memberships.delete(task.id);
      return this.emit('task.deleted', { taskId: task.id });
    }
  }
}
