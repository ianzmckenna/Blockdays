// The bubbles that a button opens over a dialog: the calendar's key, and what a solution's badge is for.

// Pressing the button again closes it, and so does going on to something else. `dialogIds` are the dialogs it can be
// in, and `card` is the part of the bubble to scroll to. `motion` is from profileMotion.js.
// The bubble needs a tabindex to have the focus itself, or else Escape wouldn't get here after pressing on it.
function createBubble(button, bubble, dialogIds, motion, card) {
  const { $ } = Page;
  let isOpen = false;

  function show(value) {
    if (value === isOpen) return;
    isOpen = value;
    button.ariaExpanded = value;
    motion.showBubble(bubble, value, card);
  }
  function leave({ type, target, currentTarget }) {
    // Safari gives the dialog the focus when a button is pressed. Closing it then would have the press open it again.
    if (type === 'focusin' && target === currentTarget) return;
    if (!button.contains(target) && !bubble.contains(target)) show(false);
  }

  button.addEventListener('click', () => show(!isOpen));
  for (const id of dialogIds) {
    $(id).addEventListener('click', leave);
    $(id).addEventListener('focusin', leave);
    $(id).addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !isOpen) return;
      e.preventDefault(); // Only the bubble closes, and not the dialog.
      show(false);
      button.focus();
    });
  }
  return { close: () => show(false) };
}

// A solution's badge, with a bubble that says what it's for, unless it's empty.
// `name` is what their ids start with, and `dialogId` is the dialog they're in.
function createBadge(name, dialogId, motion) {
  const { $, drawBadge } = Page;
  const badge = $(`${name}-badge`);
  const card = $(`${name}-bubble-text`);
  const bubble = createBubble(badge, $(`${name}-bubble`), [dialogId], motion, card);
  let drawn;
  return {
    // Takes one of the looks from Records, and returns that in words.
    draw(look) {
      if (look !== drawn) bubble.close();
      drawn = look;
      if (look) card.textContent = Records.KEY_TEXTS[look];
      return drawBadge(badge, look);
    },
    close: bubble.close,
  };
}
