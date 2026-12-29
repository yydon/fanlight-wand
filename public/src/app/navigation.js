import { t } from "../i18n/index.js";
// Back and Cancel share one guard. Leaving the whole editor (e.g. for an
// update) asks once before discarding any of its nested screens.
export function createNavigation({
  confirmDiscard = () => window.confirm(t("discard")),
  cancelPreview = () => {},
  render = () => {}
} = {}) {
  const stack = [];
  const current = () => stack.at(-1);

  function leave(all) {
    if (!stack.length) return true;
    const leaving = all ? stack : [current()];
    if (leaving.some(screen => screen.draft?.dirty) && confirmDiscard() !== true) return false;

    do {
      const { draft } = stack.pop();
      if (draft) {
        draft.discard();
        cancelPreview(draft);
      }
    } while (all && stack.length);
    render(current());
    return true;
  }

  return {
    get current() { return current(); },
    open(screen, draft) {
      stack.push({ screen, draft });
      render(current());
    },
    save({ toRoot = false } = {}) {
      const result = current().draft.save();
      stack.pop();
      if (toRoot) stack.splice(1);
      render(current());
      return result;
    },
    back: () => leave(false),
    cancel: () => leave(false),
    leaveAll: () => leave(true)
  };
}
