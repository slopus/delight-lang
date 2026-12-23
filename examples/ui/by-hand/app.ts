import { type Element, h } from './kit/element.ts';
import type { Form } from './kit/form.ts';
import type { Actions, Data, Tag } from './model.ts';
import { planScreen } from './plan.ts';
import { recipePage, recipesScreen } from './recipes.ts';
import { shoppingScreen } from './shopping.ts';
import { type Device, LAYOUT } from './theme.ts';
import { todayScreen } from './today.ts';

const TABS = {
  today: { label: 'Today', icon: 'sun', view: todayScreen },
  recipes: { label: 'Recipes', icon: 'book', view: recipesScreen },
  plan: { label: 'Plan', icon: 'calendar', view: planScreen },
  shopping: { label: 'Shopping', icon: 'basket', view: shoppingScreen },
};

export type TabName = keyof typeof TABS;

export interface OpenForm {
  form: Form<any>;
  view: () => Element;
  /** Asked before closing it with changes. */
  unsaved?: string;
}

interface Question {
  title: string;
  detail?: string;
  confirm: string;
  onConfirm: () => void;
}

/** Where the person is and what they are doing; the data itself stays outside. */
export class App {
  readonly data: () => Data;
  readonly actions: Actions;
  readonly changed: () => void;
  device: Device = 'phone';
  tab: TabName = 'today';
  search = '';
  tag: Tag | null = null;
  /** The recipe open in each tab, so that a tab keeps its place. */
  private readonly recipeIn: Partial<Record<TabName, string>> = {};
  private form: OpenForm | null = null;
  private question: Question | null = null;
  private notice: { text: string; failed: boolean } | null = null;
  /** Switches already flipped whose action is still under way. */
  private readonly flipped = new Map<string, boolean>();

  constructor(data: () => Data, actions: Actions, changed: () => void) {
    this.data = data;
    this.actions = actions;
    this.changed = changed;
  }

  openTab(tab: TabName): void {
    this.tab = tab;
    this.changed();
  }

  openRecipe(id: string): void {
    this.recipeIn[this.tab] = id;
    this.changed();
  }

  back(): void {
    delete this.recipeIn[this.tab];
    this.changed();
  }

  /** Closes a recipe wherever it is open. */
  closeRecipe(id: string): void {
    for (const tab of Object.keys(this.recipeIn) as TabName[]) {
      if (this.recipeIn[tab] === id) delete this.recipeIn[tab];
    }
    this.changed();
  }

  openForm(form: OpenForm): void {
    this.form = form;
    this.changed();
  }

  closeForm(): void {
    const { form, unsaved } = this.form!;
    if (unsaved && form.dirty) {
      this.ask({ title: unsaved, confirm: 'Discard', onConfirm: () => this.dropForm() });
    } else {
      this.dropForm();
    }
  }

  private dropForm(): void {
    this.form = null;
    this.changed();
  }

  async submit<Draft extends object>(
    form: Form<Draft>,
    save: (draft: Draft) => Promise<void>,
    say: { done?: string; failed: string },
  ): Promise<void> {
    if (!(await form.submit(save, say.failed))) return;
    if (this.form?.form === form) this.form = null;
    if (say.done) this.notice = { text: say.done, failed: false };
    this.changed();
  }

  ask(question: Question): void {
    this.question = question;
    this.changed();
  }

  async send(action: Promise<void>, say: { done?: string; failed: string }): Promise<boolean> {
    try {
      await action;
      if (say.done) this.notice = { text: say.done, failed: false };
      return true;
    } catch {
      this.notice = { text: say.failed, failed: true };
      return false;
    } finally {
      this.changed();
    }
  }

  private closeNotice(): void {
    this.notice = null;
    this.changed();
  }

  /** A switch that flips at once, and flips back when its action fails. */
  toggle(
    key: string,
    props: { label: string; icon?: string },
    value: boolean,
    save: (value: boolean) => Promise<void>,
    failed: string,
  ): Element {
    const selected = this.flipped.get(key) ?? value;
    const onPress = async () => {
      this.flipped.set(key, !selected);
      this.changed();
      await this.send(save(!selected), { failed });
      this.flipped.delete(key);
      this.changed();
    };
    return h('toggle', { ...props, selected, onPress });
  }

  view(): Element {
    const layout = LAYOUT[this.device];
    const recipe = this.recipeIn[this.tab];
    const screen = h('screen', { label: TABS[this.tab].label }, TABS[this.tab].view(this));
    const page = recipe === undefined ? null : recipePage(this, recipe);
    return h(
      'app',
      {},
      h(
        'tabs',
        { layout: layout.tabs },
        (Object.keys(TABS) as TabName[]).map((name) =>
          h('tab', {
            label: TABS[name].label,
            icon: TABS[name].icon,
            selected: name === this.tab,
            onPress: () => this.openTab(name),
          }),
        ),
      ),
      page && layout.page === 'push' ? null : screen,
      page,
      this.form && h(layout.form, {}, this.form.view()),
      this.question && this.questionView(this.question),
      this.notice && h(
          'notice',
          { ...(this.notice.failed && { tone: 'danger' }), onPress: () => this.closeNotice() },
          this.notice.text,
        ),
    );
  }

  private questionView({ title, detail, confirm, onConfirm }: Question): Element {
    const answer = (then?: () => void) => () => {
      this.question = null;
      then?.();
      this.changed();
    };
    return h(
      'alert',
      { label: title },
      detail ?? null,
      h('button', { label: 'Cancel', onPress: answer() }),
      h('button', { label: confirm, tone: 'danger', onPress: answer(onConfirm) }),
    );
  }
}
